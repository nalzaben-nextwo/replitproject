import React, { useState, useEffect, useCallback } from "react";
import { Loader2, Save, Trash2, Plus } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const API = import.meta.env.VITE_API_BASE_URL ?? "";

// ─── Types ────────────────────────────────────────────────────────────────────

type Tab = "monthly" | "pipeline" | "setup";

interface SalesSetup {
  id?: number; year: number; annual_target: number;
  q1_target: number; q2_target: number; q3_target: number; q4_target: number;
  active_sales_reps: number; baseline_deal_size: number;
}

interface MonthlyRow {
  id?: number; year: number; month: number;
  new_leads: number; qualified_opportunities: number; pipeline_value: number;
  opportunities_won: number; opportunities_lost: number; closed_won_revenue: number;
  new_logos: number; forecast_revenue: number; avg_sales_cycle_days: number;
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

function emptySetup(year: number): SalesSetup {
  return { year, annual_target: 0, q1_target: 0, q2_target: 0, q3_target: 0, q4_target: 0,
           active_sales_reps: 0, baseline_deal_size: 0 };
}

function emptyMonthly(year: number, month: number): MonthlyRow {
  return { year, month, new_leads: 0, qualified_opportunities: 0, pipeline_value: 0,
           opportunities_won: 0, opportunities_lost: 0, closed_won_revenue: 0,
           new_logos: 0, forecast_revenue: 0, avg_sales_cycle_days: 0 };
}

function emptyPipeline(year: number, quarter: number): PipelineRow {
  return { year, quarter, client_name: "", stage: "Lead", deal_value: 0, expected_close_date: "", owner: "" };
}

// ─── Setup Tab ────────────────────────────────────────────────────────────────

function SetupTab({ year }: { year: number }) {
  const { toast } = useToast();
  const [setup, setSetup] = useState<SalesSetup>(emptySetup(year));
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/sales-ops/setup?year=${year}`, { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setSetup(data ?? emptySetup(year));
      }
    } finally { setLoading(false); }
  }, [year]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`${API}/api/sales-ops/setup`, {
        method: "PUT", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...setup, year }),
      });
      if (!res.ok) throw new Error("Failed to save");
      toast({ title: "Setup saved", variant: "default" });
      load();
    } catch {
      toast({ title: "Error saving setup", variant: "destructive" });
    } finally { setSaving(false); }
  };

  const num = (k: keyof SalesSetup) => (v: string) =>
    setSetup(s => ({ ...s, [k]: Number(v) || 0 }));

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-muted-foreground" /></div>;

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="roblox-card p-5">
        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-4">Targets ({year})</p>
        <div className="grid grid-cols-2 gap-4">
          {[
            { label: "Annual Target ($)", key: "annual_target" as const },
            { label: "Q1 Target ($)",     key: "q1_target"     as const },
            { label: "Q2 Target ($)",     key: "q2_target"     as const },
            { label: "Q3 Target ($)",     key: "q3_target"     as const },
            { label: "Q4 Target ($)",     key: "q4_target"     as const },
          ].map(({ label, key }) => (
            <div key={key}>
              <label className="text-xs font-bold text-muted-foreground block mb-1">{label}</label>
              <input type="number" min="0" step="1000"
                className="rpg-input text-sm w-full"
                value={setup[key] ?? 0}
                onChange={e => num(key)(e.target.value)}
              />
            </div>
          ))}
        </div>
      </div>

      <div className="roblox-card p-5">
        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-4">Team Config</p>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-bold text-muted-foreground block mb-1">Active Sales Reps</label>
            <input type="number" min="0" step="1"
              className="rpg-input text-sm w-full"
              value={setup.active_sales_reps ?? 0}
              onChange={e => num("active_sales_reps")(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-bold text-muted-foreground block mb-1">Baseline Deal Size ($)</label>
            <input type="number" min="0" step="500"
              className="rpg-input text-sm w-full"
              value={setup.baseline_deal_size ?? 0}
              onChange={e => num("baseline_deal_size")(e.target.value)}
            />
          </div>
        </div>
      </div>

      <button onClick={save} disabled={saving}
        className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm">
        <Save size={14} /> {saving ? "Saving…" : "Save Setup"}
      </button>
    </div>
  );
}

// ─── Monthly Data Tab ─────────────────────────────────────────────────────────

const MONTHLY_FIELDS: Array<{ key: keyof MonthlyRow; label: string; step?: string }> = [
  { key: "new_leads",               label: "New Leads",              step: "1" },
  { key: "qualified_opportunities", label: "Qualified Opps",         step: "1" },
  { key: "pipeline_value",          label: "Pipeline Value ($)",     step: "1000" },
  { key: "opportunities_won",       label: "Opps Won",               step: "1" },
  { key: "opportunities_lost",      label: "Opps Lost",              step: "1" },
  { key: "closed_won_revenue",      label: "Closed Revenue ($)",     step: "1000" },
  { key: "new_logos",               label: "New Logos",              step: "1" },
  { key: "forecast_revenue",        label: "Forecast Revenue ($)",   step: "1000" },
  { key: "avg_sales_cycle_days",    label: "Avg Cycle (days)",       step: "0.5" },
];

function MonthlyTab({ year }: { year: number }) {
  const { toast } = useToast();
  const [rows,    setRows]    = useState<MonthlyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState<number | null>(null);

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

  const update = (idx: number, key: keyof MonthlyRow, val: string) => {
    setRows(prev => prev.map((r, i) => i === idx ? { ...r, [key]: Number(val) || 0 } : r));
  };

  const saveRow = async (row: MonthlyRow, idx: number) => {
    setSaving(idx);
    try {
      const res = await fetch(`${API}/api/sales-ops/monthly`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(row),
      });
      if (!res.ok) throw new Error("Failed");
      toast({ title: `${MONTHS[row.month]} saved`, variant: "default" });
      load();
    } catch { toast({ title: "Error saving row", variant: "destructive" }); }
    finally { setSaving(null); }
  };

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-muted-foreground" /></div>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs min-w-[1100px]">
        <thead>
          <tr className="border-b border-border">
            <th className="text-left px-3 py-2 text-muted-foreground font-bold w-12">Mo</th>
            {MONTHLY_FIELDS.map(f => (
              <th key={String(f.key)} className="text-right px-2 py-2 text-muted-foreground font-bold whitespace-nowrap">
                {f.label}
              </th>
            ))}
            <th className="w-16 px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={row.month} className={`border-b border-border/50 ${idx % 2 === 0 ? "bg-white/[0.01]" : ""}`}>
              <td className="px-3 py-1.5 font-black text-foreground">{MONTHS[row.month]}</td>
              {MONTHLY_FIELDS.map(f => (
                <td key={String(f.key)} className="px-1.5 py-1.5">
                  <input
                    type="number" min="0" step={f.step ?? "1"}
                    className="rpg-input text-xs text-right w-full px-2 py-1"
                    value={row[f.key] as number}
                    onChange={e => update(idx, f.key, e.target.value)}
                  />
                </td>
              ))}
              <td className="px-2 py-1.5">
                <button onClick={() => saveRow(row, idx)} disabled={saving === idx}
                  className="roblox-btn roblox-btn-blue text-[10px] px-2 py-1 flex items-center gap-1 w-full justify-center">
                  {saving === idx ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Pipeline Tab ─────────────────────────────────────────────────────────────

function PipelineTab({ year }: { year: number }) {
  const { toast } = useToast();
  const [quarter, setQuarter] = useState(Math.ceil((new Date().getMonth() + 1) / 3));
  const [rows,    setRows]    = useState<PipelineRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding,  setAdding]  = useState(false);
  const [form,    setForm]    = useState<PipelineRow>(emptyPipeline(year, quarter));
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
      const res = await fetch(`${API}/api/sales-ops/pipeline`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, year, quarter }),
      });
      if (!res.ok) throw new Error("Failed");
      toast({ title: "Pipeline entry added", variant: "default" });
      setForm(emptyPipeline(year, quarter));
      load();
    } catch { toast({ title: "Error adding entry", variant: "destructive" }); }
    finally { setAdding(false); }
  };

  const deleteRow = async (id: number) => {
    setDeleting(id);
    try {
      const res = await fetch(`${API}/api/sales-ops/pipeline/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      toast({ title: "Deleted", variant: "default" });
      load();
    } catch { toast({ title: "Error deleting entry", variant: "destructive" }); }
    finally { setDeleting(null); }
  };

  const totalValue = rows.reduce((s, r) => s + Number(r.deal_value), 0);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <select value={quarter} onChange={e => setQuarter(Number(e.target.value))}
          className="rpg-input text-sm px-3 py-1.5 w-20">
          {[1,2,3,4].map(q => <option key={q} value={q}>Q{q}</option>)}
        </select>
        <span className="text-xs text-muted-foreground">
          {rows.length} deal{rows.length !== 1 ? "s" : ""} · Pipeline: ${totalValue.toLocaleString()}
        </span>
      </div>

      {/* Add form */}
      <div className="roblox-card p-4 space-y-3">
        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Add Pipeline Entry</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-[10px] font-black text-muted-foreground block mb-1">Client Name</label>
            <input className="rpg-input text-xs w-full" placeholder="Client name"
              value={form.client_name} onChange={e => setForm(f => ({ ...f, client_name: e.target.value }))} />
          </div>
          <div>
            <label className="text-[10px] font-black text-muted-foreground block mb-1">Stage</label>
            <select className="rpg-input text-xs w-full"
              value={form.stage} onChange={e => setForm(f => ({ ...f, stage: e.target.value }))}>
              {STAGES.map(s => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-black text-muted-foreground block mb-1">Deal Value ($)</label>
            <input type="number" min="0" step="1000" className="rpg-input text-xs w-full" placeholder="0"
              value={form.deal_value || ""}
              onChange={e => setForm(f => ({ ...f, deal_value: Number(e.target.value) || 0 }))} />
          </div>
          <div>
            <label className="text-[10px] font-black text-muted-foreground block mb-1">Expected Close</label>
            <input type="date" className="rpg-input text-xs w-full"
              value={form.expected_close_date}
              onChange={e => setForm(f => ({ ...f, expected_close_date: e.target.value }))} />
          </div>
          <div>
            <label className="text-[10px] font-black text-muted-foreground block mb-1">Owner</label>
            <input className="rpg-input text-xs w-full" placeholder="Sales rep name"
              value={form.owner} onChange={e => setForm(f => ({ ...f, owner: e.target.value }))} />
          </div>
          <div className="flex items-end">
            <button onClick={addRow} disabled={adding || !form.client_name}
              className="roblox-btn roblox-btn-blue text-xs flex items-center gap-1.5 w-full justify-center">
              {adding ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
              Add Entry
            </button>
          </div>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="animate-spin text-muted-foreground" /></div>
      ) : rows.length === 0 ? (
        <div className="roblox-card py-12 text-center text-muted-foreground text-sm">
          No pipeline entries for Q{quarter} {year}.
        </div>
      ) : (
        <div className="roblox-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-4 py-2 text-muted-foreground font-bold">Client</th>
                <th className="text-left px-3 py-2 text-muted-foreground font-bold">Stage</th>
                <th className="text-right px-3 py-2 text-muted-foreground font-bold">Deal Value</th>
                <th className="text-left px-3 py-2 text-muted-foreground font-bold">Expected Close</th>
                <th className="text-left px-3 py-2 text-muted-foreground font-bold">Owner</th>
                <th className="w-10 px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={row.id} className={`border-b border-border/50 ${i % 2 === 0 ? "bg-white/[0.01]" : ""}`}>
                  <td className="px-4 py-2 font-bold text-foreground">{row.client_name}</td>
                  <td className="px-3 py-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border
                      ${row.stage === "Closed Won" ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                        : row.stage === "Closed Lost" ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                        : row.stage === "Negotiation" ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
                        : "bg-blue-500/15 text-blue-400 border-blue-500/30"}`}>
                      {row.stage}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-bold">${Number(row.deal_value).toLocaleString()}</td>
                  <td className="px-3 py-2 text-muted-foreground">{row.expected_close_date || "—"}</td>
                  <td className="px-3 py-2 text-muted-foreground">{row.owner || "—"}</td>
                  <td className="px-2 py-2">
                    <button onClick={() => row.id && deleteRow(row.id)}
                      disabled={deleting === row.id}
                      className="p-1 text-muted-foreground hover:text-destructive transition-colors">
                      {deleting === row.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function SalesKpiDataPage() {
  const [year, setYear] = useState(CURRENT_YEAR);
  const [tab,  setTab]  = useState<Tab>("monthly");

  const TABS: Array<{ id: Tab; label: string }> = [
    { id: "monthly",  label: "Monthly Data" },
    { id: "pipeline", label: "Pipeline"     },
    { id: "setup",    label: "Setup"        },
  ];

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground">📊 Sales Data Entry</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Enter monthly sales figures, manage the pipeline, and configure targets.
          </p>
        </div>
        <select value={year} onChange={e => setYear(Number(e.target.value))}
          className="rpg-input text-sm px-3 py-1.5 w-24 self-start sm:self-auto">
          {YEAR_OPTIONS.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 bg-white/[0.03] rounded-xl p-1 w-fit">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`text-xs font-bold px-4 py-2 rounded-lg transition-all ${
              tab === t.id
                ? "bg-white/10 text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      {tab === "monthly"  && <MonthlyTab  year={year} />}
      {tab === "pipeline" && <PipelineTab year={year} />}
      {tab === "setup"    && <SetupTab    year={year} />}
    </div>
  );
}
