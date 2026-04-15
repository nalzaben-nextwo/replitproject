import React, { useCallback, useRef, useState } from "react";
import { Upload, X, CheckCircle, AlertCircle, FileSpreadsheet, Loader2, Info, Calendar } from "lucide-react";
import { cn } from "@/lib/utils";
import * as XLSX from "xlsx";

// ─── Types ───────────────────────────────────────────────────────────────────
type KpiData = Record<number, Record<string, unknown>>;

interface AnalysisResult {
  data: KpiData;
  insights: { kpiCode: string; field: string; value: string; source: string }[];
  warnings: string[];
  notes: string[];
  setupUpdates: Record<string, unknown>;
  detectedMonths: string[];   // human-readable list of months with data
  detectedQuarter: number | null; // quarter inferred from data (may differ from selection)
}

// ─── Month helpers ────────────────────────────────────────────────────────────
const MONTH_NAMES_LOWER = ["","january","february","march","april","may","june","july","august","september","october","november","december"];
const MONTH_LABELS       = ["","Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function monthIndex(name: string): number {
  const n = String(name).trim().toLowerCase();
  const idx = MONTH_NAMES_LOWER.indexOf(n);
  if (idx > 0) return idx;
  // also match short names: jan→1, feb→2 …
  return MONTH_NAMES_LOWER.findIndex((m, i) => i > 0 && m.startsWith(n.substring(0, 3)));
}

function quarterOf(month: number): number {
  return Math.ceil(month / 3);
}

// ─── Core analyser ────────────────────────────────────────────────────────────
function analyseWorkbook(wb: XLSX.WorkBook, selectedQuarter: number, _year: number): AnalysisResult {
  const insights: AnalysisResult["insights"] = [];
  const warnings: string[] = [];
  const notes: string[] = [];
  const data: KpiData = {};
  const setupUpdates: Record<string, unknown> = {};
  const detectedMonths: string[] = [];
  let detectedQuarter: number | null = null;

  function sheetRows(name: string): unknown[][] {
    const ws = wb.Sheets[name];
    return ws ? (XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as unknown[][]) : [];
  }

  function findCol(header: unknown[], ...keywords: string[]): number {
    return header.findIndex(c =>
      keywords.some(kw => String(c ?? "").toLowerCase().includes(kw.toLowerCase()))
    );
  }

  // ── Step 1: "Turnover-month for clients" → detect active months & HR1 data ──
  const monthlySheet = wb.SheetNames.find(s => /turnover.*month|month.*client/i.test(s));

  // Collect per-month rows with real data
  interface MonthData {
    month: number;           // 1–12
    label: string;
    cohortStart: number;
    afterProbationLeft: number;
    probationLeft: number;
    totalLeft: number;
  }
  const monthRows: MonthData[] = [];

  if (monthlySheet) {
    const rows = sheetRows(monthlySheet);
    const hIdx = rows.findIndex(r =>
      r.some(c => /employees\s*(start|end|left)/i.test(String(c ?? "")))
    );
    if (hIdx >= 0) {
      const header     = rows[hIdx];
      const startCol   = findCol(header, "start of month", "employees start");
      const probCol    = findCol(header, "left (probation)", "left probation");
      const afterCol   = findCol(header, "left (after probation)", "after probation");
      const totalCol   = findCol(header, "total employees left", "total left");

      for (const row of rows.slice(hIdx + 1)) {
        const mName = String(row[0] ?? "").trim();
        const mIdx  = monthIndex(mName);
        if (mIdx < 1) continue;

        const start     = Number(row[startCol] ?? 0) || 0;
        const probation = Number(row[probCol]  ?? 0) || 0;
        const afterProb = Number(row[afterCol] ?? 0) || 0;
        const total     = Number(row[totalCol] ?? 0) || 0;

        // A month is "active" = has headcount start data
        if (start > 0) {
          monthRows.push({ month: mIdx, label: MONTH_LABELS[mIdx], cohortStart: start, afterProbationLeft: afterProb, probationLeft: probation, totalLeft: total });
        }
      }
    }
  }

  // Filter to months that actually have departure data (full picture)
  // OR at minimum just have employees (even if no departures yet this period)
  const activeMonths = monthRows.filter(m => m.totalLeft > 0 || m.afterProbationLeft > 0);
  const allHeadcountMonths = monthRows; // all months with any headcount

  // Use active months for the main data; fall back to all headcount months for cohort
  const workingMonths = activeMonths.length > 0 ? activeMonths : allHeadcountMonths;

  // Determine which quarter the data belongs to
  const quarterMonths = workingMonths.map(m => quarterOf(m.month));
  const uniqueQuarters = [...new Set(quarterMonths)];
  if (uniqueQuarters.length === 1) {
    detectedQuarter = uniqueQuarters[0];
  } else if (uniqueQuarters.length > 1) {
    // If months span multiple quarters, use selected quarter as tie-breaker
    detectedQuarter = selectedQuarter;
  }

  // Months to show in UI
  workingMonths.forEach(m => detectedMonths.push(`${m.label} (${m.cohortStart} employees)`));

  // Warn if detected quarter differs from selected
  if (detectedQuarter !== null && detectedQuarter !== selectedQuarter) {
    warnings.push(
      `Data in this file belongs to Q${detectedQuarter}, but you have Q${selectedQuarter} selected. ` +
      `Switch to Q${detectedQuarter} before applying, or the data will be saved to the wrong quarter.`
    );
  }

  // Build HR1 values from active months
  if (workingMonths.length > 0) {
    const cohortStart = workingMonths[0].cohortStart; // headcount at start of first active month
    const totalVoluntary = workingMonths.reduce((s, m) => s + m.afterProbationLeft, 0);

    data[1] = { voluntary_resignations: totalVoluntary, exclusions: 0 };
    setupUpdates.cohort_size = cohortStart;

    insights.push({ kpiCode: "HR1", field: "Cohort Size (Setup)", value: String(cohortStart), source: monthlySheet ?? "monthly sheet" });
    insights.push({ kpiCode: "HR1", field: "Voluntary Resignations", value: String(totalVoluntary), source: monthlySheet ?? "monthly sheet" });
    insights.push({ kpiCode: "HR1", field: "Approved Exclusions", value: "0", source: "assumed (not in report)" });

    if (totalVoluntary === 0 && workingMonths.some(m => m.totalLeft > 0)) {
      notes.push(`All ${workingMonths.reduce((s,m)=>s+m.totalLeft,0)} departures in the detected month(s) were during probation — voluntary resignation count is 0 for this period.`);
    }
  }

  // ── Step 2: "Termination" sheet → HR3 (total resignations) ──
  // Strategy: use the embedded Month/Departed summary to identify which months
  // had departures, then count resignation types from the full termination list
  // (all records belong to the months reported in the summary).

  const termSheet = wb.SheetNames.find(s => /terminat/i.test(s));
  if (termSheet) {
    const rows = sheetRows(termSheet);
    const hIdx = rows.findIndex(r =>
      r.some(c => /resignation.*termination|termination.*type|^type$/i.test(String(c ?? "")))
    );
    if (hIdx >= 0) {
      const header = rows[hIdx];
      const typeCol    = findCol(header, "resignation/termination", "type");
      const mSumCol    = findCol(header, "month");
      const deptCol    = findCol(header, "departed");

      // Build month→departed summary from embedded lookup table
      const monthHasDepartures = new Set<number>();
      if (mSumCol >= 0 && deptCol >= 0) {
        for (const row of rows.slice(hIdx + 1)) {
          const mName  = String(row[mSumCol] ?? "").trim();
          const mIdx   = monthIndex(mName);
          const dept   = Number(row[deptCol] ?? 0);
          if (mIdx > 0 && dept > 0) monthHasDepartures.add(mIdx);
        }
      }

      // Decide which months to count resignations for:
      // Use detected months if available, else fall back to months with departures in summary
      const targetMonths = workingMonths.length > 0
        ? new Set(workingMonths.map(m => m.month))
        : monthHasDepartures;

      // If termination sheet has no month summary, count all rows
      const useAllRows = targetMonths.size === 0 && monthHasDepartures.size === 0;

      // Count resignations from the full list
      // All termination records in the file belong to the periods in the month summary
      let totalResignations = 0;
      let totalTerminations = 0;

      for (const row of rows.slice(hIdx + 1)) {
        // Skip rows that are clearly the embedded summary (no employee data)
        const typeVal = String(row[typeCol] ?? "").trim();
        if (!typeVal) continue;

        const isResignation = /resign/i.test(typeVal);
        const isTermination = /terminat/i.test(typeVal);

        if (useAllRows || targetMonths.size > 0) {
          if (isResignation) totalResignations++;
          else if (isTermination) totalTerminations++;
        }
      }

      if (totalResignations + totalTerminations > 0) {
        data[3] = { total_resignations: totalResignations };
        insights.push({ kpiCode: "HR3", field: "Total Resignations", value: String(totalResignations), source: termSheet });
        if (totalTerminations > 0) {
          insights.push({ kpiCode: "HR3", field: "Terminations (context only)", value: String(totalTerminations), source: termSheet + " — not a KPI input" });
        }
        notes.push(`"Notified Within 2 Hours" (HR3) is not in this report — enter manually after import.`);
      }
    }
  }

  // ── Step 3: New Hires sheet → context ──
  const newHiresSheet = wb.SheetNames.find(s => /new.*hire/i.test(s));
  if (newHiresSheet) {
    const rows = sheetRows(newHiresSheet);
    const hIdx = rows.findIndex(r => r.some(c => /new hire|new hires/i.test(String(c ?? ""))));
    if (hIdx >= 0) {
      const header = rows[hIdx];
      const mCol   = findCol(header, "month");
      const cCol   = findCol(header, "new hire");
      if (mCol >= 0 && cCol >= 0) {
        let totalNewHires = 0;
        const targetMonthNums = new Set(workingMonths.map(m => m.month));
        for (const row of rows.slice(hIdx + 1)) {
          const mIdx = monthIndex(String(row[mCol] ?? ""));
          if (mIdx < 1) continue;
          if (targetMonthNums.size > 0 && !targetMonthNums.has(mIdx)) continue;
          totalNewHires += Number(row[cCol] ?? 0) || 0;
        }
        if (totalNewHires > 0) {
          const periodLabel = detectedMonths.length > 0 ? detectedMonths.map(m => m.split(" ")[0]).join("+") : `Q${selectedQuarter}`;
          insights.push({ kpiCode: "Info", field: `New Hires (${periodLabel})`, value: String(totalNewHires), source: newHiresSheet + " — context only" });
        }
      }
    }
  }

  if (insights.length === 0) {
    warnings.push(
      "No KPI data could be extracted. Supported format: HC Monthly Report with sheets named " +
      "'Termination', 'New Hires', and 'Turnover-month for clients'."
    );
  }

  return { data, insights, warnings, notes, setupUpdates, detectedMonths, detectedQuarter };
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
      setResult(analyseWorkbook(wb, quarter, year));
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
  const hasQuarterMismatch = result?.detectedQuarter !== null && result?.detectedQuarter !== quarter;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-lg text-foreground">Import &amp; Analyse Excel</h2>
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
                <p className="text-xs text-muted-foreground">Detecting months, extracting KPI values</p>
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
                  <p className="text-sm font-bold text-foreground">Drop your HC Monthly Report here or click to browse</p>
                  <p className="text-xs text-muted-foreground mt-1">The system detects which month the report covers automatically</p>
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

          {/* Detected months banner */}
          {result && result.detectedMonths.length > 0 && (
            <div className={cn(
              "flex items-start gap-3 rounded-xl px-4 py-3 border",
              hasQuarterMismatch
                ? "bg-amber-500/10 border-amber-500/30"
                : "bg-primary/10 border-primary/30"
            )}>
              <Calendar className={cn("w-4 h-4 mt-0.5 flex-shrink-0", hasQuarterMismatch ? "text-amber-400" : "text-primary")} />
              <div>
                <p className={cn("text-sm font-black", hasQuarterMismatch ? "text-amber-300" : "text-foreground")}>
                  {hasQuarterMismatch
                    ? `Data detected in Q${result.detectedQuarter} — you have Q${quarter} selected`
                    : `Month data detected: ${result.detectedMonths.join(", ")}`}
                </p>
                {hasQuarterMismatch && (
                  <p className="text-xs text-amber-400/80 mt-0.5">
                    Close this dialog, switch to Q{result.detectedQuarter}, then re-open Import to apply data to the correct quarter.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Warnings (serious) */}
          {result && result.warnings.length > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 space-y-1.5">
              <p className="text-xs font-black uppercase tracking-wider text-amber-400 mb-1">Warnings</p>
              {result.warnings.map((w, i) => (
                <p key={i} className="text-xs text-amber-300/90 flex items-start gap-1.5">
                  <AlertCircle className="w-3 h-3 flex-shrink-0 mt-0.5" /> {w}
                </p>
              ))}
            </div>
          )}

          {/* Notes (soft informational) */}
          {result && result.notes.length > 0 && (
            <div className="bg-white/[0.03] border border-border rounded-xl px-4 py-3 space-y-1.5">
              <p className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1">Notes</p>
              {result.notes.map((n, i) => (
                <p key={i} className="text-xs text-muted-foreground flex items-start gap-1.5">
                  <Info className="w-3 h-3 flex-shrink-0 mt-0.5" /> {n}
                </p>
              ))}
            </div>
          )}

          {/* Analysis results table */}
          {result && result.insights.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                {result.insights.filter(i => i.kpiCode !== "Info").length} KPI field{result.insights.filter(i => i.kpiCode !== "Info").length !== 1 ? "s" : ""} extracted
              </p>
              <div className="border border-border rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-white/[0.04] border-b border-border">
                      <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider w-16">KPI</th>
                      <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Field</th>
                      <th className="text-right px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Value</th>
                      <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider hidden sm:table-cell">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.insights.map((r, i) => {
                      const isInfo = r.kpiCode === "Info";
                      return (
                        <tr key={i} className={cn("border-b border-border/40 last:border-0", i % 2 === 0 ? "" : "bg-white/[0.01]", isInfo && "opacity-55")}>
                          <td className="px-3 py-2 font-mono font-black" style={{ color: isInfo ? "#94a3b8" : "#6366f1" }}>{r.kpiCode}</td>
                          <td className="px-3 py-2 text-foreground font-medium">{r.field}</td>
                          <td className="px-3 py-2 text-right font-bold text-foreground">{r.value}</td>
                          <td className="px-3 py-2 text-muted-foreground/60 hidden sm:table-cell truncate max-w-[180px]">{r.source}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-muted-foreground/60">
                Greyed rows are for context only and will not be saved.
                {result.setupUpdates.cohort_size !== undefined && ` Cohort size (${result.setupUpdates.cohort_size}) will also be updated in Setup.`}
              </p>
            </div>
          )}

          {result && result.insights.length === 0 && result.warnings.length > 0 && (
            <div className="flex items-center gap-2 text-muted-foreground bg-white/[0.03] border border-border rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <p className="text-sm">No KPI data could be extracted. Try a different file.</p>
            </div>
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
              disabled={!result || kpiFieldCount === 0 || applying || analysing || hasQuarterMismatch}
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
