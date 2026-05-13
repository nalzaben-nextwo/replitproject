import React, { useCallback, useRef, useState } from "react";
import { Upload, X, CheckCircle, AlertCircle, FileSpreadsheet, Loader2, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import readXlsxFile, { readSheetNames } from "read-excel-file";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

type SheetData = Record<string, unknown[][]>;

const MONTH_FULL = ["", "January", "February", "March", "April", "May", "June",
                    "July", "August", "September", "October", "November", "December"];

const Q_MONTHS: Record<number, number[]> = { 1:[1,2,3], 2:[4,5,6], 3:[7,8,9], 4:[10,11,12] };

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Error) return null;
  const s = String(v).trim();
  if (s === "" || s.startsWith("#") || s.toLowerCase() === "nan") return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

interface MonthlyData {
  month: number;
  current_mrr: number | null;
  upsell_revenue: number | null;
  invoices_due: number | null;
  collected_on_time: number | null;
  clients_surveyed: number | null;
  clients_meeting_target: number | null;
  visits_planned: number | null;
  visits_completed: number | null;
  qbrs_due: number | null;
  qbrs_completed: number | null;
  visits_to_nextwo: number | null;
  issues_received: number | null;
  issues_resolved: number | null;
  payment_terms_improved: number | null;
  audit_findings_total: number | null;
  audit_findings_closed: number | null;
}

interface SetupData {
  baseline_mrr: number | null;
  total_clients: number | null;
  clients_over_30_days: number | null;
}

interface Insight { field: string; value: string; source: string; }

interface ParseResult {
  setup: SetupData;
  months: MonthlyData[];
  insights: Insight[];
  warnings: string[];
  detectedQuarter: number | null;
}

function blankMonth(m: number): MonthlyData {
  return {
    month: m,
    current_mrr: null, upsell_revenue: null,
    invoices_due: null, collected_on_time: null,
    clients_surveyed: null, clients_meeting_target: null,
    visits_planned: null, visits_completed: null,
    qbrs_due: null, qbrs_completed: null,
    visits_to_nextwo: null,
    issues_received: null, issues_resolved: null,
    payment_terms_improved: null,
    audit_findings_total: null, audit_findings_closed: null,
  };
}

// ─── Positional parser ────────────────────────────────────────────────────────
//
// "Data Entry" sheet layout (0-indexed rows, 0-indexed cols):
//
//  SETUP (single values in col 2):
//   R4  col2 = Baseline MRR        (Engine ref: C5)
//   R5  col2 = Total Clients       (Engine ref: C6)
//   R6  col2 = Clients >30 Day     (Engine ref: C7)
//
//  MONTHLY (cols 2–13 = Jan–Dec, i.e. month m → col m+1):
//   R10  cols2-13 = AM1 Current MRR         (Engine ref: C11:N11)
//   R14  cols2-13 = AM2 Upsell Revenue      (Engine ref: C15:N15)
//   R18  cols2-13 = AM3 Invoices Due        (Engine ref: C19:N19)
//   R19  cols2-13 = AM3 Collected On Time   (Engine ref: C20:N20)
//   R23  cols2-13 = AM4 Clients Surveyed    (Engine ref: C24:N24)
//   R24  cols2-13 = AM4 Clients Mtg Target  (Engine ref: C25:N25)
//   R28  cols2-13 = AM5 Visits Planned      (Engine ref: C29:N29)
//   R29  cols2-13 = AM5 Visits Completed    (Engine ref: C30:N30)
//   R30  cols2-13 = AM5 QBRs Due            (Engine ref: C31:N31)
//   R31  cols2-13 = AM5 QBRs Completed      (Engine ref: C32:N32)
//   R35  cols2-13 = AM6 Visits to Nextwo    (Engine ref: C36:N36)
//   R39  cols2-13 = AM7 Issues Received     (Engine ref: C40:N40)
//   R40  cols2-13 = AM7 Issues Resolved     (Engine ref: C41:N41)
//   R44  cols2-13 = AM8 Payment Terms Imp.  (Engine ref: C45:N45)
//   R52  cols2-13 = AM9 Findings Total      (Engine ref: C53:N53)
//   R53  cols2-13 = AM9 Findings Closed     (Engine ref: C54:N54)

function parseAmWorkbook(sheetNames: string[], sheetData: SheetData): ParseResult {
  const insights: Insight[] = [];
  const warnings: string[] = [];
  const setup: SetupData = { baseline_mrr: null, total_clients: null, clients_over_30_days: null };

  // Build all 12 month slots up front
  const months: MonthlyData[] = Array.from({ length: 12 }, (_, i) => blankMonth(i + 1));

  // Helper: get col value for month m (m=1..12 → col index m+1)
  function monthVal(row: unknown[] | undefined, m: number): number | null {
    if (!row) return null;
    return numOrNull(row[m + 1]);
  }

  // Find the Data Entry sheet
  const dataSheet = sheetNames.find(s => /data.?entr/i.test(s));
  if (!dataSheet) {
    warnings.push("Could not find the 'Data Entry' sheet. Upload the standard Nextwo AM KPI Tracker Excel file.");
    return { setup, months: months.filter(() => false), insights, warnings, detectedQuarter: null };
  }

  const de = sheetData[dataSheet] ?? [];

  // ── Setup ──
  setup.baseline_mrr      = numOrNull(de[4]?.[2]);
  setup.total_clients     = numOrNull(de[5]?.[2]);
  setup.clients_over_30_days = numOrNull(de[6]?.[2]);

  if (setup.baseline_mrr !== null)
    insights.push({ field: "Baseline MRR", value: `${setup.baseline_mrr.toLocaleString()} JOD`, source: dataSheet });
  if (setup.total_clients !== null)
    insights.push({ field: "Total Clients", value: String(setup.total_clients), source: dataSheet });
  if (setup.clients_over_30_days !== null)
    insights.push({ field: "Clients >30 Day Terms", value: String(setup.clients_over_30_days), source: dataSheet });

  // ── Monthly data ──
  for (let m = 1; m <= 12; m++) {
    months[m - 1].current_mrr            = monthVal(de[10], m);
    months[m - 1].upsell_revenue         = monthVal(de[14], m);
    months[m - 1].invoices_due           = monthVal(de[18], m);
    months[m - 1].collected_on_time      = monthVal(de[19], m);
    months[m - 1].clients_surveyed       = monthVal(de[23], m);
    months[m - 1].clients_meeting_target = monthVal(de[24], m);
    months[m - 1].visits_planned         = monthVal(de[28], m);
    months[m - 1].visits_completed       = monthVal(de[29], m);
    months[m - 1].qbrs_due              = monthVal(de[30], m);
    months[m - 1].qbrs_completed        = monthVal(de[31], m);
    months[m - 1].visits_to_nextwo      = monthVal(de[35], m);
    months[m - 1].issues_received       = monthVal(de[39], m);
    months[m - 1].issues_resolved       = monthVal(de[40], m);
    months[m - 1].payment_terms_improved = monthVal(de[44], m);
    months[m - 1].audit_findings_total  = monthVal(de[52], m);
    months[m - 1].audit_findings_closed = monthVal(de[53], m);
  }

  // Collect insights for months that have any data
  const populatedMonths = months.filter(md =>
    Object.entries(md).some(([k, v]) => k !== "month" && v !== null)
  );

  if (populatedMonths.length > 0) {
    insights.push({
      field: "Months with Data",
      value: populatedMonths.map(md => MONTH_FULL[md.month]).join(", "),
      source: dataSheet,
    });
    // Show first populated month's MRR as a sanity check
    const first = populatedMonths[0];
    if (first.current_mrr !== null)
      insights.push({ field: `${MONTH_FULL[first.month]} MRR`, value: `${first.current_mrr.toLocaleString()} JOD`, source: dataSheet });
  } else {
    warnings.push(
      "No monthly values found. The template cells may be empty — fill in the yellow cells in the Data Entry sheet and re-upload, or enter values manually below."
    );
  }

  // Detect which quarter has the most recent data
  let detectedQuarter: number | null = null;
  for (const q of [4, 3, 2, 1] as const) {
    const qMs = Q_MONTHS[q];
    const hasAny = qMs.some(m => {
      const md = months[m - 1];
      return Object.entries(md).some(([k, v]) => k !== "month" && v !== null);
    });
    if (hasAny) { detectedQuarter = q; break; }
  }

  return { setup, months, insights, warnings, detectedQuarter };
}

// ─── Manual Entry Form ────────────────────────────────────────────────────────
interface ManualMonthlyFields {
  current_mrr: string;
  upsell_revenue: string;
  invoices_due: string;
  collected_on_time: string;
  clients_surveyed: string;
  clients_meeting_target: string;
  visits_planned: string;
  visits_completed: string;
  qbrs_due: string;
  qbrs_completed: string;
  visits_to_nextwo: string;
  issues_received: string;
  issues_resolved: string;
  payment_terms_improved: string;
  audit_findings_total: string;
  audit_findings_closed: string;
}

function emptyFields(): ManualMonthlyFields {
  return {
    current_mrr: "", upsell_revenue: "",
    invoices_due: "", collected_on_time: "",
    clients_surveyed: "", clients_meeting_target: "",
    visits_planned: "", visits_completed: "",
    qbrs_due: "", qbrs_completed: "",
    visits_to_nextwo: "",
    issues_received: "", issues_resolved: "",
    payment_terms_improved: "",
    audit_findings_total: "", audit_findings_closed: "",
  };
}

function numField(val: string): number | null {
  const n = parseFloat(val);
  return isNaN(n) ? null : n;
}

function mdToFields(md: MonthlyData): ManualMonthlyFields {
  const f = (v: number | null) => v !== null ? String(v) : "";
  return {
    current_mrr:            f(md.current_mrr),
    upsell_revenue:         f(md.upsell_revenue),
    invoices_due:           f(md.invoices_due),
    collected_on_time:      f(md.collected_on_time),
    clients_surveyed:       f(md.clients_surveyed),
    clients_meeting_target: f(md.clients_meeting_target),
    visits_planned:         f(md.visits_planned),
    visits_completed:       f(md.visits_completed),
    qbrs_due:               f(md.qbrs_due),
    qbrs_completed:         f(md.qbrs_completed),
    visits_to_nextwo:       f(md.visits_to_nextwo),
    issues_received:        f(md.issues_received),
    issues_resolved:        f(md.issues_resolved),
    payment_terms_improved: f(md.payment_terms_improved),
    audit_findings_total:   f(md.audit_findings_total),
    audit_findings_closed:  f(md.audit_findings_closed),
  };
}

function NInput({ label, value, onChange, hint }: {
  label: string; value: string; onChange: (v: string) => void; hint?: string;
}) {
  return (
    <div>
      <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">{label}</label>
      <input
        type="number" min={0} step="any"
        className="rpg-input text-sm w-full"
        value={value}
        placeholder={hint ?? "0"}
        onChange={e => onChange(e.target.value)}
      />
    </div>
  );
}

// ─── Main Modal ───────────────────────────────────────────────────────────────
interface Props {
  year: number;
  quarter: number;
  onClose: () => void;
  onSaved: () => void;
}

const AM_COLOR = "#34d399";

export function AMKpiImportModal({ year, quarter: initialQuarter, onClose, onSaved }: Props) {
  const [dragging,  setDragging]  = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [parsed,    setParsed]    = useState<ParseResult | null>(null);
  const [fileName,  setFileName]  = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseOk,   setParseOk]   = useState<string | null>(null);
  const [saving,    setSaving]    = useState(false);
  const [saved,     setSaved]     = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [quarter,   setQuarter]   = useState<number>(initialQuarter);

  // Setup fields
  const [setupFields, setSetupFields] = useState({
    baseline_mrr: "", total_clients: "", clients_over_30_days: "",
  });

  // Monthly manual fields: month 1..12
  const [manualData, setManualData] = useState<Record<number, ManualMonthlyFields>>(() => {
    const init: Record<number, ManualMonthlyFields> = {};
    for (let m = 1; m <= 12; m++) init[m] = emptyFields();
    return init;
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
        const rows = await readXlsxFile(file, { sheet: name });
        sheetData[name] = rows.map(row => row.map(cell => (cell === null ? "" : cell)));
      }
      const result = parseAmWorkbook(sheetNames, sheetData);
      setParsed(result);

      // Pre-fill setup
      setSetupFields({
        baseline_mrr:         result.setup.baseline_mrr         !== null ? String(result.setup.baseline_mrr)         : "",
        total_clients:        result.setup.total_clients        !== null ? String(result.setup.total_clients)        : "",
        clients_over_30_days: result.setup.clients_over_30_days !== null ? String(result.setup.clients_over_30_days) : "",
      });

      // Pre-fill monthly data
      const next = { ...manualData };
      for (const md of result.months) {
        next[md.month] = mdToFields(md);
      }
      setManualData(next);

      if (result.detectedQuarter) setQuarter(result.detectedQuarter);

      const populated = result.months.filter(md =>
        Object.entries(md).some(([k, v]) => k !== "month" && v !== null)
      );
      if (populated.length > 0) {
        setParseOk(`Extracted ${populated.length} months of data — review and adjust below`);
      }
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : "Failed to read file");
    } finally {
      setAnalysing(false);
    }
  }, [manualData]);

  function onDrop(e: React.DragEvent) {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  function setMonthField(month: number, field: keyof ManualMonthlyFields, val: string) {
    setManualData(prev => ({ ...prev, [month]: { ...prev[month], [field]: val } }));
  }

  async function save() {
    setSaving(true); setSaveError(null);
    try {
      // 1. Save yearly setup
      const setupBody = {
        year,
        baseline_mrr:         numField(setupFields.baseline_mrr)         ?? 0,
        total_clients:        numField(setupFields.total_clients)         ?? 0,
        clients_over_30_days: numField(setupFields.clients_over_30_days)  ?? 0,
      };
      const setupRes = await fetch(`${API}/api/am-ops/setup`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(setupBody),
      });
      if (!setupRes.ok) {
        const d = await setupRes.json().catch(() => ({}));
        setSaveError((d as { message?: string }).message ?? "Failed to save setup");
        return;
      }

      // 2. Save each month in this quarter
      const qMonths = Q_MONTHS[quarter] ?? [];
      for (const m of qMonths) {
        const f = manualData[m];
        const data: Record<string, number | null> = {
          current_mrr:            numField(f.current_mrr),
          upsell_revenue:         numField(f.upsell_revenue),
          invoices_due:           numField(f.invoices_due),
          collected_on_time:      numField(f.collected_on_time),
          clients_surveyed:       numField(f.clients_surveyed),
          clients_meeting_target: numField(f.clients_meeting_target),
          visits_planned:         numField(f.visits_planned),
          visits_completed:       numField(f.visits_completed),
          qbrs_due:               numField(f.qbrs_due),
          qbrs_completed:         numField(f.qbrs_completed),
          visits_to_nextwo:       numField(f.visits_to_nextwo),
          issues_received:        numField(f.issues_received),
          issues_resolved:        numField(f.issues_resolved),
          payment_terms_improved: numField(f.payment_terms_improved),
          audit_findings_total:   numField(f.audit_findings_total),
          audit_findings_closed:  numField(f.audit_findings_closed),
        };
        const hasAny = Object.values(data).some(v => v !== null);
        if (!hasAny) continue;
        const res = await fetch(`${API}/api/am-ops/monthly`, {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ year, month: m, data }),
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          setSaveError((d as { message?: string }).message ?? `Failed to save ${MONTH_FULL[m]}`);
          return;
        }
      }

      await fetch(`${API}/api/am-ops/fan-out-kpis`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year, quarter }),
      });

      setSaved(true);
      setTimeout(() => onSaved(), 1200);
    } finally {
      setSaving(false);
    }
  }

  const qMonths = Q_MONTHS[quarter] ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-lg text-foreground">Edit AM KPI Data</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{year} · Upload tracker or enter values manually</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-white/[0.06]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

          {/* Quarter selector */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Quarter</label>
            <div className="flex gap-2">
              {([1, 2, 3, 4] as const).map(q => (
                <button key={q} onClick={() => setQuarter(q)}
                  className={cn("flex-1 py-2 rounded-lg text-sm font-bold border transition-all",
                    quarter === q ? "text-white border-transparent" : "bg-card text-muted-foreground border-border hover:border-primary/30"
                  )}
                  style={quarter === q ? { background: AM_COLOR, borderColor: AM_COLOR } : {}}>
                  Q{q}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-muted-foreground/60">
              Months: {qMonths.map(m => MONTH_FULL[m]).join(", ")}
            </p>
          </div>

          {/* Upload zone */}
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2 block">
              Upload AM KPI Tracker <span className="normal-case font-normal text-muted-foreground/60">(optional — auto-fills fields below)</span>
            </label>
            <div
              className={cn(
                "border-2 border-dashed rounded-xl px-6 py-6 text-center cursor-pointer transition-all",
                dragging ? "border-primary bg-primary/10" : "border-border hover:border-primary/50 hover:bg-white/[0.03]"
              )}
              onDragOver={e => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              onClick={() => fileRef.current?.click()}
            >
              {analysing ? (
                <div className="flex flex-col items-center gap-3">
                  <Loader2 className="w-8 h-8 text-primary animate-spin" />
                  <p className="text-sm font-bold text-foreground">Reading {fileName}…</p>
                </div>
              ) : fileName && !parseError ? (
                <div className="flex flex-col items-center gap-2">
                  <FileSpreadsheet className="w-7 h-7 text-emerald-400" />
                  <p className="text-sm font-bold text-foreground">{fileName}</p>
                  <p className="text-xs text-muted-foreground">Click to replace</p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <FileSpreadsheet className="w-8 h-8 text-muted-foreground/40" />
                  <p className="text-sm font-bold text-foreground">Drop Nextwo AM KPI Tracker (.xlsx) here or click to browse</p>
                  <p className="text-xs text-muted-foreground">Reads the "Data Entry" sheet — auto-fills all fields</p>
                </div>
              )}
              <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }} />
            </div>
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

          {/* Warnings */}
          {parsed && parsed.warnings.length > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 space-y-1.5">
              {parsed.warnings.map((w, i) => (
                <p key={i} className="text-xs text-amber-300/90 flex items-start gap-1.5">
                  <AlertCircle className="w-3 h-3 flex-shrink-0 mt-0.5" /> {w}
                </p>
              ))}
            </div>
          )}

          {/* Insights */}
          {parsed && parsed.insights.length > 0 && (
            <div className="border border-border rounded-xl overflow-hidden">
              <div className="bg-white/[0.04] border-b border-border px-3 py-2">
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Extracted from File</p>
              </div>
              <table className="w-full text-xs">
                <tbody>
                  {parsed.insights.map((r, i) => (
                    <tr key={i} className={cn("border-b border-border/30 last:border-0", i % 2 === 0 ? "" : "bg-white/[0.01]")}>
                      <td className="px-3 py-1.5 font-medium text-foreground w-1/2">{r.field}</td>
                      <td className="px-3 py-1.5 text-right font-bold font-mono text-foreground">{r.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Yearly setup */}
          <div className="roblox-card p-4 space-y-3">
            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Yearly Setup</p>
            <div className="grid grid-cols-3 gap-3">
              <NInput label="Baseline MRR (JOD)" value={setupFields.baseline_mrr}
                onChange={v => setSetupFields(f => ({ ...f, baseline_mrr: v }))} hint="e.g. 500000" />
              <NInput label="Total Clients" value={setupFields.total_clients}
                onChange={v => setSetupFields(f => ({ ...f, total_clients: v }))} hint="e.g. 12" />
              <NInput label="Clients >30 Day Terms" value={setupFields.clients_over_30_days}
                onChange={v => setSetupFields(f => ({ ...f, clients_over_30_days: v }))} hint="e.g. 4" />
            </div>
          </div>

          {/* Monthly fields for each month in the selected quarter */}
          {qMonths.map(m => (
            <div key={m} className="roblox-card p-4 space-y-3">
              <p className="text-[10px] font-black uppercase tracking-wider" style={{ color: AM_COLOR }}>
                {MONTH_FULL[m]}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <NInput label="Current MRR (JOD)"         value={manualData[m].current_mrr}            onChange={v => setMonthField(m, "current_mrr", v)} />
                <NInput label="Upsell Revenue (JOD)"      value={manualData[m].upsell_revenue}         onChange={v => setMonthField(m, "upsell_revenue", v)} />
                <NInput label="Invoices Due"               value={manualData[m].invoices_due}           onChange={v => setMonthField(m, "invoices_due", v)} />
                <NInput label="Collected On Time"          value={manualData[m].collected_on_time}      onChange={v => setMonthField(m, "collected_on_time", v)} />
                <NInput label="Clients Surveyed"           value={manualData[m].clients_surveyed}       onChange={v => setMonthField(m, "clients_surveyed", v)} />
                <NInput label="Clients Meeting Target"     value={manualData[m].clients_meeting_target} onChange={v => setMonthField(m, "clients_meeting_target", v)} />
                <NInput label="Visits Planned"             value={manualData[m].visits_planned}         onChange={v => setMonthField(m, "visits_planned", v)} />
                <NInput label="Visits Completed"           value={manualData[m].visits_completed}       onChange={v => setMonthField(m, "visits_completed", v)} />
                <NInput label="QBRs Due"                   value={manualData[m].qbrs_due}               onChange={v => setMonthField(m, "qbrs_due", v)} />
                <NInput label="QBRs Completed"             value={manualData[m].qbrs_completed}         onChange={v => setMonthField(m, "qbrs_completed", v)} />
                <NInput label="Client Visits to Nextwo"    value={manualData[m].visits_to_nextwo}       onChange={v => setMonthField(m, "visits_to_nextwo", v)} />
                <NInput label="Issues Received"            value={manualData[m].issues_received}        onChange={v => setMonthField(m, "issues_received", v)} />
                <NInput label="Issues Resolved (5 days)"   value={manualData[m].issues_resolved}        onChange={v => setMonthField(m, "issues_resolved", v)} />
                <NInput label="Payment Terms Improved"     value={manualData[m].payment_terms_improved} onChange={v => setMonthField(m, "payment_terms_improved", v)} />
                <NInput label="Audit Findings Total"       value={manualData[m].audit_findings_total}   onChange={v => setMonthField(m, "audit_findings_total", v)} />
                <NInput label="Audit Findings Closed"      value={manualData[m].audit_findings_closed}  onChange={v => setMonthField(m, "audit_findings_closed", v)} />
              </div>
            </div>
          ))}

          {/* Notes */}
          <div className="bg-white/[0.03] border border-border/50 rounded-xl px-4 py-3 space-y-1">
            <p className="text-xs text-muted-foreground flex items-start gap-1.5">
              <Info className="w-3 h-3 flex-shrink-0 mt-0.5" />
              AM9 Audit Rating (Effective / Satisfactory / Needs Improvement) is a quarterly field — set it on the dashboard separately.
            </p>
            <p className="text-xs text-muted-foreground flex items-start gap-1.5">
              <Info className="w-3 h-3 flex-shrink-0 mt-0.5" />
              AM6 (Visits to Nextwo) and AM8 (Payment Terms) are cumulative — enter the running total for each month.
            </p>
          </div>

          {saveError && (
            <div className="flex items-start gap-2 text-destructive bg-destructive/10 border border-destructive/30 rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <p className="text-sm font-medium">{saveError}</p>
            </div>
          )}

          {saved && (
            <div className="flex items-center gap-2 text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3">
              <CheckCircle className="w-4 h-4" />
              <p className="text-sm font-black">Q{quarter} {year} data saved — dashboard will refresh automatically.</p>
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
              disabled={saving || analysing}
              className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: AM_COLOR, borderColor: AM_COLOR }}
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {saving ? "Saving…" : `Save Q${quarter} Data`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
