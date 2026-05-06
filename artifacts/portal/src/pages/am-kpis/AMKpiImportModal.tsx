import React, { useCallback, useRef, useState } from "react";
import { Upload, X, CheckCircle, AlertCircle, FileSpreadsheet, Loader2, Info, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import readXlsxFile, { readSheetNames } from "read-excel-file";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

type SheetData = Record<string, unknown[][]>;

const MONTH_FULL = ["", "January", "February", "March", "April", "May", "June",
                    "July", "August", "September", "October", "November", "December"];

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Error) return null;
  const s = String(v).trim();
  if (s === "" || s.startsWith("#") || s.toLowerCase() === "nan") return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

function monthIndex(name: unknown): number {
  const n = String(name ?? "").trim().toLowerCase();
  if (!n) return 0;
  const names = ["", "january", "february", "march", "april", "may", "june",
                 "july", "august", "september", "october", "november", "december"];
  const exact = names.indexOf(n);
  if (exact > 0) return exact;
  return names.findIndex((m, i) => i > 0 && m.startsWith(n.substring(0, 3)));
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

interface Insight {
  field: string;
  value: string;
  source: string;
}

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

function findCol(header: unknown[], ...keywords: string[]): number {
  return header.findIndex(c =>
    keywords.some(kw => String(c ?? "").toLowerCase().includes(kw.toLowerCase()))
  );
}

function parseAmWorkbook(sheetNames: string[], sheetData: SheetData): ParseResult {
  const insights: Insight[] = [];
  const warnings: string[] = [];
  const monthMap: Map<number, MonthlyData> = new Map();
  const setup: SetupData = { baseline_mrr: null, total_clients: null, clients_over_30_days: null };

  function getRows(name: string): unknown[][] {
    return sheetData[name] ?? [];
  }

  function ensureMonth(m: number): MonthlyData {
    if (!monthMap.has(m)) monthMap.set(m, blankMonth(m));
    return monthMap.get(m)!;
  }

  // ── Setup / Dashboard sheet ──────────────────────────────────────────────
  const setupSheet = sheetNames.find(s => /setup|dashboard|config|summary/i.test(s));
  if (setupSheet) {
    const rows = getRows(setupSheet);
    for (const row of rows) {
      const label = String(row[0] ?? "").toLowerCase();
      const val   = numOrNull(row[1]) ?? numOrNull(row[2]);
      if (/baseline.*mrr|opening.*mrr|starting.*mrr/i.test(label) && val !== null) {
        setup.baseline_mrr = val;
        insights.push({ field: "Baseline MRR", value: `${val.toLocaleString()} JOD`, source: setupSheet });
      }
      if (/total.*client|client.*count|no.*client/i.test(label) && val !== null) {
        setup.total_clients = val;
        insights.push({ field: "Total Clients", value: String(val), source: setupSheet });
      }
      if (/over.*30|30.*day|payment.*term/i.test(label) && val !== null) {
        setup.clients_over_30_days = val;
        insights.push({ field: "Clients >30 Day Terms", value: String(val), source: setupSheet });
      }
    }
  }

  // ── Data Entry / Monthly Input sheet ────────────────────────────────────
  const dataSheet = sheetNames.find(s => /data.?entr|monthly.?input|input|data/i.test(s));
  if (dataSheet) {
    const rows = getRows(dataSheet);

    // Try to find a header row that contains month names or "month" column
    const hIdx = rows.findIndex(r =>
      r.some(c => /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|month)/i.test(String(c ?? "")))
    );

    if (hIdx >= 0) {
      const header = rows[hIdx];
      const monthCols: { month: number; col: number }[] = [];
      for (let ci = 0; ci < header.length; ci++) {
        const m = monthIndex(header[ci]);
        if (m > 0) monthCols.push({ month: m, col: ci });
      }

      if (monthCols.length > 0) {
        for (const row of rows.slice(hIdx + 1)) {
          const label = String(row[0] ?? "").toLowerCase().trim();
          if (!label) continue;

          for (const { month, col } of monthCols) {
            const val = numOrNull(row[col]);
            if (val === null) continue;
            const md = ensureMonth(month);

            if (/current.*mrr|mrr/i.test(label))                      md.current_mrr           = val;
            else if (/upsell.*rev|upselling/i.test(label))             md.upsell_revenue        = val;
            else if (/invoice.*due|inv.*due/i.test(label))             md.invoices_due          = val;
            else if (/collect.*time|on.*time.*collect/i.test(label))   md.collected_on_time     = val;
            else if (/client.*surv|surv.*client/i.test(label))         md.clients_surveyed      = val;
            else if (/meet.*target|client.*meet/i.test(label))         md.clients_meeting_target = val;
            else if (/visit.*plan/i.test(label))                       md.visits_planned        = val;
            else if (/visit.*complet|complet.*visit/i.test(label))     md.visits_completed      = val;
            else if (/qbr.*due/i.test(label))                          md.qbrs_due              = val;
            else if (/qbr.*complet|complet.*qbr/i.test(label))        md.qbrs_completed        = val;
            else if (/visit.*nextwo|client.*visit.*next/i.test(label)) md.visits_to_nextwo      = val;
            else if (/issue.*receiv|receiv.*issue/i.test(label))       md.issues_received       = val;
            else if (/issue.*resolv|resolv.*issue/i.test(label))       md.issues_resolved       = val;
            else if (/payment.*improv|improv.*term/i.test(label))      md.payment_terms_improved = val;
            else if (/audit.*total|total.*finding/i.test(label))       md.audit_findings_total  = val;
            else if (/audit.*close|finding.*close/i.test(label))       md.audit_findings_closed = val;
          }
        }

        const populated = [...monthMap.keys()].filter(m => {
          const md = monthMap.get(m)!;
          return Object.entries(md).some(([k, v]) => k !== "month" && v !== null);
        });

        if (populated.length > 0) {
          insights.push({ field: "Months Detected", value: populated.map(m => MONTH_FULL[m]).join(", "), source: dataSheet });
        } else {
          warnings.push(`Found "${dataSheet}" sheet but could not match data rows. Check that row labels in column A match KPI field names (e.g. "Current MRR", "Upsell Revenue", etc.).`);
        }
      }
    }
  }

  // ── Try reading rows where col A = month name (transposed layout) ───────
  const monthlySheet = sheetNames.find(s => /monthly|month.?data/i.test(s) && s !== dataSheet);
  if (monthlySheet) {
    const rows = getRows(monthlySheet);
    const hIdx = rows.findIndex(r =>
      r.some(c => /month|period/i.test(String(c ?? ""))) &&
      r.some(c => /mrr|revenue|collect|visit|issue|audit/i.test(String(c ?? "")))
    );
    if (hIdx >= 0) {
      const header = rows[hIdx];
      const mrrCol   = findCol(header, "current mrr", "mrr");
      const upsellCol = findCol(header, "upsell");
      const dueCol   = findCol(header, "invoices due", "inv due");
      const collCol  = findCol(header, "collected on time", "on time");
      const survCol  = findCol(header, "clients surveyed", "surveyed");
      const meetCol  = findCol(header, "clients meeting", "meeting target");
      const vPlanCol = findCol(header, "visits planned");
      const vCompCol = findCol(header, "visits completed");
      const qDueCol  = findCol(header, "qbrs due");
      const qCompCol = findCol(header, "qbrs completed");
      const vNextCol = findCol(header, "visits to nextwo", "nextwo visit");
      const iRecCol  = findCol(header, "issues received");
      const iResCol  = findCol(header, "issues resolved");
      const ptImpCol = findCol(header, "payment terms", "terms improved");
      const afTotCol = findCol(header, "audit findings total", "findings total");
      const afClsCol = findCol(header, "audit findings closed", "findings closed");

      for (const row of rows.slice(hIdx + 1)) {
        const m = monthIndex(row[0]);
        if (m < 1) continue;
        const md = ensureMonth(m);
        if (mrrCol   >= 0) md.current_mrr            = numOrNull(row[mrrCol])   ?? md.current_mrr;
        if (upsellCol >= 0) md.upsell_revenue          = numOrNull(row[upsellCol]) ?? md.upsell_revenue;
        if (dueCol   >= 0) md.invoices_due             = numOrNull(row[dueCol])   ?? md.invoices_due;
        if (collCol  >= 0) md.collected_on_time        = numOrNull(row[collCol])  ?? md.collected_on_time;
        if (survCol  >= 0) md.clients_surveyed         = numOrNull(row[survCol])  ?? md.clients_surveyed;
        if (meetCol  >= 0) md.clients_meeting_target   = numOrNull(row[meetCol])  ?? md.clients_meeting_target;
        if (vPlanCol >= 0) md.visits_planned           = numOrNull(row[vPlanCol]) ?? md.visits_planned;
        if (vCompCol >= 0) md.visits_completed         = numOrNull(row[vCompCol]) ?? md.visits_completed;
        if (qDueCol  >= 0) md.qbrs_due                = numOrNull(row[qDueCol])  ?? md.qbrs_due;
        if (qCompCol >= 0) md.qbrs_completed           = numOrNull(row[qCompCol]) ?? md.qbrs_completed;
        if (vNextCol >= 0) md.visits_to_nextwo         = numOrNull(row[vNextCol]) ?? md.visits_to_nextwo;
        if (iRecCol  >= 0) md.issues_received          = numOrNull(row[iRecCol])  ?? md.issues_received;
        if (iResCol  >= 0) md.issues_resolved          = numOrNull(row[iResCol])  ?? md.issues_resolved;
        if (ptImpCol >= 0) md.payment_terms_improved   = numOrNull(row[ptImpCol]) ?? md.payment_terms_improved;
        if (afTotCol >= 0) md.audit_findings_total     = numOrNull(row[afTotCol]) ?? md.audit_findings_total;
        if (afClsCol >= 0) md.audit_findings_closed    = numOrNull(row[afClsCol]) ?? md.audit_findings_closed;
      }
    }
  }

  // Fall back: if still no months found, try reading any sheet whose first column has month names
  if (monthMap.size === 0) {
    for (const sheet of sheetNames) {
      if (sheet === setupSheet || sheet === dataSheet) continue;
      const rows = getRows(sheet);
      for (const row of rows) {
        const m = monthIndex(row[0]);
        if (m < 1) continue;
        const md = ensureMonth(m);
        const mrr = numOrNull(row[1]);
        if (mrr !== null) { md.current_mrr = mrr; break; }
      }
    }
  }

  if (monthMap.size === 0) {
    warnings.push(
      "Could not automatically extract monthly data from this file. " +
      "Please enter the values manually using the form below."
    );
  }

  // Detect quarter from which months have data
  const populated = [...monthMap.keys()].filter(m => {
    const md = monthMap.get(m)!;
    return Object.entries(md).some(([k, v]) => k !== "month" && v !== null);
  }).sort((a, b) => a - b);

  let detectedQuarter: number | null = null;
  if (populated.length > 0) {
    const lastMonth = populated[populated.length - 1];
    detectedQuarter = Math.ceil(lastMonth / 3);
  }

  const months = Array.from(monthMap.values()).sort((a, b) => a.month - b.month);
  return { setup, months, insights, warnings, detectedQuarter };
}

// ─── Manual Entry Form ────────────────────────────────────────────────────────
const Q_MONTHS: Record<number, number[]> = { 1:[1,2,3], 2:[4,5,6], 3:[7,8,9], 4:[10,11,12] };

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

function NInput({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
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

export function AMKpiImportModal({ year, quarter: initialQuarter, onClose, onSaved }: Props) {
  const [dragging,  setDragging]  = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [parsed,    setParsed]    = useState<ParseResult | null>(null);
  const [fileName,  setFileName]  = useState("");
  const [error,     setError]     = useState<string | null>(null);
  const [saving,    setSaving]    = useState(false);
  const [saved,     setSaved]     = useState(false);
  const [quarter,   setQuarter]   = useState<number>(initialQuarter);

  // Setup fields
  const [setupFields, setSetupFields] = useState({ baseline_mrr: "", total_clients: "", clients_over_30_days: "" });

  // Monthly manual fields per quarter-month
  const qMonths = Q_MONTHS[quarter] ?? [1, 2, 3];
  const [manualData, setManualData] = useState<Record<number, ManualMonthlyFields>>(() => {
    const init: Record<number, ManualMonthlyFields> = {};
    for (let m = 1; m <= 12; m++) init[m] = emptyFields();
    return init;
  });

  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    setError(null);
    setParsed(null);
    setSaved(false);
    setFileName(file.name);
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
        baseline_mrr:         result.setup.baseline_mrr    !== null ? String(result.setup.baseline_mrr)    : "",
        total_clients:        result.setup.total_clients   !== null ? String(result.setup.total_clients)   : "",
        clients_over_30_days: result.setup.clients_over_30_days !== null ? String(result.setup.clients_over_30_days) : "",
      });

      // Pre-fill monthly data
      const next = { ...manualData };
      for (const md of result.months) {
        const m = md.month;
        if (m < 1 || m > 12) continue;
        next[m] = {
          current_mrr:            md.current_mrr            !== null ? String(md.current_mrr)            : "",
          upsell_revenue:         md.upsell_revenue         !== null ? String(md.upsell_revenue)         : "",
          invoices_due:           md.invoices_due           !== null ? String(md.invoices_due)           : "",
          collected_on_time:      md.collected_on_time      !== null ? String(md.collected_on_time)      : "",
          clients_surveyed:       md.clients_surveyed       !== null ? String(md.clients_surveyed)       : "",
          clients_meeting_target: md.clients_meeting_target !== null ? String(md.clients_meeting_target) : "",
          visits_planned:         md.visits_planned         !== null ? String(md.visits_planned)         : "",
          visits_completed:       md.visits_completed       !== null ? String(md.visits_completed)       : "",
          qbrs_due:               md.qbrs_due               !== null ? String(md.qbrs_due)               : "",
          qbrs_completed:         md.qbrs_completed         !== null ? String(md.qbrs_completed)         : "",
          visits_to_nextwo:       md.visits_to_nextwo       !== null ? String(md.visits_to_nextwo)       : "",
          issues_received:        md.issues_received        !== null ? String(md.issues_received)        : "",
          issues_resolved:        md.issues_resolved        !== null ? String(md.issues_resolved)        : "",
          payment_terms_improved: md.payment_terms_improved !== null ? String(md.payment_terms_improved) : "",
          audit_findings_total:   md.audit_findings_total   !== null ? String(md.audit_findings_total)   : "",
          audit_findings_closed:  md.audit_findings_closed  !== null ? String(md.audit_findings_closed)  : "",
        };
      }
      setManualData(next);

      if (result.detectedQuarter) setQuarter(result.detectedQuarter);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to read file");
    } finally {
      setAnalysing(false);
    }
  }, [manualData]);

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  function setMonthField(month: number, field: keyof ManualMonthlyFields, val: string) {
    setManualData(prev => ({ ...prev, [month]: { ...prev[month], [field]: val } }));
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      // 1. Save setup
      const setupBody = {
        year,
        baseline_mrr:         numField(setupFields.baseline_mrr) ?? 0,
        total_clients:        numField(setupFields.total_clients) ?? 0,
        clients_over_30_days: numField(setupFields.clients_over_30_days) ?? 0,
      };
      await fetch(`${API}/api/am-ops/setup`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(setupBody),
      });

      // 2. Save each month in this quarter
      const currentQMonths = Q_MONTHS[quarter] ?? [];
      for (const m of currentQMonths) {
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
        // Only save months with at least one non-null value
        const hasAny = Object.values(data).some(v => v !== null);
        if (!hasAny) continue;
        await fetch(`${API}/api/am-ops/monthly`, {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ year, month: m, data }),
        });
      }

      setSaved(true);
      setTimeout(() => { onSaved(); }, 1200);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  const AM_COLOR = "#34d399";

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
                    quarter === q
                      ? "text-white border-transparent"
                      : "bg-card text-muted-foreground border-border hover:border-primary/30"
                  )}
                  style={quarter === q ? { background: AM_COLOR, borderColor: AM_COLOR } : {}}>
                  Q{q}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-muted-foreground/60">
              Months: {(Q_MONTHS[quarter] ?? []).map(m => MONTH_FULL[m]).join(", ")}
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
              ) : fileName && !error ? (
                <div className="flex flex-col items-center gap-2">
                  <FileSpreadsheet className="w-7 h-7 text-emerald-400" />
                  <p className="text-sm font-bold text-foreground">{fileName}</p>
                  <p className="text-xs text-muted-foreground">Click to replace</p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <FileSpreadsheet className="w-8 h-8 text-muted-foreground/40" />
                  <p className="text-sm font-bold text-foreground">Drop AM KPI Tracker Excel here or click to browse</p>
                  <p className="text-xs text-muted-foreground">Data is auto-extracted; you can review and adjust below</p>
                </div>
              )}
              <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }} />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 text-destructive bg-destructive/10 border border-destructive/30 rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <p className="text-sm font-medium">{error}</p>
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
                      <td className="px-3 py-1.5 text-muted-foreground/50 text-[10px] hidden sm:table-cell truncate max-w-[100px]">{r.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Setup fields */}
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

          {/* Monthly fields per quarter */}
          {(Q_MONTHS[quarter] ?? []).map(m => (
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
              AM9 Audit Rating (Effective / Satisfactory / Needs Improvement) is a quarterly field — set it on the dashboard after saving monthly data.
            </p>
            <p className="text-xs text-muted-foreground flex items-start gap-1.5">
              <Info className="w-3 h-3 flex-shrink-0 mt-0.5" />
              AM6 (Visits to Nextwo) and AM8 (Payment Terms) are cumulative — enter the running total for each month.
            </p>
          </div>

          {saved && (
            <div className="flex items-center gap-2 text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3">
              <CheckCircle className="w-4 h-4" />
              <p className="text-sm font-black">Q{quarter} {year} data saved — dashboard will update automatically.</p>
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
