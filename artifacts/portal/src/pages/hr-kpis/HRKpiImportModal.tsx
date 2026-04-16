import React, { useCallback, useRef, useState } from "react";
import { Upload, X, CheckCircle, AlertCircle, FileSpreadsheet, Loader2, Info, Calendar, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import * as XLSX from "xlsx";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

// ─── Types ───────────────────────────────────────────────────────────────────
interface MonthlyRecord {
  month: number;
  cohort_start: number;
  cohort_end: number;
  voluntary_resignations: number;
  probation_leavers: number;
  total_departures: number;
  new_hires: number;
  resignations: number;
  terminations: number;
  approved_exclusions: number;
  file_name: string;
}

interface TimesheetUpdate {
  client: string;
  submitted_by_3rd: number;     // 1 = submitted on time, 0 = late
  submitted_without_errors: number; // 1 = no errors, 0 = had errors
}

interface AnalysisResult {
  record: MonthlyRecord;
  detectedMonth: number | null;   // 1–12 auto-detected
  insights: { field: string; value: string; source: string }[];
  timesheetUpdates: TimesheetUpdate[]; // per-client submission data from Excel
  notes: string[];
  warnings: string[];
}

// ─── Month helpers ────────────────────────────────────────────────────────────
const MONTH_NAMES_LOWER = ["","january","february","march","april","may","june","july","august","september","october","november","december"];
const MONTH_LABELS       = ["","Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MONTH_FULL         = ["","January","February","March","April","May","June","July","August","September","October","November","December"];

function monthIndex(name: string): number {
  const n = String(name).trim().toLowerCase();
  const exact = MONTH_NAMES_LOWER.indexOf(n);
  if (exact > 0) return exact;
  return MONTH_NAMES_LOWER.findIndex((m, i) => i > 0 && m.startsWith(n.substring(0, 3)));
}

// ─── Core analyser ────────────────────────────────────────────────────────────
function analyseWorkbook(wb: XLSX.WorkBook, fileName: string): AnalysisResult {
  const insights: AnalysisResult["insights"] = [];
  const notes: string[] = [];
  const warnings: string[] = [];

  const record: MonthlyRecord = {
    month: 0,
    cohort_start: 0, cohort_end: 0,
    voluntary_resignations: 0, probation_leavers: 0, total_departures: 0,
    new_hires: 0, resignations: 0, terminations: 0, approved_exclusions: 0,
    file_name: fileName,
  };

  function sheetRows(name: string): unknown[][] {
    const ws = wb.Sheets[name];
    return ws ? (XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as unknown[][]) : [];
  }

  function findCol(header: unknown[], ...keywords: string[]): number {
    return header.findIndex(c =>
      keywords.some(kw => String(c ?? "").toLowerCase().includes(kw.toLowerCase()))
    );
  }

  // ── Step 1: "Turnover-month for clients" → detect active month + HR1 data ──
  const monthlySheet = wb.SheetNames.find(s => /turnover.*month|month.*client/i.test(s));
  let detectedMonth: number | null = null;

  if (monthlySheet) {
    const rows = sheetRows(monthlySheet);
    const hIdx = rows.findIndex(r => r.some(c => /employees\s*(start|end|left)/i.test(String(c ?? ""))));
    if (hIdx >= 0) {
      const header    = rows[hIdx];
      const startCol  = findCol(header, "start of month", "employees start");
      const endCol    = findCol(header, "end of month", "employees end");
      const probCol   = findCol(header, "left (probation)", "left probation");
      const afterCol  = findCol(header, "left (after probation)", "after probation");
      const totalCol  = findCol(header, "total employees left", "total left");

      // Find the MOST RECENT month with actual departure data
      // Fallback: first month with any headcount data
      let bestRow: unknown[] | null = null;
      let fallbackRow: unknown[] | null = null;

      for (const row of rows.slice(hIdx + 1)) {
        const mName = String(row[0] ?? "").trim();
        const mIdx  = monthIndex(mName);
        if (mIdx < 1) continue;

        const start = Number(row[startCol] ?? 0) || 0;
        const total = Number(row[totalCol]  ?? 0) || 0;

        if (start > 0 && !fallbackRow) fallbackRow = row;
        if (start > 0 && total > 0) bestRow = row; // last one with full data wins
      }

      const activeRow = bestRow ?? fallbackRow;
      if (activeRow) {
        const mName  = String(activeRow[0] ?? "").trim();
        detectedMonth = monthIndex(mName);
        record.month  = detectedMonth;

        // Cohort / headcount data from the Turnover sheet (these are correct aggregates)
        record.cohort_start      = Number(activeRow[startCol] ?? 0) || 0;
        record.cohort_end        = Number(activeRow[endCol]   ?? 0) || 0;
        record.probation_leavers = Number(activeRow[probCol]  ?? 0) || 0;
        record.total_departures  = Number(activeRow[totalCol] ?? 0) || 0;
        // Note: voluntary_resignations and approved_exclusions are set by Step 2 (Termination
        // sheet, per-row classification). Do NOT derive voluntary_resignations from the
        // aggregate "left after probation" column here — that column counts ALL post-probation
        // leavers regardless of reason, which overstates the true voluntary resignation count.

        insights.push({ field: "Detected Month",          value: MONTH_FULL[detectedMonth] ?? String(detectedMonth), source: monthlySheet });
        insights.push({ field: "Cohort (Start of Month)", value: String(record.cohort_start),    source: monthlySheet });
        insights.push({ field: "Probation Leavers",        value: String(record.probation_leavers), source: monthlySheet });
        insights.push({ field: "Total Departures",         value: String(record.total_departures),  source: monthlySheet });
      }
    }
  }

  // ── Step 2: "Termination" sheet → per-row classification ──────────────────
  //
  // Classification rules (applied to every data row in the sheet):
  //
  // approved_exclusions — employees excluded from HR1 retention denominator:
  //   • Probation = "Yes"  (any type — resignation or termination during probation)
  //   • OR  type = Termination  AND  Reason = "Poor Performance"
  //   • OR  type = Termination  AND  Reason = "Misconduct"
  //
  // voluntary_resignations — true voluntary leavers counted against HR1:
  //   • type = Resignation
  //   • AND  Probation = "No"
  //   • AND  Reason NOT "Client Deactivation"
  //
  // hr3_total_resignations — all resignations for HR3 SLA tracking:
  //   • type = Resignation  (any probation, any reason)
  //
  // terminations — head-count of all termination type rows
  const termSheet = wb.SheetNames.find(s => /terminat/i.test(s));
  if (termSheet) {
    const termRows = sheetRows(termSheet);
    const hIdx = termRows.findIndex(r =>
      r.some(c => /resignation.*termination|termination.*type|^type$/i.test(String(c ?? "")))
    );
    if (hIdx >= 0) {
      const header       = termRows[hIdx];
      const typeCol      = findCol(header, "resignation/termination", "type");
      const probationCol = findCol(header, "probation");
      const reasonCol    = findCol(header, "reason");

      let approvedExclusions   = 0;
      let voluntaryResign      = 0;
      let hr3Resignations      = 0;
      let termCount            = 0;

      for (const row of termRows.slice(hIdx + 1)) {
        const typeVal   = String(row[typeCol]      ?? "").trim();
        if (!typeVal) continue;

        const probVal   = probationCol >= 0 ? String(row[probationCol] ?? "").trim() : "";
        const reasonVal = reasonCol    >= 0 ? String(row[reasonCol]    ?? "").trim() : "";

        const isResignation       = /resign/i.test(typeVal);
        const isTermination       = /terminat/i.test(typeVal);
        const isProbation         = /^yes$/i.test(probVal);
        const isPoorPerformance   = /poor.*perf/i.test(reasonVal);
        const isMisconduct        = /misconduct/i.test(reasonVal);
        const isClientDeactivation = /client.*deactivat/i.test(reasonVal);

        // approved_exclusions
        if (
          isProbation ||
          (isTermination && (isPoorPerformance || isMisconduct))
        ) {
          approvedExclusions++;
        }

        // voluntary_resignations (HR1 numerator impact)
        if (isResignation && !isProbation && !isClientDeactivation) {
          voluntaryResign++;
        }

        // HR3 total (all resignations)
        if (isResignation) hr3Resignations++;

        // termination head-count
        if (isTermination) termCount++;
      }

      record.approved_exclusions  = approvedExclusions;
      record.voluntary_resignations = voluntaryResign;
      record.resignations           = hr3Resignations;
      record.terminations           = termCount;

      if (hr3Resignations + termCount > 0) {
        insights.push({ field: "Approved Exclusions (HR1)",     value: String(approvedExclusions), source: termSheet });
        insights.push({ field: "Voluntary Resignations (HR1)",  value: String(voluntaryResign),    source: termSheet });
        insights.push({ field: "Total Resignations (HR3 SLA)",  value: String(hr3Resignations),    source: termSheet });
        insights.push({ field: "Terminations",                  value: String(termCount),          source: termSheet });
        if (probationCol < 0) {
          warnings.push(`No "Probation" column found in the ${termSheet} sheet — approved_exclusions may be incomplete.`);
        }
        if (reasonCol < 0) {
          warnings.push(`No "Reason" column found in the ${termSheet} sheet — exclusions for Poor Performance / Misconduct cannot be detected.`);
        }
      }
    }
  }

  // ── Step 3: "New Hires" sheet ──
  const newHiresSheet = wb.SheetNames.find(s => /new.*hire/i.test(s));
  if (newHiresSheet && detectedMonth) {
    const rows = sheetRows(newHiresSheet);
    const hIdx = rows.findIndex(r => r.some(c => /new hire/i.test(String(c ?? ""))));
    if (hIdx >= 0) {
      const header = rows[hIdx];
      const mCol   = findCol(header, "month");
      const cCol   = findCol(header, "new hire");
      if (mCol >= 0 && cCol >= 0) {
        let total = 0;
        for (const row of rows.slice(hIdx + 1)) {
          const mIdx = monthIndex(String(row[mCol] ?? ""));
          if (mIdx !== detectedMonth) continue;
          total += Number(row[cCol] ?? 0) || 0;
        }
        record.new_hires = total;
        if (total > 0) insights.push({ field: "New Hires", value: String(total), source: newHiresSheet });
      }
    }
  }

  // ── Step 4: Turnover-Clients sheet → per-client timesheet submission data ──
  // Looks for a sheet whose name contains "client" but NOT "month".
  // Tries to detect client name, on-time, and no-errors columns.
  // Values accepted: 1/0, Yes/No, Y/N, TRUE/FALSE, ✓/✗, or any number > 0.
  const timesheetUpdates: TimesheetUpdate[] = [];

  const clientsSheet = wb.SheetNames.find(s => /client/i.test(s) && !/month/i.test(s));
  if (clientsSheet) {
    const csRows = sheetRows(clientsSheet);
    const hIdx = csRows.findIndex(r =>
      r.some(c => /client|company|account/i.test(String(c ?? "")))
    );
    if (hIdx >= 0) {
      const header     = csRows[hIdx];
      const clientCol  = findCol(header, "client", "company", "account");
      const onTimeCol  = findCol(header, "on time", "submitted by 3rd", "submitted_by", "3rd", "on-time");
      const accurateCol = findCol(header, "no error", "without error", "accurate", "no_error", "error free");

      function toBinary(val: unknown): number {
        const s = String(val ?? "").trim().toLowerCase();
        if (["yes","y","true","1","✓","x"].includes(s)) return 1;
        const n = Number(val);
        return !isNaN(n) && n > 0 ? 1 : 0;
      }

      for (const row of csRows.slice(hIdx + 1)) {
        if (clientCol < 0) break;
        const clientName = String(row[clientCol] ?? "").trim();
        if (!clientName || /total|sum|average/i.test(clientName)) continue;
        timesheetUpdates.push({
          client:                  clientName,
          submitted_by_3rd:        onTimeCol  >= 0 ? toBinary(row[onTimeCol])   : 0,
          submitted_without_errors: accurateCol >= 0 ? toBinary(row[accurateCol]) : 0,
        });
      }

      if (timesheetUpdates.length > 0) {
        insights.push({ field: "Clients Detected (HR5)", value: `${timesheetUpdates.length} clients`, source: clientsSheet });
        timesheetUpdates.forEach(t => {
          insights.push({
            field: `  └ ${t.client}`,
            value: `On-Time: ${t.submitted_by_3rd ? "✓" : "✗"} · No Errors: ${t.submitted_without_errors ? "✓" : "✗"}`,
            source: clientsSheet,
          });
        });
      } else {
        warnings.push(`Found a "${clientsSheet}" sheet but could not extract client timesheet data — check column headers include "Client", "On Time", and "No Errors".`);
      }
    }
  }

  if (!detectedMonth) {
    warnings.push(
      "Could not detect which month this report covers. " +
      "Supported format: HC Monthly Report with a 'Turnover-month for clients' sheet. " +
      "Please select the month manually below."
    );
  }

  notes.push(`"Notified Within 2 Hours" (HR3) is not in this report — enter manually in the KPI form after calculating the quarter.`);

  return { record, detectedMonth, insights, timesheetUpdates, notes, warnings };
}

// ─── Modal ────────────────────────────────────────────────────────────────────
interface Props {
  year: number;
  onClose: () => void;
  onSaved: (month: number) => void;
}

export function HRKpiImportModal({ year, onClose, onSaved }: Props) {
  const [dragging,  setDragging]  = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [result,    setResult]    = useState<AnalysisResult | null>(null);
  const [fileName,  setFileName]  = useState("");
  const [error,     setError]     = useState<string | null>(null);
  const [saving,    setSaving]    = useState(false);
  const [saved,     setSaved]     = useState(false);
  // Selected month — initially from auto-detection, user can override
  const [month,     setMonth]     = useState<number>(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    setError(null);
    setResult(null);
    setSaved(false);
    setFileName(file.name);
    setAnalysing(true);
    try {
      const buf = await file.arrayBuffer();
      const wb  = XLSX.read(buf, { type: "array" });
      const res = analyseWorkbook(wb, file.name);
      setResult(res);
      if (res.detectedMonth) setMonth(res.detectedMonth);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to read file");
    } finally {
      setAnalysing(false);
    }
  }, []);

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  async function save() {
    if (!result || !month) return;
    setSaving(true);
    try {
      // 1. Save monthly HC data
      const body = { ...result.record, year, month, file_name: fileName };
      const res = await fetch(`${API}/api/hr-ops/monthly`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const d = await res.json();
        setError(d.message ?? "Failed to save");
        return;
      }

      // 2. Save per-client timesheet data if parsed from Excel
      if (result.timesheetUpdates.length > 0) {
        const tsEntries = result.timesheetUpdates.map(t => ({
          year,
          month,
          client:                  t.client,
          timesheets_due:          1,
          submitted_by_3rd:        t.submitted_by_3rd,
          submitted_without_errors: t.submitted_without_errors,
        }));
        await fetch(`${API}/api/hr-ops/timesheet`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(tsEntries),
        });
      }

      setSaved(true);
      setTimeout(() => { onSaved(month); }, 1200);
    } finally {
      setSaving(false);
    }
  }

  const canSave = !!result && month > 0 && !saved;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-lg text-foreground">Upload Monthly HC Report</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{year} · auto-detects which month, then save</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-white/[0.06]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">

          {/* Upload zone */}
          <div
            className={cn(
              "border-2 border-dashed rounded-xl px-6 py-8 text-center cursor-pointer transition-all",
              dragging ? "border-primary bg-primary/10" : "border-border hover:border-primary/50 hover:bg-white/[0.03]"
            )}
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onClick={() => fileRef.current?.click()}
          >
            {analysing ? (
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="w-9 h-9 text-primary animate-spin" />
                <p className="text-sm font-bold text-foreground">Reading {fileName}…</p>
              </div>
            ) : fileName && !error ? (
              <div className="flex flex-col items-center gap-2">
                <FileSpreadsheet className="w-8 h-8 text-emerald-400" />
                <p className="text-sm font-bold text-foreground">{fileName}</p>
                <p className="text-xs text-muted-foreground">Click to replace</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <FileSpreadsheet className="w-9 h-9 text-muted-foreground/40" />
                <div>
                  <p className="text-sm font-bold text-foreground">Drop HC Monthly Report here or click to browse</p>
                  <p className="text-xs text-muted-foreground mt-1">Month is auto-detected from the file</p>
                </div>
              </div>
            )}
            <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }} />
          </div>

          {error && (
            <div className="flex items-start gap-2 text-destructive bg-destructive/10 border border-destructive/30 rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <p className="text-sm font-medium">{error}</p>
            </div>
          )}

          {/* Month selector (shown after file is loaded) */}
          {result && (
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                Month <span className="text-muted-foreground/50 normal-case font-medium">(auto-detected — adjust if needed)</span>
              </label>
              <div className="relative">
                <select
                  value={month}
                  onChange={e => setMonth(Number(e.target.value))}
                  className="rpg-input w-full text-sm pr-8 appearance-none"
                >
                  <option value={0}>— Select month —</option>
                  {MONTH_FULL.slice(1).map((m, i) => (
                    <option key={i + 1} value={i + 1}>{m}</option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              </div>
            </div>
          )}

          {/* Warnings */}
          {result && result.warnings.length > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 space-y-1.5">
              {result.warnings.map((w, i) => (
                <p key={i} className="text-xs text-amber-300/90 flex items-start gap-1.5">
                  <AlertCircle className="w-3 h-3 flex-shrink-0 mt-0.5" /> {w}
                </p>
              ))}
            </div>
          )}

          {/* Extracted data table */}
          {result && result.insights.length > 0 && (
            <div className="border border-border rounded-xl overflow-hidden">
              <div className="bg-white/[0.04] border-b border-border px-3 py-2">
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Extracted Data</p>
              </div>
              <table className="w-full text-xs">
                <tbody>
                  {result.insights.map((r, i) => (
                    <tr key={i} className={cn("border-b border-border/30 last:border-0", i % 2 === 0 ? "" : "bg-white/[0.01]")}>
                      <td className="px-3 py-2 font-medium text-foreground w-1/2">{r.field}</td>
                      <td className="px-3 py-2 text-right font-bold font-mono text-foreground">{r.value}</td>
                      <td className="px-3 py-2 text-muted-foreground/50 text-[10px] hidden sm:table-cell truncate max-w-[120px]">{r.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Notes */}
          {result && result.notes.length > 0 && (
            <div className="bg-white/[0.03] border border-border/50 rounded-xl px-4 py-3 space-y-1">
              {result.notes.map((n, i) => (
                <p key={i} className="text-xs text-muted-foreground flex items-start gap-1.5">
                  <Info className="w-3 h-3 flex-shrink-0 mt-0.5" /> {n}
                </p>
              ))}
            </div>
          )}

          {saved && (
            <div className="flex items-center gap-2 text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3">
              <CheckCircle className="w-4 h-4" />
              <p className="text-sm font-black">{MONTH_FULL[month]} data saved — use "Calculate Quarter" to update KPI values.</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border flex-shrink-0">
          <button onClick={onClose} className="roblox-btn text-sm">
            {saved ? "Close" : "Cancel"}
          </button>
          {!saved && (
            <button
              onClick={save}
              disabled={!canSave || saving || analysing}
              className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {saving ? "Saving…" : month ? `Save ${MONTH_FULL[month]} Data` : "Save Month"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
