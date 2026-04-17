import React, { useCallback, useRef, useState } from "react";
import { Upload, X, CheckCircle, AlertCircle, FileSpreadsheet, Loader2, Info, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import readXlsxFile, { readSheetNames } from "read-excel-file";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

// ─── Types ───────────────────────────────────────────────────────────────────
interface QuarterValues {
  voluntary_resignations: number | null;
  exclusions: number | null;
  documented_processes: number | null;
}

interface TimesheetEntry {
  client: string;
  month: number;
  due: number;
  on_time: number;
  no_errors: number;
}

interface Insight {
  field: string;
  value: string;
  source: string;
}

interface ParsedData {
  cohort_size: number | null;
  quarters: Record<1 | 2 | 3 | 4, QuarterValues>;
  timesheets: TimesheetEntry[];
  warnings: string[];
  insights: Insight[];
}

type SheetData = Record<string, unknown[][]>;

// ─── Helpers ──────────────────────────────────────────────────────────────────
const MONTH_NAMES = ["", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_FULL  = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const Q_MONTHS: Record<number, number[]> = { 1: [1, 2, 3], 2: [4, 5, 6], 3: [7, 8, 9], 4: [10, 11, 12] };

function monthIndex(name: unknown): number {
  const n = String(name ?? "").trim().toLowerCase();
  const exact = MONTH_NAMES.indexOf(n);
  if (exact > 0) return exact;
  return MONTH_NAMES.findIndex((m, i) => i > 0 && m.startsWith(n.substring(0, 3)));
}

function findColByKeywords(header: unknown[], ...keywords: string[]): number {
  return header.findIndex(c => keywords.some(kw => String(c ?? "").toLowerCase().includes(kw.toLowerCase())));
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

// ─── Parser ───────────────────────────────────────────────────────────────────
function parseKpiTracker(sheetNames: string[], sheetData: SheetData): ParsedData {
  const warnings: string[] = [];
  const insights: Insight[] = [];

  const blankQuarter = (): QuarterValues => ({
    voluntary_resignations: null,
    exclusions: null,
    documented_processes: null,
  });

  const quarters: Record<1 | 2 | 3 | 4, QuarterValues> = {
    1: blankQuarter(), 2: blankQuarter(), 3: blankQuarter(), 4: blankQuarter(),
  };

  let cohort_size: number | null = null;
  const timesheets: TimesheetEntry[] = [];

  function rows(name: string): unknown[][] {
    return sheetData[name] ?? [];
  }

  // ── Data Entry sheet ──────────────────────────────────────────────────────
  const dataEntrySheet = sheetNames.find(s =>
    /data.?entr/i.test(s) || /kpi.?data/i.test(s) || /input/i.test(s)
  );

  if (dataEntrySheet) {
    const deRows = rows(dataEntrySheet);

    // Detect Q column indices: look for a header row containing "Q1" "Q2" "Q3" "Q4"
    // Default per spec: Q1=col C (index 2), Q2=col D (3), Q3=col E (4), Q4=col F (5)
    let qCols: Record<1 | 2 | 3 | 4, number> = { 1: 2, 2: 3, 3: 4, 4: 5 };
    const headerRowIdx = deRows.findIndex(row =>
      [1, 2, 3, 4].some(q => row.some(c => /^q\s*0*[1-4]$/i.test(String(c ?? "").trim())))
    );
    if (headerRowIdx >= 0) {
      const hRow = deRows[headerRowIdx];
      for (const q of [1, 2, 3, 4] as const) {
        const idx = hRow.findIndex(c => new RegExp(`^q\\s*0*${q}$`, "i").test(String(c ?? "").trim()));
        if (idx >= 0) qCols[q] = idx;
      }
    }

    // Scan every row for relevant keywords; extract Q1-Q4 values
    for (let rowI = 0; rowI < deRows.length; rowI++) {
      const row = deRows[rowI];
      const label = String(row[0] ?? row[1] ?? "").trim().toLowerCase();
      if (!label) continue;

      // Cohort / opening size
      if (/cohort|opening.*size|opening.*cohort/i.test(label)) {
        const v = numOrNull(row[qCols[1]]) ?? numOrNull(row[2]) ?? numOrNull(row[1]);
        if (v !== null) {
          cohort_size = v;
          insights.push({ field: "Opening Cohort Size", value: String(v), source: dataEntrySheet });
        }
      }

      // HR1 — Voluntary Resignations
      if (/voluntary.*resign|resign.*voluntary/i.test(label)) {
        for (const q of [1, 2, 3, 4] as const) {
          const v = numOrNull(row[qCols[q]]);
          if (v !== null) quarters[q].voluntary_resignations = v;
        }
        const v1 = quarters[1].voluntary_resignations;
        if (v1 !== null) insights.push({ field: "HR1 Voluntary Resignations (Q1)", value: String(v1), source: dataEntrySheet });
      }

      // HR1 — Approved Exclusions
      if (/approv.*exclusion|exclusion.*approv|exclusion/i.test(label) && /resign|exclusion/i.test(label)) {
        for (const q of [1, 2, 3, 4] as const) {
          const v = numOrNull(row[qCols[q]]);
          if (v !== null) quarters[q].exclusions = v;
        }
        const v1 = quarters[1].exclusions;
        if (v1 !== null) insights.push({ field: "HR1 Approved Exclusions (Q1)", value: String(v1), source: dataEntrySheet });
      }

      // HR7 — Documented Processes
      if (/document.*process|process.*document|hr.*process|hr7.*doc|doc.*hr7/i.test(label) ||
          (/document/i.test(label) && /complet|done|process|audit/i.test(label))) {
        for (const q of [1, 2, 3, 4] as const) {
          const v = numOrNull(row[qCols[q]]);
          if (v !== null) quarters[q].documented_processes = v;
        }
        const v1 = quarters[1].documented_processes;
        if (v1 !== null) insights.push({ field: "HR7 Documented Processes (Q1)", value: String(v1), source: dataEntrySheet });
      }
    }

    // Fallback: try positional rows if keywords found nothing
    // Spec: Row 9 = voluntary_resignations (0-indexed: 8), Row 10 = exclusions (0-indexed: 9)
    if (deRows.length > 9) {
      for (const q of [1, 2, 3, 4] as const) {
        if (quarters[q].voluntary_resignations === null) {
          const v = numOrNull(deRows[8]?.[qCols[q]]);
          if (v !== null) quarters[q].voluntary_resignations = v;
        }
        if (quarters[q].exclusions === null) {
          const v = numOrNull(deRows[9]?.[qCols[q]]);
          if (v !== null) quarters[q].exclusions = v;
        }
      }
    }
    // Spec: HR7 rows 50-54 (0-indexed: 49-53)
    if (deRows.length > 49) {
      for (let rI = 49; rI <= Math.min(53, deRows.length - 1); rI++) {
        for (const q of [1, 2, 3, 4] as const) {
          if (quarters[q].documented_processes === null) {
            const v = numOrNull(deRows[rI]?.[qCols[q]]);
            if (v !== null) quarters[q].documented_processes = v;
          }
        }
      }
    }

  } else {
    warnings.push("Could not find a 'Data Entry' sheet — HR1 and HR7 values will need to be entered manually.");
  }

  // ── KPI5 / Timesheet sheet ─────────────────────────────────────────────────
  const kpi5Sheet = sheetNames.find(s =>
    /kpi\s*5/i.test(s) || /timesheet/i.test(s) || /timesheet.*kpi|kpi.*timesheet/i.test(s)
  );

  if (kpi5Sheet) {
    const tsRows = rows(kpi5Sheet);

    // Find the header row containing month/client/due/on-time/no-error columns
    const hIdx = tsRows.findIndex(row =>
      row.some(c => /^month$/i.test(String(c ?? "").trim())) ||
      row.some(c => /client|company|account/i.test(String(c ?? ""))) &&
      row.some(c => /due|total/i.test(String(c ?? "")))
    );

    if (hIdx >= 0) {
      const header = tsRows[hIdx];
      const monthCol   = findColByKeywords(header, "month");
      const clientCol  = findColByKeywords(header, "client", "company", "account");
      const dueCol     = findColByKeywords(header, "due", "total timesheets", "timesheets due");
      const onTimeCol  = findColByKeywords(header, "on time", "ontime", "submitted on", "3rd", "by 3rd", "on-time");
      const noErrCol   = findColByKeywords(header, "no error", "without error", "no_error", "accurate", "error free");

      let currentMonth = 0;
      for (const row of tsRows.slice(hIdx + 1)) {
        const rawMonth = row[monthCol >= 0 ? monthCol : 0];
        const mIdx = monthIndex(rawMonth);
        if (mIdx > 0) currentMonth = mIdx;
        if (currentMonth === 0) continue;

        const clientName = String(row[clientCol >= 0 ? clientCol : 1] ?? "").trim();
        if (!clientName || /total|sum|average|subtotal/i.test(clientName)) continue;

        const due     = numOrNull(dueCol     >= 0 ? row[dueCol]    : null) ?? 0;
        const onTime  = numOrNull(onTimeCol  >= 0 ? row[onTimeCol] : null) ?? 0;
        const noErr   = numOrNull(noErrCol   >= 0 ? row[noErrCol]  : null) ?? 0;

        if (due > 0 || onTime > 0 || noErr > 0) {
          timesheets.push({ client: clientName, month: currentMonth, due, on_time: onTime, no_errors: noErr });
        }
      }

      if (timesheets.length > 0) {
        const clientSet = Array.from(new Set(timesheets.map(t => t.client)));
        insights.push({ field: "Timesheet Clients (HR5)", value: clientSet.join(", "), source: kpi5Sheet });
        insights.push({ field: "Timesheet Rows", value: String(timesheets.length), source: kpi5Sheet });
      } else {
        warnings.push(`Found sheet "${kpi5Sheet}" but could not parse timesheet rows. Check that columns include "Month", "Client", "Due", "On Time", "No Errors".`);
      }
    } else {
      warnings.push(`Sheet "${kpi5Sheet}" found but no recognisable header row detected.`);
    }
  } else {
    warnings.push("No KPI5/Timesheet sheet found — HR5 timesheet data will not be imported.");
  }

  // Quality checks
  if (quarters[1].voluntary_resignations === null) {
    warnings.push("HR1: Voluntary Resignations not found in Data Entry sheet.");
  }
  if (quarters[1].exclusions === null) {
    warnings.push("HR1: Approved Exclusions not found in Data Entry sheet.");
  }
  if (quarters[1].documented_processes === null) {
    warnings.push("HR7: Documented Processes not found in Data Entry sheet.");
  }

  return { cohort_size, quarters, timesheets, warnings, insights };
}

// ─── Review helpers ───────────────────────────────────────────────────────────
function pct(n: number | null): string {
  if (n === null) return "N/A";
  return `${(n * 100).toFixed(1)}%`;
}

function computeHR5ForQuarter(timesheets: TimesheetEntry[], q: number): number | null {
  const months = Q_MONTHS[q];
  const rows = timesheets.filter(t => months.includes(t.month));
  if (rows.length === 0) return null;
  const due  = rows.reduce((s, r) => s + r.due, 0);
  if (due === 0) return null;
  const onT  = rows.reduce((s, r) => s + r.on_time, 0);
  const noE  = rows.reduce((s, r) => s + r.no_errors, 0);
  return (onT / due) * 0.7 + (noE / due) * 0.3;
}

function computeHR1ForQuarter(cohort_size: number, q: QuarterValues): number | null {
  if (cohort_size === 0 || q.voluntary_resignations === null) return null;
  const adjusted = cohort_size - (q.exclusions ?? 0);
  if (adjusted <= 0) return null;
  return (adjusted - q.voluntary_resignations) / adjusted;
}

// ─── Modal ────────────────────────────────────────────────────────────────────
interface Props {
  year: number;
  onClose: () => void;
  onSaved: (quarter: number) => void;
}

export function HRKpiQuarterlyImportModal({ year, onClose, onSaved }: Props) {
  const [dragging,   setDragging]   = useState(false);
  const [analysing,  setAnalysing]  = useState(false);
  const [parsed,     setParsed]     = useState<ParsedData | null>(null);
  const [fileName,   setFileName]   = useState("");
  const [error,      setError]      = useState<string | null>(null);
  const [saving,     setSaving]     = useState(false);
  const [saved,      setSaved]      = useState(false);
  const [quarter,    setQuarter]    = useState<1 | 2 | 3 | 4>(1);
  const [cohortEdit, setCohortEdit] = useState<string>("");
  const [hrVals,     setHrVals]     = useState<QuarterValues>(
    { voluntary_resignations: null, exclusions: null, documented_processes: null }
  );
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    setError(null); setParsed(null); setSaved(false); setFileName(file.name);
    setAnalysing(true);
    try {
      const sheetNames = await readSheetNames(file);
      const sheetData: SheetData = {};
      for (const name of sheetNames) {
        const rawRows = await readXlsxFile(file, { sheet: name });
        sheetData[name] = rawRows.map(row => row.map(cell => (cell === null ? "" : cell)));
      }
      const result = parseKpiTracker(sheetNames, sheetData);
      setParsed(result);
      // Pre-fill fields for the current quarter
      const q = quarter as 1|2|3|4;
      setHrVals(result.quarters[q]);
      setCohortEdit(result.cohort_size != null ? String(result.cohort_size) : "");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to read file");
    } finally { setAnalysing(false); }
  }, [quarter]);

  // When quarter changes, sync editable values from parsed data
  function changeQuarter(q: 1 | 2 | 3 | 4) {
    setQuarter(q);
    if (parsed) {
      setHrVals(parsed.quarters[q]);
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  async function save() {
    if (!parsed) return;
    setSaving(true);
    setError(null);
    try {
      const body = {
        year,
        quarter,
        cohort_size: cohortEdit !== "" ? Number(cohortEdit) : parsed.cohort_size,
        hr1: {
          voluntary_resignations: hrVals.voluntary_resignations ?? 0,
          exclusions: hrVals.exclusions ?? 0,
        },
        hr7: hrVals.documented_processes !== null ? {
          documented_processes: hrVals.documented_processes,
        } : undefined,
        timesheets: parsed.timesheets.filter(t => Q_MONTHS[quarter].includes(t.month)),
      };
      const res = await fetch(`${API}/api/hr-ops/quarterly-import`, {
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
      setSaved(true);
      setTimeout(() => onSaved(quarter), 1200);
    } finally { setSaving(false); }
  }

  const qMonths = Q_MONTHS[quarter];
  const qTimesheets = parsed?.timesheets.filter(t => qMonths.includes(t.month)) ?? [];
  const hr5Preview = computeHR5ForQuarter(parsed?.timesheets ?? [], quarter);
  const cohortNum = cohortEdit !== "" ? Number(cohortEdit) : (parsed?.cohort_size ?? 0);
  const hr1Preview = computeHR1ForQuarter(cohortNum, hrVals);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-lg text-foreground">Import KPI Tracker — Quarterly</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{year} · one Excel upload = entire quarter updated</p>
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
                <p className="text-sm font-bold text-foreground">Analysing {fileName}…</p>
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
                  <p className="text-sm font-bold text-foreground">Drop KPI Tracker Excel here or click to browse</p>
                  <p className="text-xs text-muted-foreground mt-1">Reads: Data Entry, KPI5, Engine sheets</p>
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

          {parsed && (
            <>
              {/* Quarter selector */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  Quarter to Import
                </label>
                <div className="flex gap-2">
                  {([1, 2, 3, 4] as const).map(q => (
                    <button
                      key={q}
                      onClick={() => changeQuarter(q)}
                      className={cn(
                        "flex-1 py-2 rounded-lg text-sm font-bold border transition-all",
                        quarter === q
                          ? "bg-primary/20 text-primary border-primary/40"
                          : "bg-card text-muted-foreground border-border hover:border-primary/30"
                      )}
                    >Q{q}</button>
                  ))}
                </div>
                <p className="text-[10px] text-muted-foreground/60">
                  Months: {qMonths.map(m => MONTH_FULL[m]).join(", ")}
                </p>
              </div>

              {/* Warnings */}
              {parsed.warnings.length > 0 && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 space-y-1.5">
                  {parsed.warnings.map((w, i) => (
                    <p key={i} className="text-xs text-amber-300/90 flex items-start gap-1.5">
                      <AlertCircle className="w-3 h-3 flex-shrink-0 mt-0.5" /> {w}
                    </p>
                  ))}
                </div>
              )}

              {/* Editable values */}
              <div className="border border-border rounded-xl overflow-hidden">
                <div className="bg-white/[0.04] border-b border-border px-4 py-2.5">
                  <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                    Values for Q{quarter} — Review &amp; Edit Before Saving
                  </p>
                </div>
                <div className="p-4 space-y-4">

                  {/* Setup */}
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">Setup</p>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">Opening Cohort Size</label>
                      <input
                        type="number" min={0}
                        className="rpg-input text-sm w-full max-w-[200px]"
                        value={cohortEdit}
                        placeholder="e.g. 178"
                        onChange={e => setCohortEdit(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* HR1 */}
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">HR1 — Existing Employee Retention</p>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">Voluntary Resignations</label>
                        <input
                          type="number" min={0}
                          className="rpg-input text-sm w-full"
                          value={hrVals.voluntary_resignations ?? ""}
                          placeholder="0"
                          onChange={e => setHrVals(v => ({ ...v, voluntary_resignations: e.target.value === "" ? null : Number(e.target.value) }))}
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">Approved Exclusions</label>
                        <input
                          type="number" min={0}
                          className="rpg-input text-sm w-full"
                          value={hrVals.exclusions ?? ""}
                          placeholder="0"
                          onChange={e => setHrVals(v => ({ ...v, exclusions: e.target.value === "" ? null : Number(e.target.value) }))}
                        />
                      </div>
                    </div>
                    {hr1Preview !== null && (
                      <p className="text-xs text-muted-foreground mt-1.5">
                        → HR1 Score: <span className={cn("font-bold", hr1Preview >= 0.97 ? "text-emerald-400" : "text-red-400")}>{pct(hr1Preview)}</span>
                        <span className="text-muted-foreground/60 ml-1">(target Q{quarter} ≥ {quarter === 1 ? "97" : quarter === 2 ? "95" : quarter === 3 ? "92" : "90"}%)</span>
                      </p>
                    )}
                  </div>

                  {/* HR7 */}
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">HR7 — Process Documentation</p>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">
                        Documented Processes (target Q{quarter}: {quarter === 1 ? 5 : 9})
                      </label>
                      <input
                        type="number" min={0}
                        className="rpg-input text-sm w-full max-w-[200px]"
                        value={hrVals.documented_processes ?? ""}
                        placeholder={quarter === 1 ? "5" : "9"}
                        onChange={e => setHrVals(v => ({ ...v, documented_processes: e.target.value === "" ? null : Number(e.target.value) }))}
                      />
                    </div>
                    {hrVals.documented_processes !== null && (
                      <p className="text-xs text-muted-foreground mt-1.5">
                        → HR7 Score: <span className={cn("font-bold",
                          hrVals.documented_processes / (quarter === 1 ? 5 : 9) >= 1 ? "text-emerald-400" : "text-red-400"
                        )}>{pct(Math.min(hrVals.documented_processes / (quarter === 1 ? 5 : 9), 1))}</span>
                      </p>
                    )}
                  </div>

                  {/* HR5 timesheets */}
                  {qTimesheets.length > 0 && (
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">
                        HR5 — Timesheets ({qTimesheets.length} rows for Q{quarter})
                      </p>
                      <div className="border border-border rounded-xl overflow-hidden">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="bg-white/[0.04] border-b border-border">
                              <th className="px-3 py-2 text-left font-black text-muted-foreground uppercase tracking-wider">Month</th>
                              <th className="px-3 py-2 text-left font-black text-muted-foreground uppercase tracking-wider">Client</th>
                              <th className="px-3 py-2 text-right font-black text-muted-foreground uppercase tracking-wider">Due</th>
                              <th className="px-3 py-2 text-right font-black text-muted-foreground uppercase tracking-wider">On Time</th>
                              <th className="px-3 py-2 text-right font-black text-muted-foreground uppercase tracking-wider">No Errors</th>
                            </tr>
                          </thead>
                          <tbody>
                            {qTimesheets.map((t, i) => (
                              <tr key={i} className={cn("border-b border-border/30 last:border-0", i % 2 === 0 ? "" : "bg-white/[0.01]")}>
                                <td className="px-3 py-1.5 text-muted-foreground">{MONTH_FULL[t.month]}</td>
                                <td className="px-3 py-1.5 font-medium text-foreground">{t.client}</td>
                                <td className="px-3 py-1.5 text-right font-mono text-foreground">{t.due}</td>
                                <td className="px-3 py-1.5 text-right font-mono text-foreground">{t.on_time}</td>
                                <td className="px-3 py-1.5 text-right font-mono text-foreground">{t.no_errors}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {hr5Preview !== null && (
                        <p className="text-xs text-muted-foreground mt-1.5">
                          → HR5 Score: <span className={cn("font-bold", hr5Preview >= 0.9 ? "text-emerald-400" : hr5Preview >= 0.7 ? "text-amber-400" : "text-red-400")}>
                            {pct(hr5Preview)}
                          </span>
                          <span className="text-muted-foreground/60 ml-1">(formula: on-time×0.7 + accurate×0.3)</span>
                        </p>
                      )}
                    </div>
                  )}

                  {/* Extraction insights */}
                  {parsed.insights.length > 0 && (
                    <details className="group">
                      <summary className="text-[10px] font-black uppercase tracking-wider text-muted-foreground cursor-pointer select-none list-none flex items-center gap-1">
                        <ChevronDown className="w-3 h-3 group-open:rotate-180 transition-transform" /> Show Extraction Log
                      </summary>
                      <div className="mt-2 border border-border/50 rounded-xl overflow-hidden">
                        <table className="w-full text-xs">
                          <tbody>
                            {parsed.insights.map((r, i) => (
                              <tr key={i} className={cn("border-b border-border/30 last:border-0", i % 2 === 0 ? "" : "bg-white/[0.01]")}>
                                <td className="px-3 py-1.5 font-medium text-foreground w-1/2">{r.field}</td>
                                <td className="px-3 py-1.5 text-right font-mono text-foreground">{r.value}</td>
                                <td className="px-3 py-1.5 text-muted-foreground/40 text-[10px] hidden sm:table-cell truncate max-w-[100px]">{r.source}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  )}
                </div>
              </div>

              {/* Notes */}
              <div className="bg-white/[0.03] border border-border/50 rounded-xl px-4 py-3 space-y-1">
                <p className="text-xs text-muted-foreground flex items-start gap-1.5">
                  <Info className="w-3 h-3 flex-shrink-0 mt-0.5" />
                  HR2, HR3, HR4, HR6 are not in this tracker — enter them manually in KPI Data Entry after importing.
                </p>
                <p className="text-xs text-muted-foreground flex items-start gap-1.5">
                  <Info className="w-3 h-3 flex-shrink-0 mt-0.5" />
                  Existing monthly records for this quarter will not be overwritten.
                </p>
              </div>

              {saved && (
                <div className="flex items-center gap-2 text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3">
                  <CheckCircle className="w-4 h-4" />
                  <p className="text-sm font-black">Q{quarter} {year} data saved — scorecard updated.</p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border flex-shrink-0">
          <button onClick={onClose} className="roblox-btn text-sm">
            {saved ? "Close" : "Cancel"}
          </button>
          {!saved && parsed && (
            <button
              onClick={save}
              disabled={saving || analysing}
              className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {saving ? "Saving…" : `Save Q${quarter} ${year}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
