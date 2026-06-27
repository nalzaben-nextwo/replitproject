import React, { useState, useEffect, useCallback, useRef } from "react";
import { Loader2, Save, Trash2, Plus, Upload, FileSpreadsheet } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import readXlsxFile from "read-excel-file";

const API = import.meta.env.VITE_API_BASE_URL ?? "";

type Tab = "monthly" | "pipeline" | "setup";

interface SalesSetup {
  id?: number; year: number;
  annual_acv_target: number; annual_employee_target: number;
  annual_logo_target: number; t2_monthly_meeting_target: number;
}

interface MonthlyRow {
  id?: number; year: number; month: number;
  acv_signed: number; employees_requested: number;
  logos_signed: number; logos_fintech: number; logos_enterprise: number; logos_semigov: number;
  deal_count: number; sum_margin_pct: number; t2_meetings: number;
  pipeline_acv: number; remaining_target: number; qualified_opps: number;
  proposals_cum: number; signed_from_proposals_cum: number;
}

interface PipelineRow {
  id?: number; year: number; quarter: number;
  client_name: string; stage: string; deal_value: number;
  expected_close_date: string; owner: string;
}

const MONTHS = ["","Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const STAGES = ["Lead", "Qualified", "Proposal", "Negotiation", "Closed Won", "Closed Lost"];
const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = [CURRENT_YEAR - 1, CURRENT_YEAR, CURRENT_YEAR + 1];

const MONTHLY_KEYS: Array<keyof MonthlyRow> = [
  "acv_signed","employees_requested","logos_signed","logos_fintech","logos_enterprise",
  "logos_semigov","deal_count","sum_margin_pct","t2_meetings","pipeline_acv",
  "remaining_target","qualified_opps","proposals_cum","signed_from_proposals_cum",
];

function emptySetup(year: number): SalesSetup {
  return { year, annual_acv_target: 750000, annual_employee_target: 60, annual_logo_target: 6, t2_monthly_meeting_target: 6 };
}
function emptyMonthly(year: number, month: number): MonthlyRow {
  const base = { year, month } as MonthlyRow;
  for (const k of MONTHLY_KEYS) (base as any)[k] = 0;
  return base;
}
function emptyPipeline(year: number, quarter: number): PipelineRow {
  return { year, quarter, client_name: "", stage: "Lead", deal_value: 0, expected_close_date: "", owner: "" };
}

function SetupTab({ year }: { year: number }) {
  const { toast } = useToast();
  const [setup, setSetup] = useState<SalesSetup>(emptySetup(year));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/sales-ops/setup?year=${year}`, { credentials: "include" });
      if (res.ok) { const d = await res.json(); setSetup(d ?? emptySetup(year)); }
    } finally { setLoading(false); }
  }, [year]);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`${API}/api/sales-ops/setup`, { method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...setup, year }) });
      if (!res.ok) throw new Error();
      toast({ title: "Setup saved" }); load();
    } catch { toast({ title: "Error saving setup", variant: "destructive" }); } finally { setSaving(false); }
  };
  const num = (k: keyof SalesSetup) => (v: string) => setSetup(s => ({ ...s, [k]: Number(v) || 0 }));
  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  return (
    <div className="space-y-6 max-w-2xl">
      <div className="roblox-card p-5">
        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-4">Annual Targets ({year}) - fill once</p>
        <div className="grid grid-cols-2 gap-4">
          {[
            { label: "Annual ACV Target (JOD)", key: "annual_acv_target" as const, step: "1000" },
            { label: "Annual Employee Target",  key: "annual_employee_target" as const, step: "1" },
            { label: "Annual Logo Target",      key: "annual_logo_target" as const, step: "1" },
            { label: "T2 Meetings / Month",     key: "t2_monthly_meeting_target" as const, step: "1" },
          ].map(({ label, key, step }) => (
            <div key={key}>
              <label className="text-xs font-bold text-muted-foreground block mb-1">{label}</label>
              <input type="number" min="0" step={step} className="rpg-input text-sm w-full" value={setup[key] ?? 0} onChange={e => num(key)(e.target.value)} />
            </div>
          ))}
        </div>
      </div>
      <button onClick={save} disabled={saving} className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm">
        <Save size={14} /> {saving ? "Saving..." : "Save Setup"}
      </button>
    </div>
  );
}

const MONTHLY_FIELDS: Array<{ key: keyof MonthlyRow; label: string; step?: string }> = [
  { key: "acv_signed", label: "ACV Signed (JOD)", step: "1000" },
  { key: "employees_requested", label: "Employees Req.", step: "1" },
  { key: "logos_signed", label: "Logos", step: "1" },
  { key: "logos_fintech", label: "Fintech", step: "1" },
  { key: "logos_enterprise", label: "Enterprise", step: "1" },
  { key: "logos_semigov", label: "Semi-Gov", step: "1" },
  { key: "deal_count", label: "Deals", step: "1" },
  { key: "sum_margin_pct", label: "Sum Margin %", step: "1" },
  { key: "t2_meetings", label: "T2 Meetings", step: "1" },
  { key: "pipeline_acv", label: "Pipeline ACV", step: "1000" },
  { key: "remaining_target", label: "Remaining Tgt", step: "1000" },
  { key: "qualified_opps", label: "Qual. Opps", step: "1" },
  { key: "proposals_cum", label: "Proposals (cum)", step: "1" },
  { key: "signed_from_proposals_cum", label: "Signed (cum)", step: "1" },
];

const IMPORT_LABELS: Record<string, string> = {
  acv_signed: "acv of contracts signed",
  employees_requested: "employees requested in contracts",
  logos_signed: "new logos signed this month",
  logos_fintech: "of which: fintech",
  logos_enterprise: "of which: enterprise",
  logos_semigov: "of which: semi-gov",
  deal_count: "number of deals signed",
  sum_margin_pct: "sum of gross margin",
  t2_meetings: "qualified meetings held",
  pipeline_acv: "total pipeline acv",
  remaining_target: "remaining annual revenue target",
  qualified_opps: "active qualified opportunities",
  proposals_cum: "opportunities that reached proposal",
  signed_from_proposals_cum: "logos signed from those proposals",
};

function MonthlyTab({ year }: { year: number }) {
  const { toast } = useToast();
  const [rows, setRows] = useState<MonthlyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/sales-ops/monthly?year=${year}`, { credentials: "include" });
      if (res.ok) {
        const data: MonthlyRow[] = await res.json();
        const byMonth: Record<number, MonthlyRow> = {};
        data.forEach(r => { byMonth[r.month] = r; });
        setRows(Array.from({ length: 12 }, (_, i) => byMonth[i + 1] ?? emptyMonthly(year, i + 1)));
      }
    } finally { setLoading(false); }
  }, [year]);
  useEffect(() => { load(); }, [load]);

  const update = (idx: number, key: keyof MonthlyRow, val: string) =>
    setRows(prev => prev.map((r, i) => i === idx ? { ...r, [key]: Number(val) || 0 } : r));

  const saveRow = async (row: MonthlyRow, idx: number) => {
    setSaving(idx);
    try {
      const res = await fetch(`${API}/api/sales-ops/monthly`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(row) });
      if (!res.ok) throw new Error();
      toast({ title: `${MONTHS[row.month]} saved` }); load();
    } catch { toast({ title: "Error saving row", variant: "destructive" }); } finally { setSaving(null); }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      let grid: unknown[][];
      try { grid = await readXlsxFile(file, { sheet: "Data Entry" }) as unknown[][]; }
      catch { grid = await readXlsxFile(file) as unknown[][]; }
      const norm = (s: unknown) => String(s ?? "").toLowerCase();
      let janCol = -1;
      for (const r of grid) { const i = r.findIndex(c => norm(c).trim() === "jan"); if (i >= 0) { janCol = i; break; } }
      if (janCol < 0) throw new Error("Could not find the month header (Jan..Dec) - is this the Sales tracker?");
      const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
      const months: Array<Record<string, number>> = [];
      for (let m = 1; m <= 12; m++) {
        const col = janCol + (m - 1);
        const obj: Record<string, number> = { month: m };
        for (const key of MONTHLY_KEYS) {
          const label = IMPORT_LABELS[key as string];
          const row = grid.find(r => r.some(c => norm(c).includes(label)));
          obj[key as string] = row ? num(row[col]) : 0;
        }
        months.push(obj);
      }
      const res = await fetch(`${API}/api/sales-ops/import`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year, months }) });
      if (!res.ok) throw new Error("Import save failed");
      const out = await res.json();
      toast({ title: `Imported ${out.saved ?? months.length} months from Excel` }); load();
    } catch (err) { toast({ title: err instanceof Error ? err.message : "Import failed", variant: "destructive" }); }
    finally { setImporting(false); }
  };

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  return (
    <div className="space-y-4">
      <div className="roblox-card p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <FileSpreadsheet size={18} className="text-emerald-400 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-xs font-black text-foreground">Import from Excel tracker</p>
          <p className="text-[11px] text-muted-foreground">Upload your Nextwo Sales KPI Tracker (.xlsx) - reads the "Data Entry" sheet and fills all 12 months for {year}.</p>
        </div>
        <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={onFile} />
        <button onClick={() => fileRef.current?.click()} disabled={importing} className="roblox-btn roblox-btn-blue text-xs flex items-center gap-2 justify-center shrink-0">
          {importing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
          {importing ? "Importing..." : "Upload .xlsx"}
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs min-w-[1300px]">
          <thead>
            <tr className="border-b border-border">
              <th className="text-left px-3 py-2 text-muted-foreground font-bold w-12">Mo</th>
              {MONTHLY_FIELDS.map(f => (
                <th key={String(f.key)} className="text-right px-2 py-2 text-muted-foreground font-bold whitespace-nowrap">{f.label}</th>
              ))}
              <th className="w-14 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr key={row.month} className={`border-b border-border/50 ${idx % 2 === 0 ? "bg-white/[0.01]" : ""}`}>
                <td className="px-3 py-1.5 font-black text-foreground">{MONTHS[row.month]}</td>
                {MONTHLY_FIELDS.map(f => (
                  <td key={String(f.key)} className="px-1.5 py-1.5">
                    <input type="number" step={f.step ?? "1"} className="rpg-input text-xs text-right w-full px-2 py-1 min-w-[70px]" value={row[f.key] as number} onChange={e => update(idx, f.key, e.target.value)} />
                  </td>
                ))}
                <td className="px-2 py-1.5">
                  <button onClick={() => saveRow(row, idx)} disabled={saving === idx} className="roblox-btn roblox-btn-blue text-[10px] px-2 py-1 flex items-center gap-1 w-full justify-center">
                    {saving === idx ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PipelineTab({ year }: { year: number }) {
  const { toast } = useToast();
  const [quarter, setQuarter] = useState(Math.ceil((new Date().getMonth() + 1) / 3));
  const [rows, setRows] = useState<PipelineRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<PipelineRow>(emptyPipeline(year, quarter));
  const [deleting, setDeleting] = useState<number | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/sales-ops/pipeline?year=${year}&quarter=${quarter}`, { credentials: "include" });
      if (res.ok) setRows(await res.json());
    } finally { setLoading(false); }
  }, [year, quarter]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setForm(emptyPipeline(year, quarter)); }, [year, quarter]);
  const addRow = async () => {
    setAdding(true);
    try {
      const res = await fetch(`${API}/api/sales-ops/pipeline`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, year, quarter }) });
      if (!res.ok) throw new Error();
      toast({ title: "Pipeline entry added" }); setForm(emptyPipeline(year, quarter)); load();
    } catch { toast({ title: "Error adding entry", variant: "destructive" }); } finally { setAdding(false); }
  };
  const deleteRow = async (id: number) => {
    setDeleting(id);
    try {
      const res = await fetch(`${API}/api/sales-ops/pipeline/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error();
      toast({ title: "Deleted" }); load();
    } catch { toast({ title: "Error deleting entry", variant: "destructive" }); } finally { setDeleting(null); }
  };
  const totalValue = rows.reduce((s, r) => s + Number(r.deal_value), 0);
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <select value={quarter} onChange={e => setQuarter(Number(e.target.value))} className="rpg-input text-sm px-3 py-1.5 w-20">
          {[1,2,3,4].map(q => <option key={q} value={q}>Q{q}</option>)}
        </select>
        <span className="text-xs text-muted-foreground">{rows.length} deal{rows.length !== 1 ? "s" : ""} - Pipeline: {totalValue.toLocaleString()} JOD</span>
      </div>
      <div className="roblox-card p-4 space-y-3">
        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Add Pipeline Entry</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div><label className="text-[10px] font-black text-muted-foreground block mb-1">Client Name</label>
            <input className="rpg-input text-xs w-full" placeholder="Client name" value={form.client_name} onChange={e => setForm(f => ({ ...f, client_name: e.target.value }))} /></div>
          <div><label className="text-[10px] font-black text-muted-foreground block mb-1">Stage</label>
            <select className="rpg-input text-xs w-full" value={form.stage} onChange={e => setForm(f => ({ ...f, stage: e.target.value }))}>{STAGES.map(s => <option key={s}>{s}</option>)}</select></div>
          <div><label className="text-[10px] font-black text-muted-foreground block mb-1">Deal Value (JOD)</label>
            <input type="number" min="0" step="1000" className="rpg-input text-xs w-full" placeholder="0" value={form.deal_value || ""} onChange={e => setForm(f => ({ ...f, deal_value: Number(e.target.value) || 0 }))} /></div>
          <div><label className="text-[10px] font-black text-muted-foreground block mb-1">Expected Close</label>
            <input type="date" className="rpg-input text-xs w-full" value={form.expected_close_date} onChange={e => setForm(f => ({ ...f, expected_close_date: e.target.value }))} /></div>
          <div><label className="text-[10px] font-black text-muted-foreground block mb-1">Owner</label>
            <input className="rpg-input text-xs w-full" placeholder="Sales rep" value={form.owner} onChange={e => setForm(f => ({ ...f, owner: e.target.value }))} /></div>
          <div className="flex items-end">
            <button onClick={addRow} disabled={adding || !form.client_name} className="roblox-btn roblox-btn-blue text-xs flex items-center gap-1.5 w-full justify-center">
              {adding ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add Entry</button>
          </div>
        </div>
      </div>
      {loading ? (<div className="flex justify-center py-12"><Loader2 className="animate-spin text-muted-foreground" /></div>)
        : rows.length === 0 ? (<div className="roblox-card py-12 text-center text-muted-foreground text-sm">No pipeline entries for Q{quarter} {year}.</div>)
        : (<div className="roblox-card overflow-x-auto"><table className="w-full text-xs"><thead><tr className="border-b border-border">
            <th className="text-left px-4 py-2 text-muted-foreground font-bold">Client</th><th className="text-left px-3 py-2 text-muted-foreground font-bold">Stage</th>
            <th className="text-right px-3 py-2 text-muted-foreground font-bold">Deal Value</th><th className="text-left px-3 py-2 text-muted-foreground font-bold">Close</th>
            <th className="text-left px-3 py-2 text-muted-foreground font-bold">Owner</th><th className="w-10 px-2 py-2" /></tr></thead><tbody>
            {rows.map((row, i) => (<tr key={row.id} className={`border-b border-border/50 ${i % 2 === 0 ? "bg-white/[0.01]" : ""}`}>
              <td className="px-4 py-2 font-bold text-foreground">{row.client_name}</td>
              <td className="px-3 py-2"><span className="px-2 py-0.5 rounded-full text-[10px] font-black border bg-blue-500/15 text-blue-400 border-blue-500/30">{row.stage}</span></td>
              <td className="px-3 py-2 text-right font-bold">{Number(row.deal_value).toLocaleString()} JOD</td>
              <td className="px-3 py-2 text-muted-foreground">{row.expected_close_date || "-"}</td>
              <td className="px-3 py-2 text-muted-foreground">{row.owner || "-"}</td>
              <td className="px-2 py-2"><button onClick={() => row.id && deleteRow(row.id)} disabled={deleting === row.id} className="p-1 text-muted-foreground hover:text-destructive">
                {deleting === row.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}</button></td></tr>))}
          </tbody></table></div>)}
    </div>
  );
}

export function SalesKpiDataPage() {
  const [year, setYear] = useState(CURRENT_YEAR);
  const [tab, setTab] = useState<Tab>("monthly");
  const TABS: Array<{ id: Tab; label: string }> = [
    { id: "monthly", label: "Monthly Data" },
    { id: "pipeline", label: "Pipeline" },
    { id: "setup", label: "Setup" },
  ];
  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground">Sales Data Entry</h1>
          <p className="text-sm text-muted-foreground mt-1">Import the Excel tracker or enter monthly S1-S5 figures, manage the pipeline, and set annual targets.</p>
        </div>
        <select value={year} onChange={e => setYear(Number(e.target.value))} className="rpg-input text-sm px-3 py-1.5 w-24 self-start sm:self-auto">
          {YEAR_OPTIONS.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      <div className="flex gap-1 bg-white/[0.03] rounded-xl p-1 w-fit">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} className={`text-xs font-bold px-4 py-2 rounded-lg transition-all ${tab === t.id ? "bg-white/10 text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{t.label}</button>
        ))}
      </div>
      {tab === "monthly" && <MonthlyTab year={year} />}
      {tab === "pipeline" && <PipelineTab year={year} />}
      {tab === "setup" && <SetupTab year={year} />}
    </div>
  );
}
