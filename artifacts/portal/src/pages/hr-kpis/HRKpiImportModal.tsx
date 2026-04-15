import React, { useCallback, useRef, useState } from "react";
import { Upload, X, CheckCircle, AlertCircle, FileSpreadsheet, Loader2, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import * as XLSX from "xlsx";

// ─── Types ───────────────────────────────────────────────────────────────────
type KpiData = Record<number, Record<string, unknown>>;

interface AnalysisResult {
  data: KpiData;
  cohortSuggestion: number | null;  // suggest updating setup cohort
  insights: { kpiCode: string; field: string; value: string; source: string }[];
  warnings: string[];
  setupUpdates: Record<string, unknown>;
}

// ─── Quarter month helpers ───────────────────────────────────────────────────
const QUARTER_MONTHS: Record<number, number[]> = { 1: [1,2,3], 2: [4,5,6], 3: [7,8,9], 4: [10,11,12] };
const MONTH_NAMES = ["","january","february","march","april","may","june","july","august","september","october","november","december"];

function monthIndex(name: string): number {
  return MONTH_NAMES.indexOf(String(name).trim().toLowerCase());
}

// Convert Excel serial date to month number (1–12)
function excelSerialToMonth(serial: number): number {
  // Excel epoch: Jan 1 1900 = 1 (with leap-year bug for 1900)
  // Convert to JS date
  const jsDate = new Date(Math.round((serial - 25569) * 86400 * 1000));
  return jsDate.getUTCMonth() + 1;
}

// ─── Core analyser ───────────────────────────────────────────────────────────
function analyseWorkbook(wb: XLSX.WorkBook, quarter: number, year: number): AnalysisResult {
  const qMonths = QUARTER_MONTHS[quarter] ?? [1,2,3];
  const insights: AnalysisResult["insights"] = [];
  const warnings: string[] = [];
  const data: KpiData = {};
  let cohortSuggestion: number | null = null;
  const setupUpdates: Record<string, unknown> = {};

  // ── Helper: get rows from a sheet ──
  function sheetRows(name: string): unknown[][] {
    const ws = wb.Sheets[name];
    return ws ? (XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as unknown[][]) : [];
  }

  function findCol(header: unknown[], ...keywords: string[]): number {
    return header.findIndex(c =>
      keywords.some(kw => String(c).toLowerCase().includes(kw.toLowerCase()))
    );
  }

  // ── 1. Monthly turnover sheet → HR1 (retention) ──
  const monthlySheet = wb.SheetNames.find(s =>
    /turnover.*month|monthly.*turn|month.*client/i.test(s)
  );
  if (monthlySheet) {
    const rows = sheetRows(monthlySheet);
    // Find header row (has month/employees columns)
    const hIdx = rows.findIndex(r =>
      r.some(c => /employees\s*(start|end|left)/i.test(String(c)))
    );
    if (hIdx >= 0) {
      const header = rows[hIdx];
      const monthCol        = 0; // first col is always month name
      const startCol        = findCol(header, "start of month", "employees start");
      const probLeftCol     = findCol(header, "left (probation)", "left probation");
      const afterProbCol    = findCol(header, "left (after probation)", "after probation");

      let cohortSize: number | null = null;
      let totalAfterProb = 0;
      let totalProbation = 0;
      let dataMonths = 0;

      for (const row of rows.slice(hIdx + 1)) {
        const mIdx = monthIndex(String(row[monthCol]));
        if (mIdx < 1 || !qMonths.includes(mIdx)) continue;
        const start     = Number(row[startCol] ?? 0);
        const afterProb = Number(row[afterProbCol] ?? 0);
        const prob      = Number(row[probLeftCol] ?? 0);
        if (!start && !afterProb && !prob) continue;
        if (cohortSize === null && start > 0) cohortSize = start;
        totalAfterProb += afterProb;
        totalProbation += prob;
        dataMonths++;
      }

      if (dataMonths > 0) {
        if (!data[1]) data[1] = {};
        data[1].voluntary_resignations = totalAfterProb;
        data[1].exclusions = 0;
        insights.push({ kpiCode: "HR1", field: "Voluntary Resignations", value: String(totalAfterProb), source: monthlySheet });
        insights.push({ kpiCode: "HR1", field: "Approved Exclusions", value: "0", source: monthlySheet + " (assumed)" });
        if (cohortSize !== null) {
          cohortSuggestion = cohortSize;
          setupUpdates.cohort_size = cohortSize;
          insights.push({ kpiCode: "HR1", field: "Cohort Size (Setup)", value: String(cohortSize), source: monthlySheet });
        }
        if (totalProbation > 0) {
          warnings.push(`${totalProbation} probation leavers detected in Q${quarter}. HR2 (New Employee Retention) requires "Passed Probation" count — not available in this report; please enter manually.`);
        }
      } else {
        warnings.push(`No Q${quarter} month data found in "${monthlySheet}".`);
      }
    }
  }

  // ── 2. Termination sheet → HR3 (resignation SLA) & HR1 cross-check ──
  const termSheet = wb.SheetNames.find(s => /terminat/i.test(s));
  if (termSheet) {
    const rows = sheetRows(termSheet);
    const hIdx = rows.findIndex(r =>
      r.some(c => /resignation|termination type|resign.*term/i.test(String(c)))
    );
    if (hIdx >= 0) {
      const header = rows[hIdx];
      const typeCol    = findCol(header, "resignation/termination", "type");
      const dateCol    = findCol(header, "termination date", "date");
      const probCol    = findCol(header, "probation");
      // Also look for the embedded month-summary columns (Month + Departed)
      const mSumCol    = findCol(header, "month");
      const deptCol    = findCol(header, "departed");

      // Method A: use embedded month-summary table
      const monthSummary: Record<number, number> = {};
      for (const row of rows.slice(hIdx + 1)) {
        const mName = String(row[mSumCol] ?? "").trim();
        const dept  = row[deptCol];
        if (mName && dept !== "" && dept !== undefined) {
          const mIdx = monthIndex(mName);
          if (mIdx > 0) monthSummary[mIdx] = Number(dept) || 0;
        }
      }

      // Total resigned vs terminated per quarter month
      let totalResignations = 0;
      let totalTerminations = 0;

      // Method B: parse individual rows with date conversion
      const hasDateData = dateCol >= 0;
      if (hasDateData) {
        for (const row of rows.slice(hIdx + 1)) {
          const rawDate = row[dateCol];
          if (!rawDate || typeof rawDate !== "number") continue;
          const month = excelSerialToMonth(rawDate);
          if (!qMonths.includes(month)) continue;
          const type = String(row[typeCol] ?? "").toLowerCase();
          if (type.includes("resign")) totalResignations++;
          if (type.includes("terminat")) totalTerminations++;
        }
      } else if (Object.keys(monthSummary).length > 0) {
        // Fall back to summary totals
        for (const m of qMonths) {
          const total = monthSummary[m] ?? 0;
          totalResignations += total; // can't distinguish type without date column
        }
      }

      const grandTotal = totalResignations + totalTerminations;
      if (grandTotal > 0) {
        if (!data[3]) data[3] = {};
        data[3].total_resignations = totalResignations;
        // notified_within_2h is not in this report
        insights.push({ kpiCode: "HR3", field: "Total Resignations", value: String(totalResignations), source: termSheet });
        warnings.push(`"Notified Within 2 Hours" (HR3) is not available in this report — please enter manually after import.`);
        if (totalTerminations > 0) {
          insights.push({ kpiCode: "HR3", field: "Terminations (info only)", value: String(totalTerminations), source: termSheet + " (not a KPI input)" });
        }
      }
    }
  }

  // ── 3. New Hires sheet → cohort sanity check / HR2 context ──
  const newHiresSheet = wb.SheetNames.find(s => /new.*hire|hire/i.test(s));
  if (newHiresSheet) {
    const rows = sheetRows(newHiresSheet);
    // Look for the embedded month→count summary (col 5-6 area typically)
    const hIdx = rows.findIndex(r => r.some(c => /new hires|new hire/i.test(String(c))));
    if (hIdx >= 0) {
      const header = rows[hIdx];
      const mCol = findCol(header, "month");
      const cCol = findCol(header, "new hire");
      let totalNewHires = 0;
      if (mCol >= 0 && cCol >= 0) {
        for (const row of rows.slice(hIdx + 1)) {
          const mName = String(row[mCol] ?? "").trim();
          const mIdx = monthIndex(mName);
          if (mIdx < 1 || !qMonths.includes(mIdx)) continue;
          totalNewHires += Number(row[cCol] ?? 0);
        }
        if (totalNewHires > 0) {
          insights.push({ kpiCode: "Info", field: "New Hires in Q" + quarter, value: String(totalNewHires), source: newHiresSheet + " (context only)" });
        }
      }
    }
  }

  // ── 4. Turnover aggregates (per-client sheet) → additional context ──
  const clientSheet = wb.SheetNames.find(s => /turnover.*client(?!s.*month)|client.*turn/i.test(s) && !/month/i.test(s));
  if (clientSheet) {
    const rows = sheetRows(clientSheet);
    const totalRow = rows.find(r => String(r[0]).toLowerCase() === "total");
    if (totalRow) {
      const hIdx = rows.findIndex(r => r.some(c => /overall turnover|overall.*rate/i.test(String(c))));
      if (hIdx >= 0) {
        const header = rows[hIdx];
        const overallCol = findCol(header, "overall turnover rate");
        const rate = overallCol >= 0 ? Number(totalRow[overallCol]) : null;
        if (rate !== null && !isNaN(rate)) {
          insights.push({ kpiCode: "Info", field: "Overall Turnover Rate (YTD)", value: (rate * 100).toFixed(2) + "%", source: clientSheet + " (context only)" });
        }
      }
    }
  }

  if (insights.length === 0) {
    warnings.push("Could not extract any KPI data from this file. The format may not be recognized. Supported: HC Monthly Report with sheets named 'Termination', 'New Hires', 'Turnover-month for clients'.");
  }

  return { data, cohortSuggestion, insights, warnings, setupUpdates };
}

// ─── Modal ────────────────────────────────────────────────────────────────────
interface Props {
  quarter: number;
  year: number;
  onClose: () => void;
  onApply: (data: KpiData, setupUpdates: Record<string, unknown>) => Promise<void>;
}

export function HRKpiImportModal({ quarter, year, onClose, onApply }: Props) {
  const [dragging,  setDragging]  = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [result,    setResult]    = useState<AnalysisResult | null>(null);
  const [fileName,  setFileName]  = useState<string>("");
  const [error,     setError]     = useState<string | null>(null);
  const [applying,  setApplying]  = useState(false);
  const [applied,   setApplied]   = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    setError(null);
    setResult(null);
    setFileName(file.name);
    setAnalysing(true);
    try {
      const buf = await file.arrayBuffer();
      const wb  = XLSX.read(buf, { type: "array" });
      const res = analyseWorkbook(wb, quarter, year);
      setResult(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to read file");
    } finally {
      setAnalysing(false);
    }
  }, [quarter, year]);

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  async function apply() {
    if (!result) return;
    setApplying(true);
    try {
      await onApply(result.data, result.setupUpdates);
      setApplied(true);
      setTimeout(onClose, 1400);
    } finally {
      setApplying(false);
    }
  }

  const kpiFieldCount = Object.values(result?.data ?? {}).reduce((s, v) => s + Object.keys(v).length, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-lg text-foreground">Import & Analyse Excel</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Q{quarter} {year} · HR KPIs auto-fill</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-lg hover:bg-white/[0.06]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

          {/* Upload zone */}
          <div
            className={cn(
              "border-2 border-dashed rounded-xl px-6 py-10 text-center cursor-pointer transition-all",
              dragging ? "border-primary bg-primary/10" : "border-border hover:border-primary/50 hover:bg-white/[0.03]"
            )}
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onClick={() => fileRef.current?.click()}
          >
            {analysing ? (
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="w-10 h-10 text-primary animate-spin" />
                <p className="text-sm font-bold text-foreground">Analysing {fileName}…</p>
                <p className="text-xs text-muted-foreground">Reading sheets, detecting columns, calculating KPI values</p>
              </div>
            ) : fileName && !error ? (
              <div className="flex flex-col items-center gap-2">
                <FileSpreadsheet className="w-9 h-9 text-emerald-400" />
                <p className="text-sm font-bold text-foreground">{fileName}</p>
                <p className="text-xs text-muted-foreground">Click or drop a new file to replace</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <FileSpreadsheet className="w-10 h-10 text-muted-foreground/40" />
                <div>
                  <p className="text-sm font-bold text-foreground">Drop your Excel file here or click to browse</p>
                  <p className="text-xs text-muted-foreground mt-1">Works with HC Monthly Reports, headcount files, and turnover sheets</p>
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

          {/* Analysis results */}
          {result && (
            <>
              {/* Warnings */}
              {result.warnings.length > 0 && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 space-y-1.5">
                  <p className="text-xs font-black uppercase tracking-wider text-amber-400 mb-1">Notes</p>
                  {result.warnings.map((w, i) => (
                    <p key={i} className="text-xs text-amber-300/90 flex items-start gap-1.5">
                      <Info className="w-3 h-3 flex-shrink-0 mt-0.5" /> {w}
                    </p>
                  ))}
                </div>
              )}

              {/* What was found */}
              {result.insights.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                    Analysis Results — {result.insights.length} data point{result.insights.length !== 1 ? "s" : ""} extracted
                  </p>
                  <div className="border border-border rounded-xl overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-white/[0.04] border-b border-border">
                          <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider w-16">KPI</th>
                          <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Field</th>
                          <th className="text-right px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Value</th>
                          <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider hidden sm:table-cell">Source sheet</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.insights.map((r, i) => {
                          const isInfo = r.kpiCode === "Info";
                          return (
                            <tr key={i} className={cn("border-b border-border/40", i % 2 === 0 ? "" : "bg-white/[0.01]", isInfo && "opacity-60")}>
                              <td className="px-3 py-2 font-mono font-black" style={{ color: isInfo ? "#94a3b8" : "#6366f1" }}>{r.kpiCode}</td>
                              <td className="px-3 py-2 text-foreground font-medium">{r.field}</td>
                              <td className="px-3 py-2 text-right font-bold text-foreground">{r.value}</td>
                              <td className="px-3 py-2 text-muted-foreground/60 hidden sm:table-cell truncate max-w-[160px]">{r.source}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[11px] text-muted-foreground/60">
                    Greyed rows are informational context only and will not be saved.
                    {result.cohortSuggestion !== null && ` Cohort size (${result.cohortSuggestion}) will also be updated in Setup.`}
                  </p>
                </div>
              )}

              {result.insights.length === 0 && result.warnings.length > 0 && (
                <div className="flex items-center gap-2 text-muted-foreground bg-white/[0.03] border border-border rounded-xl px-4 py-3">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <p className="text-sm">No KPI data could be extracted. Try a different file or check the format.</p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border flex-shrink-0">
          <button onClick={onClose} className="roblox-btn text-sm">Cancel</button>
          {applied ? (
            <div className="flex items-center gap-2 text-emerald-400 font-black text-sm">
              <CheckCircle className="w-4 h-4" /> Applied!
            </div>
          ) : (
            <button
              onClick={apply}
              disabled={!result || kpiFieldCount === 0 || applying || analysing}
              className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              {applying ? "Saving…" : `Apply ${kpiFieldCount} KPI Field${kpiFieldCount !== 1 ? "s" : ""}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
