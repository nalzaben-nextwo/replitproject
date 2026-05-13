import React, { useCallback, useRef, useState } from "react";
import { Upload, X, CheckCircle, AlertCircle, FileSpreadsheet, Loader2, Info, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import readXlsxFile, { readSheetNames } from "read-excel-file";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

// ─── Types ───────────────────────────────────────────────────────────────────
interface QuarterValues {
  // HR1
  voluntary_resignations: number | null;
  exclusions: number | null;
  // HR2
  passed_probation: number | null;
  left_after_probation: number | null;
  // HR3
  total_resignations: number | null;
  notified_within_2h: number | null;
  // HR4
  leaders_retained: number | null;
  // HR7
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
  leadership_count: number | null;
  quarters: Record<1 | 2 | 3 | 4, QuarterValues>;
  timesheets: TimesheetEntry[];
  warnings: string[];
  insights: Insight[];
  suggestedQuarter: 1 | 2 | 3 | 4;
}

type SheetData = Record<string, unknown[][]>;

// ─── Helpers ──────────────────────────────────────────────────────────────────
const MONTH_NAMES = ["", "january", "february", "march", "april", "may", "june",
                     "july", "august", "september", "october", "november", "december"];
const MONTH_FULL  = ["", "January", "February", "March", "April", "May", "June",
                     "July", "August", "September", "October", "November", "December"];
const Q_MONTHS: Record<number, number[]> = { 1:[1,2,3], 2:[4,5,6], 3:[7,8,9], 4:[10,11,12] };

function monthIndex(name: unknown): number {
  const n = String(name ?? "").trim().toLowerCase();
  if (!n) return 0;
  const exact = MONTH_NAMES.indexOf(n);
  if (exact > 0) return exact;
  return MONTH_NAMES.findIndex((m, i) => i > 0 && m.startsWith(n.substring(0, 3)));
}

// Treat blank, Excel errors (#DIV/0! etc.) and NaN as null
function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Error) return null;
  const s = String(v).trim();
  if (s === "" || s.startsWith("#") || s.toLowerCase() === "nan") return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

// ─── Positional parser ────────────────────────────────────────────────────────
// Data Entry sheet row layout (0-indexed):
//   Row 4  col 2      = Cohort Size
//   Row 5  col 2      = Leadership Count
//   Row 9  cols 2-5   = HR1 Voluntary Resignations  Q1-Q4
//   Row 10 cols 2-5   = HR1 Approved Exclusions      Q1-Q4
//   Row 14 cols 2-5   = HR2 Passed Probation          Q1-Q4
//   Row 15 cols 2-5   = HR2 Left After Probation      Q1-Q4
//   Row 19 cols 2-5   = HR3 Total Resignations        Q1-Q4
//   Row 20 cols 2-5   = HR3 Notified within 2hr       Q1-Q4
//   Row 24 cols 2-5   = HR4 Leaders Retained          Q1-Q4
//   Row 50 cols 2-5   = HR7 Docs Completed            Q1-Q4
//
// KPI5 sheet row layout (0-indexed):
//   Row 1  header: Col0=Month, Col1=RowType, Col2=ELM, Col3=TCC, Col4=CS, Col5=Tahaluf
//   Starting row 2, every 4 rows = one month:
//     offset 0 = Due
//     offset 1 = Submitted by 3rd (OnTime)
//     offset 2 = Submission Rate  — SKIP
//     offset 3 = Submitted w/o Errors (NoErrors)

function parseKpiTracker(sheetNames: string[], sheetData: SheetData): ParsedData {
  const warnings: string[] = [];
  const insights: Insight[] = [];

  const blankQ = (): QuarterValues => ({
    voluntary_resignations: null, exclusions: null,
    passed_probation: null, left_after_probation: null,
    total_resignations: null, notified_within_2h: null,
    leaders_retained: null,
    documented_processes: null,
  });

  const quarters: Record<1 | 2 | 3 | 4, QuarterValues> = {
    1: blankQ(), 2: blankQ(), 3: blankQ(), 4: blankQ(),
  };

  let cohort_size: number | null = null;
  let leadership_count: number | null = null;
  const timesheets: TimesheetEntry[] = [];

  function getRows(name: string): unknown[][] {
    return sheetData[name] ?? [];
  }

  // ── 1. Data Entry sheet ──────────────────────────────────────────────────
  const dataEntrySheet = sheetNames.find(s => /data.?entr/i.test(s) || /data.?input/i.test(s));

  if (dataEntrySheet) {
    const de = getRows(dataEntrySheet);

    // Helper: read Q1-Q4 from a row (Q1=col2, Q2=col3, Q3=col4, Q4=col5)
    function readQRow(rowIdx: number): [number|null, number|null, number|null, number|null] {
      const row = de[rowIdx];
      if (!row) return [null, null, null, null];
      return [numOrNull(row[2]), numOrNull(row[3]), numOrNull(row[4]), numOrNull(row[5])];
    }

    // Cohort & leadership
    cohort_size      = numOrNull(de[4]?.[2]);
    leadership_count = numOrNull(de[5]?.[2]);

    if (cohort_size !== null)
      insights.push({ field: "Opening Cohort Size", value: String(cohort_size), source: dataEntrySheet });
    if (leadership_count !== null)
      insights.push({ field: "Leadership Count", value: String(leadership_count), source: dataEntrySheet });

    // HR1
    const [vr1,vr2,vr3,vr4] = readQRow(9);
    const [ex1,ex2,ex3,ex4] = readQRow(10);
    quarters[1].voluntary_resignations = vr1; quarters[2].voluntary_resignations = vr2;
    quarters[3].voluntary_resignations = vr3; quarters[4].voluntary_resignations = vr4;
    quarters[1].exclusions = ex1; quarters[2].exclusions = ex2;
    quarters[3].exclusions = ex3; quarters[4].exclusions = ex4;
    if (vr1 !== null || ex1 !== null)
      insights.push({ field: "HR1 (Q1) Voluntary / Exclusions",
        value: `${vr1 ?? "–"} / ${ex1 ?? "–"}`, source: dataEntrySheet });

    // HR2
    const [pb1,pb2,pb3,pb4] = readQRow(14);
    const [la1,la2,la3,la4] = readQRow(15);
    quarters[1].passed_probation = pb1; quarters[2].passed_probation = pb2;
    quarters[3].passed_probation = pb3; quarters[4].passed_probation = pb4;
    quarters[1].left_after_probation = la1; quarters[2].left_after_probation = la2;
    quarters[3].left_after_probation = la3; quarters[4].left_after_probation = la4;
    if (pb2 !== null || la2 !== null)
      insights.push({ field: "HR2 (Q2) Passed / Left",
        value: `${pb2 ?? "–"} / ${la2 ?? "–"}`, source: dataEntrySheet });

    // HR3
    const [tr1,tr2,tr3,tr4] = readQRow(19);
    const [nw1,nw2,nw3,nw4] = readQRow(20);
    quarters[1].total_resignations = tr1; quarters[2].total_resignations = tr2;
    quarters[3].total_resignations = tr3; quarters[4].total_resignations = tr4;
    quarters[1].notified_within_2h = nw1; quarters[2].notified_within_2h = nw2;
    quarters[3].notified_within_2h = nw3; quarters[4].notified_within_2h = nw4;
    if (tr1 !== null || nw1 !== null)
      insights.push({ field: "HR3 (Q1) Total Resign / Notified",
        value: `${tr1 ?? "–"} / ${nw1 ?? "–"}`, source: dataEntrySheet });

    // HR4
    const [lr1,lr2,lr3,lr4] = readQRow(24);
    quarters[1].leaders_retained = lr1; quarters[2].leaders_retained = lr2;
    quarters[3].leaders_retained = lr3; quarters[4].leaders_retained = lr4;
    if (lr1 !== null)
      insights.push({ field: "HR4 (Q1) Leaders Retained", value: String(lr1), source: dataEntrySheet });

    // HR7
    const [dp1,dp2,dp3,dp4] = readQRow(50);
    quarters[1].documented_processes = dp1; quarters[2].documented_processes = dp2;
    quarters[3].documented_processes = dp3; quarters[4].documented_processes = dp4;
    if (dp1 !== null)
      insights.push({ field: "HR7 (Q1) Docs Completed", value: String(dp1), source: dataEntrySheet });

  } else {
    warnings.push("'Data Entry' sheet not found — HR KPI values could not be extracted.");
  }

  // ── 2. KPI5 sheet ────────────────────────────────────────────────────────
  const kpi5Sheet = sheetNames.find(s => /kpi\s*5/i.test(s));

  if (kpi5Sheet) {
    const ts = getRows(kpi5Sheet);

    // Row index 1 = header row; client names start at col 2
    const headerRow = ts[1] ?? [];
    const clients: string[] = [];
    for (let c = 2; c < headerRow.length; c++) {
      const name = String(headerRow[c] ?? "").trim();
      if (name) clients.push(name);
    }

    if (clients.length === 0) {
      warnings.push("KPI5 sheet: could not read client names from header row (index 1, cols 2+).");
    } else {
      insights.push({ field: "KPI5 Clients", value: clients.join(", "), source: kpi5Sheet });

      // Data rows start at index 2, step 4 per month
      let parsedMonths = 0;
      for (let startIdx = 2; startIdx < ts.length; startIdx += 4) {
        const dueRow    = ts[startIdx];
        const onTimeRow = ts[startIdx + 1];
        // ts[startIdx + 2] = Submission Rate — skip
        const noErrRow  = ts[startIdx + 3];
        if (!dueRow) break;

        // Month is in col 0 of the Due row
        const mIdx = monthIndex(dueRow[0]);
        if (mIdx < 1) {
          // No more months with data
          if (parsedMonths > 0) break;
          continue;
        }

        // Check if all due values are null → future month, stop
        const dueVals = clients.map((_, i) => numOrNull(dueRow[2 + i]));
        if (dueVals.every(v => v === null)) break;

        for (let ci = 0; ci < clients.length; ci++) {
          const due    = numOrNull(dueRow[2 + ci])    ?? 0;
          const onTime = numOrNull(onTimeRow?.[2 + ci]) ?? 0;
          const noErr  = numOrNull(noErrRow?.[2 + ci])  ?? 0;
          if (due > 0 || onTime > 0 || noErr > 0) {
            timesheets.push({ client: clients[ci], month: mIdx, due, on_time: onTime, no_errors: noErr });
          }
        }
        parsedMonths++;
      }

      if (timesheets.length > 0) {
        insights.push({ field: "Timesheet Rows", value: String(timesheets.length), source: kpi5Sheet });
      } else {
        warnings.push("KPI5 sheet: no timesheet data rows could be parsed.");
      }
    }
  } else {
    warnings.push("'KPI5' sheet not found — HR5 timesheet data will not be imported.");
  }

  // ── 3. Suggest quarter: first Q col with any non-null value in Data Entry ──
  let suggestedQuarter: 1|2|3|4 = 1;
  for (const q of [1, 2, 3, 4] as const) {
    const qv = quarters[q];
    if (qv.voluntary_resignations !== null || qv.documented_processes !== null ||
        qv.total_resignations !== null || qv.leaders_retained !== null) {
      suggestedQuarter = q;
      break;
    }
  }

  return { cohort_size, leadership_count, quarters, timesheets, warnings, insights, suggestedQuarter };
}

// ─── Score helpers ────────────────────────────────────────────────────────────
function pct(n: number | null): string {
  if (n === null) return "N/A";
  return `${(Math.min(n, 1.0) * 100).toFixed(1)}%`;
}

function computeHR5(ts: TimesheetEntry[], q: number): number | null {
  const relevant = ts.filter(t => Q_MONTHS[q].includes(t.month));
  if (!relevant.length) return null;
  const due = relevant.reduce((s, r) => s + r.due, 0);
  if (!due) return null;
  const onT = relevant.reduce((s, r) => s + r.on_time, 0);
  const noE = relevant.reduce((s, r) => s + r.no_errors, 0);
  return (onT / due) * 0.7 + (noE / due) * 0.3;
}

const HR1_TARGETS: Record<number, number> = { 1: 0.97, 2: 0.95, 3: 0.92, 4: 0.90 };

function computeHR1(cohort: number, qv: QuarterValues, quarter: number): number | null {
  if (!cohort || qv.voluntary_resignations === null) return null;
  const adjusted = cohort - (qv.exclusions ?? 0);
  if (adjusted <= 0) return null;
  const actualRate = (adjusted - qv.voluntary_resignations) / adjusted;
  const target = HR1_TARGETS[quarter] ?? 0.90;
  return Math.min(Math.max(actualRate / target, 0), 1.1);
}

// ─── Sub-components ───────────────────────────────────────────────────────────
function FldNum({ label, val, onChange }: {
  label: string; val: number | null;
  onChange: (v: number | null) => void;
}) {
  return (
    <div>
      <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">{label}</label>
      <input
        type="number" min={0}
        className="rpg-input text-sm w-full"
        value={val ?? ""}
        placeholder="—"
        onChange={e => onChange(e.target.value === "" ? null : Number(e.target.value))}
      />
    </div>
  );
}

// ─── Modal ────────────────────────────────────────────────────────────────────
interface Props { year: number; onClose: () => void; onSaved: (quarter: number) => void; }

export function HRKpiQuarterlyImportModal({ year, onClose, onSaved }: Props) {
  const [dragging,    setDragging]    = useState(false);
  const [analysing,   setAnalysing]   = useState(false);
  const [parsed,      setParsed]      = useState<ParsedData | null>(null);
  const [fileName,    setFileName]    = useState("");
  const [parseError,  setParseError]  = useState<string | null>(null);
  const [parseOk,     setParseOk]     = useState<string | null>(null);
  const [saveError,   setSaveError]   = useState<string | null>(null);
  const [saving,      setSaving]      = useState(false);
  const [saved,       setSaved]       = useState(false);
  const [quarter,   setQuarter]   = useState<1|2|3|4>(1);
  const [cohortEdit, setCohortEdit] = useState<string>("");
  const [qVals, setQVals]         = useState<QuarterValues>({
    voluntary_resignations: null, exclusions: null,
    passed_probation: null, left_after_probation: null,
    total_resignations: null, notified_within_2h: null,
    leaders_retained: null, documented_processes: null,
  });
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    setParseError(null); setParseOk(null); setSaveError(null);
    setParsed(null); setSaved(false); setFileName(file.name);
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
      const q = result.suggestedQuarter;
      setQuarter(q);
      setQVals(result.quarters[q]);
      setCohortEdit(result.cohort_size != null ? String(result.cohort_size) : "");
      setParseOk(`Successfully parsed Q${q} ${year} — review values below`);
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : "Failed to read file");
    } finally { setAnalysing(false); }
  }, [year]);

  function changeQuarter(q: 1|2|3|4) {
    setQuarter(q);
    if (parsed) setQVals(parsed.quarters[q]);
  }

  function setV(k: keyof QuarterValues, v: number | null) {
    setQVals(prev => ({ ...prev, [k]: v }));
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  async function save() {
    if (!parsed) return;
    setSaving(true); setSaveError(null);
    try {
      const body = {
        year,
        quarter,
        cohort_size: cohortEdit !== "" ? Number(cohortEdit) : parsed.cohort_size,
        hr1: { voluntary_resignations: qVals.voluntary_resignations ?? 0, exclusions: qVals.exclusions ?? 0 },
        hr2: (qVals.passed_probation !== null || qVals.left_after_probation !== null)
          ? { passed_probation: qVals.passed_probation ?? 0, left_after_probation: qVals.left_after_probation ?? 0 }
          : undefined,
        hr3: (qVals.total_resignations !== null)
          ? { total_resignations: qVals.total_resignations ?? 0, notified_within_2h: qVals.notified_within_2h ?? 0 }
          : undefined,
        hr4: qVals.leaders_retained !== null ? { leaders_retained: qVals.leaders_retained } : undefined,
        hr7: qVals.documented_processes !== null ? { documented_processes: qVals.documented_processes } : undefined,
        timesheets: parsed.timesheets.filter(t => Q_MONTHS[quarter].includes(t.month)),
      };
      const res = await fetch(`${API}/api/hr-ops/quarterly-import`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) { const d = await res.json(); setSaveError(d.message ?? "Failed to save"); return; }

      await fetch(`${API}/api/hr-ops/fan-out-kpis`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year, quarter }),
      });

      setSaved(true);
      setTimeout(() => onSaved(quarter), 1200);
    } finally { setSaving(false); }
  }

  const qMonths    = Q_MONTHS[quarter];
  const qTs        = parsed?.timesheets.filter(t => qMonths.includes(t.month)) ?? [];
  const hr5Preview = parsed ? computeHR5(parsed.timesheets, quarter) : null;
  const cohortNum  = cohortEdit !== "" ? Number(cohortEdit) : (parsed?.cohort_size ?? 0);
  const hr1Preview = computeHR1(cohortNum, qVals, quarter);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-lg text-foreground">Import KPI Tracker — Quarterly</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{year} · one Excel upload = full quarter imported</p>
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
            ) : fileName && !parseError ? (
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
                  <p className="text-xs text-muted-foreground mt-1">Reads sheets: Data Entry · KPI5</p>
                </div>
              </div>
            )}
            <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }} />
          </div>

          {parseError && (
            <div className="flex items-start gap-2 text-destructive bg-destructive/10 border border-destructive/30 rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <p className="text-sm font-medium">{parseError}</p>
            </div>
          )}

          {parseOk && !parseError && (
            <div className="flex items-center gap-2 text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3">
              <CheckCircle className="w-4 h-4 flex-shrink-0" />
              <p className="text-sm font-black">{parseOk}</p>
            </div>
          )}

          {parsed && (
            <>
              {/* Quarter selector */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  Quarter to Import
                  {parsed.suggestedQuarter && (
                    <span className="ml-2 normal-case font-normal text-primary/70">(auto-detected: Q{parsed.suggestedQuarter})</span>
                  )}
                </label>
                <div className="flex gap-2">
                  {([1, 2, 3, 4] as const).map(q => (
                    <button key={q} onClick={() => changeQuarter(q)}
                      className={cn("flex-1 py-2 rounded-lg text-sm font-bold border transition-all",
                        quarter === q ? "bg-primary/20 text-primary border-primary/40"
                          : "bg-card text-muted-foreground border-border hover:border-primary/30"
                      )}>Q{q}</button>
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

              {/* Review & edit */}
              <div className="border border-border rounded-xl overflow-hidden">
                <div className="bg-white/[0.04] border-b border-border px-4 py-2.5">
                  <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                    Extracted Values — Q{quarter} {year} · Review &amp; Edit Before Saving
                  </p>
                </div>
                <div className="p-4 space-y-5">

                  {/* Setup */}
                  <section>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">Setup</p>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">Opening Cohort Size</label>
                        <input type="number" min={0} className="rpg-input text-sm w-full"
                          value={cohortEdit} placeholder="178"
                          onChange={e => setCohortEdit(e.target.value)} />
                      </div>
                    </div>
                  </section>

                  {/* HR1 */}
                  <section>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">HR1 — Existing Employee Retention</p>
                    <div className="grid grid-cols-2 gap-3">
                      <FldNum label="Voluntary Resignations" val={qVals.voluntary_resignations}
                        onChange={v => setV("voluntary_resignations", v)} />
                      <FldNum label="Approved Exclusions" val={qVals.exclusions}
                        onChange={v => setV("exclusions", v)} />
                    </div>
                    {hr1Preview !== null && (
                      <p className="text-xs text-muted-foreground mt-2">
                        → Score: <span className={cn("font-bold font-mono",
                          hr1Preview >= 1.0 ? "text-emerald-400" : "text-red-400"
                        )}>{pct(hr1Preview)}</span>
                        <span className="text-muted-foreground/50 ml-1.5">vs Q{quarter} target ≥{(HR1_TARGETS[quarter]*100).toFixed(0)}% retention</span>
                      </p>
                    )}
                  </section>

                  {/* HR2 */}
                  <section>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">HR2 — New Employee Retention</p>
                    {quarter === 1
                      ? <p className="text-xs text-muted-foreground italic">N/A in Q1</p>
                      : <div className="grid grid-cols-2 gap-3">
                          <FldNum label="Passed Probation" val={qVals.passed_probation}
                            onChange={v => setV("passed_probation", v)} />
                          <FldNum label="Left After Probation" val={qVals.left_after_probation}
                            onChange={v => setV("left_after_probation", v)} />
                        </div>
                    }
                  </section>

                  {/* HR3 */}
                  <section>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">HR3 — Resignation Notification SLA</p>
                    <div className="grid grid-cols-2 gap-3">
                      <FldNum label="Total Resignations" val={qVals.total_resignations}
                        onChange={v => setV("total_resignations", v)} />
                      <FldNum label="Notified Within 2 Hours" val={qVals.notified_within_2h}
                        onChange={v => setV("notified_within_2h", v)} />
                    </div>
                  </section>

                  {/* HR4 */}
                  <section>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">HR4 — Leadership Retention</p>
                    <div className="max-w-[200px]">
                      <FldNum label="Leaders Retained" val={qVals.leaders_retained}
                        onChange={v => setV("leaders_retained", v)} />
                    </div>
                  </section>

                  {/* HR5 — timesheets */}
                  <section>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">
                      HR5 — Timesheets ({qTs.length} rows for Q{quarter})
                    </p>
                    {qTs.length > 0 ? (
                      <>
                        <div className="border border-border rounded-xl overflow-hidden">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-white/[0.04] border-b border-border">
                                {["Month", "Client", "Due", "On Time", "No Errors"].map(h => (
                                  <th key={h} className={cn(
                                    "px-3 py-2 font-black text-muted-foreground uppercase tracking-wider text-[10px]",
                                    h === "Month" || h === "Client" ? "text-left" : "text-right"
                                  )}>{h}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {qTs.map((t, i) => (
                                <tr key={i} className={cn("border-b border-border/30 last:border-0",
                                  i % 2 === 0 ? "" : "bg-white/[0.01]")}>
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
                            → Score: <span className={cn("font-bold font-mono",
                              hr5Preview >= 0.9 ? "text-emerald-400" : hr5Preview >= 0.7 ? "text-amber-400" : "text-red-400"
                            )}>{pct(hr5Preview)}</span>
                            <span className="text-muted-foreground/50 ml-1.5">formula: on-time×70% + accurate×30%</span>
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground italic">No timesheet rows found for Q{quarter} months.</p>
                    )}
                  </section>

                  {/* HR7 */}
                  <section>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">
                      HR7 — Process Documentation (target Q{quarter}: {quarter === 1 ? 5 : 9})
                    </p>
                    <div className="max-w-[200px]">
                      <FldNum label={`Docs Completed (/ ${quarter === 1 ? 5 : 9})`} val={qVals.documented_processes}
                        onChange={v => setV("documented_processes", v)} />
                    </div>
                    {qVals.documented_processes !== null && (
                      <p className="text-xs text-muted-foreground mt-1.5">
                        → Score: <span className={cn("font-bold font-mono",
                          qVals.documented_processes / (quarter === 1 ? 5 : 9) >= 1 ? "text-emerald-400" : "text-red-400"
                        )}>{pct(Math.min(qVals.documented_processes / (quarter === 1 ? 5 : 9), 1))}</span>
                      </p>
                    )}
                  </section>

                  {/* Extraction log */}
                  {parsed.insights.length > 0 && (
                    <details className="group">
                      <summary className="text-[10px] font-black uppercase tracking-wider text-muted-foreground cursor-pointer select-none list-none flex items-center gap-1">
                        <ChevronDown className="w-3 h-3 group-open:rotate-180 transition-transform" /> Show Extraction Log
                      </summary>
                      <div className="mt-2 border border-border/50 rounded-xl overflow-hidden">
                        <table className="w-full text-xs">
                          <tbody>
                            {parsed.insights.map((r, i) => (
                              <tr key={i} className={cn("border-b border-border/30 last:border-0", i%2===0?"":"bg-white/[0.01]")}>
                                <td className="px-3 py-1.5 font-medium text-foreground">{r.field}</td>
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
                  HR6 (Engagement Survey) is not in the tracker — enter it manually in KPI Data Entry.
                </p>
                <p className="text-xs text-muted-foreground flex items-start gap-1.5">
                  <Info className="w-3 h-3 flex-shrink-0 mt-0.5" />
                  Existing monthly records for this quarter will not be overwritten.
                </p>
              </div>

            </>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-border flex-shrink-0">
          {saveError && (
            <div className="flex items-start gap-2 text-destructive bg-destructive/10 px-6 py-3 border-b border-destructive/20">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <p className="text-sm font-medium">{saveError}</p>
            </div>
          )}
          {saved && (
            <div className="flex items-center gap-2 text-emerald-400 bg-emerald-500/10 px-6 py-3 border-b border-emerald-500/20">
              <CheckCircle className="w-4 h-4 flex-shrink-0" />
              <p className="text-sm font-black">Q{quarter} {year} saved — scorecard updated.</p>
            </div>
          )}
          <div className="flex items-center justify-end gap-3 px-6 py-4">
            <button onClick={onClose} className="roblox-btn text-sm">{saved ? "Close" : "Cancel"}</button>
            {!saved && parsed && (
              <button onClick={save} disabled={saving || analysing}
                className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {saving ? "Saving…" : `Save Q${quarter} ${year}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
