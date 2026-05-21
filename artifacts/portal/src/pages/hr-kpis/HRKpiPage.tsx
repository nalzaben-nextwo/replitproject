import React, { useState, useEffect, useCallback } from "react";
import { Loader2, Save, ChevronDown, ChevronUp, Info, FileUp, Trash2, CheckCircle, Calculator, TrendingUp, Clock, AlertTriangle, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { HRKpiImportModal } from "./HRKpiImportModal";
import { HRKpiQuarterlyImportModal } from "./HRKpiQuarterlyImportModal";
import { useAuth } from "@/hooks/use-auth-context";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

// ─── Types ───────────────────────────────────────────────────────────────────
interface KpiScore {
  id: number;
  name: string;
  weight: number;
  target: string;
  targetRate: number;
  q1: number | null;
  q2: number | null;
  q3: number | null;
  q4: number | null;
  ytd: number | null;
  ytdByQuarter: Record<string, number | null>;
}
interface ScorecardData {
  year: number;
  kpiScores: KpiScore[];
  weightedTotals: { q1: number | null; q2: number | null; q3: number | null; q4: number | null };
  ytdTotal: number | null;
  hasData: { q1: boolean; q2: boolean; q3: boolean; q4: boolean };
}
interface SetupData {
  cohort_size: number;
  leadership_count: number;
  leadership_names: string[];
  clients: string[];
}
interface QuarterlyRow {
  kpi_id: number;
  quarter: number;
  data: Record<string, unknown>;
}
interface TimesheetRow {
  month: number;
  client: string;
  timesheets_due: number;
  submitted_by_3rd: number;
  submitted_without_errors: number;
}
interface MonthlyRow {
  month: number;
  cohort_start: number;
  cohort_end: number;
  voluntary_resignations: number;
  probation_leavers: number;
  total_departures: number;
  new_hires: number;
  resignations: number;
  terminations: number;
  file_name: string;
  updated_at: string;
}

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const KPI_INFO = [
  { id: 1, code: "HR1", name: "Existing Employee Retention",             weight: "30%", color: "#10b981", fields: ["exclusions", "voluntary_resignations"] },
  { id: 2, code: "HR2", name: "New Employee Retention (Post-Probation)", weight: "15%", color: "#6366f1", fields: ["passed_probation", "left_after_probation", "na"] },
  { id: 3, code: "HR3", name: "Resignation Notification SLA (2hr)",      weight: "10%", color: "#f59e0b", fields: ["total_resignations", "notified_within_2h"] },
  { id: 4, code: "HR4", name: "Leadership Retention",                    weight: "10%", color: "#8b5cf6", fields: ["leaders_retained"] },
  { id: 5, code: "HR5", name: "Timesheet Submission to Finance",         weight: "10%", color: "#0ea5e9", fields: [] },
  { id: 6, code: "HR6", name: "Employee Engagement Survey",              weight: "10%", color: "#ec4899", fields: ["deployed", "employees_surveyed", "responses", "action_plan", "na"] },
  { id: 7, code: "HR7", name: "HR Process Doc & Audit Compliance",       weight: "15%", color: "#f97316", fields: ["documented_processes", "total_findings", "findings_closed", "audit_rating"] },
];

// ─── Field helpers ────────────────────────────────────────────────────────────
function Num({ label, k, val, onChange, disabled = false, hint = "" }: {
  label: string; k: string; val: unknown; onChange: (k: string, v: unknown) => void; disabled?: boolean; hint?: string;
}) {
  return (
    <div>
      <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">{label}</label>
      <input
        type="number" min={0} step={1}
        className={cn("rpg-input text-sm w-full", disabled && "opacity-40 cursor-not-allowed")}
        value={val === undefined || val === null || val === "" ? "" : String(val)}
        disabled={disabled}
        placeholder={hint}
        onChange={e => onChange(k, e.target.value === "" ? "" : Number(e.target.value))}
      />
    </div>
  );
}

function Check({ label, k, val, onChange }: { label: string; k: string; val: unknown; onChange: (k: string, v: unknown) => void }) {
  return (
    <div className="flex items-center gap-2.5 p-3 rounded-xl border border-border bg-white/2">
      <input type="checkbox" id={`chk-${k}`} className="w-4 h-4 accent-primary" checked={!!val} onChange={e => onChange(k, e.target.checked)} />
      <label htmlFor={`chk-${k}`} className="text-sm font-bold text-foreground cursor-pointer">{label}</label>
    </div>
  );
}

// ─── KPI-specific input sections ──────────────────────────────────────────────
function KpiFields({ kpiId, quarter, data, onChange }: {
  kpiId: number; quarter: number; data: Record<string, unknown>;
  onChange: (k: string, v: unknown) => void;
}) {
  switch (kpiId) {
    case 1:
      return (
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-[10px] font-black uppercase text-muted-foreground mb-1 flex items-center gap-1 tracking-wider">
            Cohort Size <span className="text-[8px] text-muted-foreground/50 normal-case font-normal">(set in Setup)</span></label>
            <input className="rpg-input text-sm opacity-50 cursor-not-allowed" disabled value="→ from Setup" readOnly />
          </div>
          <Num label="Approved Exclusions" k="exclusions" val={data.exclusions} onChange={onChange} hint="0" />
          <Num label="Voluntary Resignations" k="voluntary_resignations" val={data.voluntary_resignations} onChange={onChange} hint="0" />
        </div>
      );
    case 2:
      if (quarter === 1) return <p className="text-sm text-muted-foreground italic">HR2 is N/A in Q1 — no probation completions tracked in the first quarter.</p>;
      return (
        <div className="space-y-3">
          <Check label="Mark as N/A (no probation completions this quarter)" k="na" val={data.na} onChange={onChange} />
          {!data.na && (
            <div className="grid grid-cols-2 gap-3">
              <Num label="Passed Probation" k="passed_probation" val={data.passed_probation} onChange={onChange} hint="0" />
              <Num label="Left After Probation" k="left_after_probation" val={data.left_after_probation} onChange={onChange} hint="0" />
            </div>
          )}
        </div>
      );
    case 3:
      return (
        <div className="space-y-2">
          <div className="text-xs text-muted-foreground bg-blue-500/10 border border-blue-500/20 rounded-xl px-3 py-2">
            💡 If total resignations = 0, this KPI automatically scores 100% (fully compliant).
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Num label="Total Resignations" k="total_resignations" val={data.total_resignations} onChange={onChange} hint="0" />
            <Num label="Notified within 2 Hours" k="notified_within_2h" val={data.notified_within_2h} onChange={onChange} hint="0" />
          </div>
        </div>
      );
    case 4:
      return (
        <div>
          <div className="text-xs text-muted-foreground bg-purple-500/10 border border-purple-500/20 rounded-xl px-3 py-2 mb-3">
            💡 Leadership count is set in Setup. Score = Leaders Retained / Leadership Count.
          </div>
          <Num label="Leaders Retained This Quarter" k="leaders_retained" val={data.leaders_retained} onChange={onChange} hint="3" />
        </div>
      );
    case 5:
      return (
        <div className="text-sm text-muted-foreground italic p-2">
          KPI 5 (Timesheet) data is entered in the <strong className="text-foreground">Timesheet tab</strong> below. The quarterly score is calculated automatically from monthly client-level entries.
        </div>
      );
    case 6:
      if (quarter !== 2 && quarter !== 4) return (
        <p className="text-sm text-muted-foreground italic">HR6 is only scored in Q2 (H1 survey) and Q4 (H2 survey). This quarter is N/A.</p>
      );
      return (
        <div className="space-y-3">
          <Check label="Mark as N/A (survey not applicable this quarter)" k="na" val={data.na} onChange={onChange} />
          {!data.na && (
            <>
              <Check label="Survey Deployed On Time" k="deployed" val={data.deployed} onChange={onChange} />
              <div className="grid grid-cols-2 gap-3">
                <Num label="Employees Surveyed (denominator)" k="employees_surveyed" val={data.employees_surveyed} onChange={onChange} hint="0" />
                <Num label="Responses Received" k="responses" val={data.responses} onChange={onChange} hint="0" />
              </div>
              <Check label="Action Plan Submitted" k="action_plan" val={data.action_plan} onChange={onChange} />
              <div className="text-xs text-muted-foreground bg-pink-500/10 border border-pink-500/20 rounded-xl px-3 py-2">
                Formula: Deployed×0.4 + min(Response Rate/70%, 1.0)×0.4 + Action Plan×0.2 · Target response rate: ≥70%
              </div>
            </>
          )}
        </div>
      );
    case 7:
      const docTarget = quarter === 1 ? 5 : 9;
      return (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Num label={`Documented Processes (target: ${docTarget})`} k="documented_processes" val={data.documented_processes} onChange={onChange} hint={String(docTarget)} />
            <Num label="Total Audit Findings" k="total_findings" val={data.total_findings} onChange={onChange} hint="0" />
            <Num label="Findings Closed On Time" k="findings_closed" val={data.findings_closed} onChange={onChange} hint="0" />
            {quarter === 4 && (
              <div>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Audit Rating (Q4 only)</label>
                <select className="rpg-input text-sm w-full" value={String(data.audit_rating ?? "")}
                  onChange={e => onChange("audit_rating", e.target.value || undefined)}>
                  <option value="">— Select rating —</option>
                  <option value="Effective">Effective (1.0)</option>
                  <option value="Satisfactory">Satisfactory (0.7)</option>
                  <option value="Needs Improvement">Needs Improvement (0.3)</option>
                </select>
              </div>
            )}
          </div>
          <div className="text-xs text-muted-foreground bg-orange-500/10 border border-orange-500/20 rounded-xl px-3 py-2">
            {quarter === 1 ? "Q1: (Docs/5)×0.6 + Closure Rate×0.4" : quarter <= 3 ? "Q2–Q3: (Docs/9)×0.6 + Closure Rate×0.4" : "Q4: (Docs/9)×0.4 + Audit Rating×0.3 + Closure Rate×0.3"}
          </div>
        </div>
      );
    default: return null;
  }
}

// ─── Timesheet section ────────────────────────────────────────────────────────
function TimesheetSection({ year, clients, timesheet, onRefresh }: {
  year: number; clients: string[]; timesheet: TimesheetRow[]; onRefresh: () => void;
}) {
  const [entries, setEntries] = useState<TimesheetRow[]>([]);
  const [busy, setBusy]       = useState(false);
  const [saved, setSaved]     = useState(false);
  const [newClient, setNewClient] = useState("");

  useEffect(() => {
    const allClients = Array.from(new Set([...clients, ...timesheet.map(r => r.client)])).filter(Boolean);
    const rows: TimesheetRow[] = [];
    for (let m = 1; m <= 12; m++) {
      for (const c of allClients) {
        const ex = timesheet.find(r => r.month === m && r.client === c);
        rows.push(ex ?? { month: m, client: c, timesheets_due: 0, submitted_by_3rd: 0, submitted_without_errors: 0 });
      }
    }
    setEntries(rows);
  }, [timesheet, clients]);

  function setVal(month: number, client: string, field: keyof TimesheetRow, value: number) {
    setEntries(e => e.map(r => r.month === month && r.client === client ? { ...r, [field]: value } : r));
  }

  function addClient() {
    const name = newClient.trim();
    if (!name) return;
    setNewClient("");
    setEntries(prev => {
      const exists = prev.some(r => r.client === name);
      if (exists) return prev;
      const rows: TimesheetRow[] = [];
      for (let m = 1; m <= 12; m++) rows.push({ month: m, client: name, timesheets_due: 0, submitted_by_3rd: 0, submitted_without_errors: 0 });
      return [...prev, ...rows];
    });
  }

  async function save() {
    setBusy(true);
    try {
      await fetch(`${API}/api/hr-ops/timesheet`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(entries.map(e => ({ ...e, year }))),
      });
      setSaved(true); setTimeout(() => setSaved(false), 2000);
      onRefresh();
    } finally { setBusy(false); }
  }

  const allClients = Array.from(new Set(entries.map(r => r.client))).filter(Boolean);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <input className="rpg-input text-sm flex-1 max-w-xs" value={newClient} onChange={e => setNewClient(e.target.value)}
          placeholder="Add client name…" onKeyDown={e => e.key === "Enter" && addClient()} />
        <button onClick={addClient} className="roblox-btn roblox-btn-blue text-sm">+ Add Client</button>
      </div>

      {allClients.length === 0 ? (
        <div className="roblox-card py-10 text-center text-muted-foreground text-sm">
          Add a client above to start entering timesheet data.
        </div>
      ) : (
        <div className="space-y-4">
          {allClients.map(client => {
            const clientRows = entries.filter(r => r.client === client);
            const isPersisted = timesheet.some(r => r.client === client);
            return (
              <div key={client} className="roblox-card overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 bg-white/[0.03] border-b border-border">
                  <span className="text-xs font-black text-foreground">{client}</span>
                  <button
                    onClick={async () => {
                      if (!isPersisted) {
                        setEntries(e => e.filter(r => r.client !== client));
                        return;
                      }
                      if (!window.confirm(`Remove all timesheet data for "${client}" this year?`)) return;
                      await fetch(`${API}/api/hr-ops/timesheet-client`, {
                        method: "DELETE",
                        headers: { "Content-Type": "application/json" },
                        credentials: "include",
                        body: JSON.stringify({ year, client }),
                      });
                      onRefresh();
                    }}
                    className="text-[10px] font-black text-destructive hover:text-destructive/80 px-2 py-1 rounded bg-destructive/10 hover:bg-destructive/20 transition-colors">
                    🗑️ Remove
                  </button>
                </div>
                <table className="w-full text-xs">
                  <thead><tr className="border-b border-border bg-white/[0.02]">
                    <th className="text-left px-3 py-2 text-muted-foreground font-bold">Month</th>
                    <th className="text-center px-3 py-2 text-muted-foreground font-bold">Due</th>
                    <th className="text-center px-3 py-2 text-muted-foreground font-bold">On Time</th>
                    <th className="text-center px-3 py-2 text-muted-foreground font-bold">No Errors</th>
                  </tr></thead>
                  <tbody>
                    {clientRows.map((row, i) => (
                      <tr key={row.month} className={cn("border-b border-border/40", i % 2 === 0 ? "" : "bg-white/[0.01]")}>
                        <td className="px-3 py-1.5 text-muted-foreground font-bold">{MONTHS[row.month]}</td>
                        {(["timesheets_due", "submitted_by_3rd", "submitted_without_errors"] as const).map(f => (
                          <td key={f} className="px-3 py-1.5 text-center">
                            <input type="number" min={0} className="rpg-input text-sm text-center w-16 py-1"
                              value={row[f] || ""}
                              onChange={e => setVal(row.month, row.client, f, Number(e.target.value) || 0)} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
          <button onClick={save} disabled={busy} className="roblox-btn roblox-btn-blue flex items-center gap-2">
            <Save size={14} /> {busy ? "Saving…" : saved ? "✓ Saved" : "Save All Timesheets"}
          </button>
        </div>
      )}
    </div>
  );
}

// ─── KPI Accordion Card ───────────────────────────────────────────────────────
function KpiAccordion({ kpi, quarter, qData, hasData, onSave, onDelete }: {
  kpi: typeof KPI_INFO[0]; quarter: number; qData: Record<string, unknown>; hasData: boolean;
  onSave: (kpiId: number, quarter: number, data: Record<string, unknown>) => Promise<void>;
  onDelete: (kpiId: number, quarter: number) => Promise<void>;
}) {
  const [open,    setOpen]    = useState(false);
  const [data,    setData]    = useState<Record<string, unknown>>(qData);
  const [busy,    setBusy]    = useState(false);
  const [saved,   setSaved]   = useState(false);
  const [delBusy, setDelBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  useEffect(() => { setData(qData); }, [qData]);

  function onChange(k: string, v: unknown) { setData(d => ({ ...d, [k]: v })); }

  async function save() {
    setBusy(true);
    await onSave(kpi.id, quarter, data);
    setBusy(false); setSaved(true); setTimeout(() => setSaved(false), 2000);
  }

  async function doDelete() {
    setDelBusy(true);
    try {
      await onDelete(kpi.id, quarter);
      setData({});
      setConfirmDel(false);
    } catch (err) {
      alert(`Failed to clear data: ${(err as Error).message}`);
    } finally {
      setDelBusy(false);
    }
  }

  return (
    <div className="roblox-card overflow-hidden" style={{ borderColor: open ? `${kpi.color}44` : undefined }}>
      <button
        className="w-full flex items-center justify-between px-5 py-4 text-left"
        style={{ background: open ? `linear-gradient(135deg, ${kpi.color}10, transparent)` : undefined }}
        onClick={() => setOpen(o => !o)}
      >
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs font-black px-2 py-1 rounded border"
            style={{ color: kpi.color, borderColor: `${kpi.color}40`, background: `${kpi.color}12` }}>
            {kpi.code}
          </span>
          <span className="font-black text-sm text-foreground">{kpi.name}</span>
          <span className="text-xs text-muted-foreground font-bold">{kpi.weight}</span>
          {hasData && (
            <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">✓ Data Entered</span>
          )}
        </div>
        <div className="text-muted-foreground flex-shrink-0 ml-2">
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {open && (
        <div className="border-t border-border px-5 py-4 space-y-4">
          <KpiFields kpiId={kpi.id} quarter={quarter} data={data} onChange={onChange} />
          {kpi.id !== 5 && (
            <div className="flex items-center gap-3 flex-wrap">
              <button onClick={save} disabled={busy} className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm">
                <Save size={13} /> {busy ? "Saving…" : saved ? "✓ Saved!" : "Save KPI Data"}
              </button>
              {hasData && !confirmDel && (
                <button onClick={() => setConfirmDel(true)} className="roblox-btn roblox-btn-red flex items-center gap-2 text-sm">
                  🗑️ Clear Data
                </button>
              )}
              {confirmDel && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-destructive">Clear all data for this KPI this quarter?</span>
                  <button onClick={doDelete} disabled={delBusy} className="text-xs font-black text-destructive hover:underline">
                    {delBusy ? "Clearing…" : "Yes, clear"}
                  </button>
                  <button onClick={() => setConfirmDel(false)} className="text-xs font-black text-muted-foreground hover:underline">Cancel</button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, val }: { label: string; val: number }) {
  return (
    <div>
      <p className="text-[10px] text-muted-foreground/60 uppercase tracking-wider">{label}</p>
      <p className="text-sm font-bold text-foreground font-mono">{val}</p>
    </div>
  );
}

// ─── Dashboard helpers ────────────────────────────────────────────────────────
const HR_COLOR = "#10b981";

function scorePct(score: number | null) {
  if (score === null) return null;
  return parseFloat((score * 100).toFixed(2));
}

function healthTier(pct: number | null): { label: string; color: string; bg: string } {
  if (pct === null) return { label: "No Data",  color: "#94a3b8", bg: "#94a3b815" };
  if (pct >= 95)    return { label: "On Target", color: "#4ade80", bg: "#4ade8015" };
  if (pct >= 80)    return { label: "Healthy",   color: "#60a5fa", bg: "#60a5fa15" };
  if (pct >= 60)    return { label: "At Risk",   color: "#fb923c", bg: "#fb923c15" };
  return                   { label: "Critical",  color: "#f87171", bg: "#f8717115" };
}

function ScoreGauge({ pct, color, size = 80 }: { pct: number | null; color: string; size?: number }) {
  const radius   = (size - 12) / 2;
  const circ     = 2 * Math.PI * radius;
  const progress = pct !== null ? Math.min(pct, 100) / 100 : 0;
  const dash     = progress * circ;
  return (
    <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
      <circle cx={size/2} cy={size/2} r={radius} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={8} />
      <circle cx={size/2} cy={size/2} r={radius} fill="none"
        stroke={pct !== null ? color : "#94a3b8"} strokeWidth={8}
        strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
        style={{ transition: "stroke-dasharray 0.8s ease", filter: pct !== null ? `drop-shadow(0 0 6px ${color}88)` : "none" }} />
    </svg>
  );
}

function HRKpiCard({ kpiScore, quarter }: { kpiScore: KpiScore; quarter: number }) {
  const qKey   = `q${quarter}` as "q1" | "q2" | "q3" | "q4";
  const info   = KPI_INFO.find(k => k.id === kpiScore.id) ?? { code: `HR${kpiScore.id}`, color: "#6366f1" };
  const pct    = scorePct(kpiScore[qKey]);
  const tier   = healthTier(pct);
  const ytdPct = scorePct(kpiScore.ytdByQuarter[String(quarter)] ?? null);
  return (
    <div className="roblox-card p-4 flex flex-col gap-3 hover:border-primary/30 transition-all duration-200">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 mb-1">
            <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded border"
              style={{ color: info.color, borderColor: `${info.color}44`, background: `${info.color}12` }}>
              {info.code}
            </span>
            <span className="text-[10px] font-black px-1.5 py-0.5 rounded" style={{ color: tier.color, background: tier.bg }}>
              {tier.label}
            </span>
          </div>
          <p className="text-xs font-bold text-foreground leading-snug">{kpiScore.name}</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">Weight: {(kpiScore.weight * 100).toFixed(0)}%</p>
        </div>
        <div className="relative flex-shrink-0">
          <ScoreGauge pct={pct} color={info.color} size={64} />
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-xs font-black" style={{ color: pct !== null ? info.color : "#94a3b8" }}>
              {pct !== null ? `${pct}%` : "N/A"}
            </span>
          </div>
        </div>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-muted-foreground font-bold">Target</span>
          <span className="text-foreground font-bold truncate max-w-[140px] text-right">{kpiScore.target || "—"}</span>
        </div>
        {ytdPct !== null && (
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-muted-foreground font-bold">YTD Avg</span>
            <span className="font-bold" style={{ color: healthTier(ytdPct).color }}>{ytdPct}%</span>
          </div>
        )}
      </div>
      {pct !== null && (
        <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
          <div className="h-full rounded-full transition-all duration-700"
            style={{ width: `${Math.min(pct, 100)}%`, background: info.color, boxShadow: `0 0 8px ${info.color}66` }} />
        </div>
      )}
    </div>
  );
}

function HRSummaryBadge({ label, value, icon, color }: { label: string; value: string; icon: React.ReactNode; color: string }) {
  return (
    <div className="roblox-card px-4 py-3 flex items-center gap-3">
      <div className="w-9 h-9 rounded-xl flex items-center justify-center border flex-shrink-0"
        style={{ background: `${color}18`, borderColor: `${color}33`, color }}>
        {icon}
      </div>
      <div>
        <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{label}</div>
        <div className="text-lg font-black text-foreground">{value}</div>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
type PageTab = "dashboard" | "monthly" | "kpis" | "setup" | "timesheet";

export function HRKpiPage() {
  const now = new Date();
  const currentQ = Math.ceil((now.getMonth() + 1) / 3);
  const { user } = useAuth();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const canEdit = isSuperAdmin || user?.role === "MANAGER";

  const [year,    setYear]    = useState(now.getFullYear());
  const [quarter, setQuarter] = useState(currentQ);
  const [tab,     setTab]     = useState<PageTab>("dashboard");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adminResetBusy, setAdminResetBusy] = useState(false);

  const [setup,     setSetup]     = useState<SetupData>({ cohort_size: 0, leadership_count: 3, leadership_names: [], clients: [] });
  const [quarterly, setQuarterly] = useState<QuarterlyRow[]>([]);
  const [timesheet, setTimesheet] = useState<TimesheetRow[]>([]);
  const [monthly,   setMonthly]   = useState<MonthlyRow[]>([]);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupSaved, setSetupSaved] = useState(false);
  const [showImport,          setShowImport]          = useState(false);
  const [showQuarterlyImport, setShowQuarterlyImport] = useState(false);
  const [calcBusy,  setCalcBusy]  = useState<number | null>(null);
  const [calcMsg,   setCalcMsg]   = useState<{ q: number; ok: boolean; text: string } | null>(null);
  const [scorecard, setScorecard] = useState<ScorecardData | null>(null);

  // Track whether we've already auto-switched the quarter for the current year,
  // so a manual quarter selection is never overridden by a subsequent data reload.
  const autoSwitchedForYear = React.useRef<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [sRes, qRes, tRes, mRes, scRes] = await Promise.all([
        fetch(`${API}/api/hr-ops/setup?year=${year}`, { credentials: "include" }),
        fetch(`${API}/api/hr-ops/quarterly?year=${year}`, { credentials: "include" }),
        fetch(`${API}/api/hr-ops/timesheet?year=${year}`, { credentials: "include" }),
        fetch(`${API}/api/hr-ops/monthly?year=${year}`, { credentials: "include" }),
        fetch(`${API}/api/hr-ops/scorecard?year=${year}`, { credentials: "include" }),
      ]);
      if (sRes.status === 403 || sRes.status === 401) {
        setLoadError("You don't have access to HR KPI data. This page is restricted to HR department managers and administrators.");
        return;
      }
      if (!sRes.ok) {
        setLoadError("Failed to load HR KPI data. Please try refreshing the page.");
        return;
      }
      if (sRes.ok) setSetup(await sRes.json());
      if (qRes.ok) setQuarterly(await qRes.json());
      if (tRes.ok) setTimesheet(await tRes.json());
      if (mRes.ok) setMonthly(await mRes.json());
      if (scRes.ok) setScorecard(await scRes.json());
    } catch {
      setLoadError("Network error — unable to reach the server. Please check your connection and try again.");
    } finally { setLoading(false); }
  }, [year]);

  useEffect(() => { load(); }, [load]);

  // After data loads, if the selected quarter has no data but other quarters do,
  // auto-switch to the latest quarter that has data (only once per year).
  useEffect(() => {
    if (loading) return;
    if (autoSwitchedForYear.current === year) return;

    // Prefer scorecard.hasData (server-computed) — fall back to raw quarterly rows
    const hasDataMap = scorecard?.hasData as Record<string, boolean> | undefined;
    const quartersWithData = hasDataMap
      ? ([1, 2, 3, 4] as const).filter(q => hasDataMap[`q${q}`])
      : quarterly.map(r => Number(r.quarter)).filter((v, i, a) => a.indexOf(v) === i);

    if (quartersWithData.length === 0) return;

    autoSwitchedForYear.current = year;

    const qKey = `q${quarter}` as "q1" | "q2" | "q3" | "q4";
    const currentHasData = hasDataMap ? (hasDataMap[qKey] ?? false) : quarterly.some(r => Number(r.quarter) === quarter);
    if (!currentHasData) {
      const latestQ = Math.max(...quartersWithData) as 1 | 2 | 3 | 4;
      setQuarter(latestQ);
    }
  }, [loading, scorecard, quarterly, year, quarter]);

  function getQData(kpiId: number) {
    const row = quarterly.find(r => r.kpi_id === kpiId && r.quarter === quarter);
    return (row?.data as Record<string, unknown>) ?? {};
  }

  async function saveKpi(kpiId: number, qtr: number, data: Record<string, unknown>) {
    await fetch(`${API}/api/hr-ops/quarterly`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ year, quarter: qtr, kpi_id: kpiId, data }),
    });
    await load();
  }

  async function deleteKpi(kpiId: number, qtr: number) {
    const res = await fetch(`${API}/api/hr-ops/quarterly`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ year, quarter: qtr, kpi_id: kpiId }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({})) as { message?: string };
      throw new Error(body.message ?? `Server error ${res.status}`);
    }
    // Update state in-place so the accordion stays open and fields reset immediately
    setQuarterly(prev => prev.filter(r => !(r.kpi_id === kpiId && r.quarter === qtr)));
  }

  async function runCalculateQuarter(q: number, silent = false): Promise<boolean> {
    if (!silent) { setCalcBusy(q); setCalcMsg(null); }
    try {
      const res = await fetch(`${API}/api/hr-ops/monthly/calculate-quarter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ year, quarter: q }),
      });
      const d = await res.json();
      if (!res.ok) {
        setCalcMsg({ q, ok: false, text: d.message ?? "Failed to calculate" });
        return false;
      }
      const s = d.summary;
      setCalcMsg({
        q, ok: true,
        text: `Q${q} updated — cohort: ${s.cohort_size}, voluntary resignations: ${s.voluntary_resignations}, total resignations: ${s.total_resignations}. KPI Data Entry and Setup reflect the new values.`,
      });
      return true;
    } finally { if (!silent) setCalcBusy(null); }
  }

  async function handleImportSaved(savedMonth: number) {
    setShowImport(false);
    await load();
    const q = Math.ceil(savedMonth / 3);
    const ok = await runCalculateQuarter(q, true);
    if (ok) { await load(); }
  }

  async function handleQuarterlyImportSaved(savedQuarter: number) {
    setShowQuarterlyImport(false);
    setQuarter(savedQuarter as 1|2|3|4);
    await load();
  }

  async function calculateQuarter(q: number) {
    setCalcBusy(q);
    setCalcMsg(null);
    const ok = await runCalculateQuarter(q);
    if (ok) await load();
    setCalcBusy(null);
  }

  async function deleteMonth(month: number) {
    await fetch(`${API}/api/hr-ops/monthly`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ year, month }),
    });
    await load();
  }

  async function saveSetup() {
    setSetupBusy(true);
    try {
      await fetch(`${API}/api/hr-ops/setup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ year, ...setup }),
      });
      setSetupSaved(true); setTimeout(() => setSetupSaved(false), 2000);
    } finally { setSetupBusy(false); }
  }

  async function adminResetAll() {
    if (!window.confirm("⚠️ This will permanently delete ALL HR KPI data (all years, all quarters, all timesheets, and setup). This cannot be undone. Are you sure?")) return;
    if (!window.confirm("Final confirmation: delete ALL HR KPI data from the database?")) return;
    setAdminResetBusy(true);
    try {
      const res = await fetch(`${API}/api/hr-ops/admin-reset-all`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ confirm: "DELETE_ALL_HR_KPI_DATA" }),
      });
      const data = await res.json();
      if (res.ok) {
        alert(`✅ Cleared: ${data.deleted.quarterly} quarterly, ${data.deleted.monthly} monthly, ${data.deleted.timesheet} timesheet, ${data.deleted.setup} setup rows.`);
        await load();
      } else {
        alert("❌ Reset failed: " + (data.message ?? "Unknown error"));
      }
    } catch (err) {
      alert("❌ Network error during reset");
    } finally {
      setAdminResetBusy(false);
    }
  }

  const pageTabs: { id: PageTab; label: string; emoji: string }[] = [
    { id: "dashboard",  label: "Dashboard",        emoji: "🏠" },
    { id: "monthly",    label: "Monthly Uploads",  emoji: "📅" },
    { id: "kpis",       label: "KPI Data Entry",   emoji: "📊" },
    { id: "setup",      label: "Setup",            emoji: "⚙️" },
    { id: "timesheet",  label: "Timesheets (HR5)",  emoji: "📄" },
  ];

  return (
    <div className="space-y-5 pb-12">
      {showImport && (
        <HRKpiImportModal
          year={year}
          onClose={() => setShowImport(false)}
          onSaved={handleImportSaved}
        />
      )}
      {showQuarterlyImport && (
        <HRKpiQuarterlyImportModal
          year={year}
          onClose={() => setShowQuarterlyImport(false)}
          onSaved={handleQuarterlyImportSaved}
        />
      )}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground"><span className="text-primary">HR</span> KPIs</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Data entry for all 7 HR Operations KPIs · {year}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select value={year} onChange={e => setYear(Number(e.target.value))} className="rpg-input text-sm py-1.5 px-3 pr-8">
            {[2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          {[1, 2, 3, 4].map(q => (
            <button key={q} onClick={() => setQuarter(q)} className={cn(
              "px-4 py-1.5 rounded-lg text-sm font-bold border transition-all",
              quarter === q ? "bg-primary/20 text-primary border-primary/40" : "bg-card text-muted-foreground border-border hover:border-primary/30"
            )}>Q{q}</button>
          ))}
          {canEdit && (
            <button
              onClick={() => setShowQuarterlyImport(true)}
              className="flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-bold border transition-all bg-primary/10 text-primary border-primary/40 hover:bg-primary/20"
            >
              <FileUp className="w-3.5 h-3.5" /> Import KPI Tracker
            </button>
          )}
          {canEdit && (
            <button
              onClick={() => setShowImport(true)}
              className="flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-bold border transition-all bg-card text-muted-foreground border-border hover:border-primary/30 hover:text-foreground"
            >
              <FileUp className="w-3.5 h-3.5" /> Monthly HC Report
            </button>
          )}
          {isSuperAdmin && (
            <button
              onClick={adminResetAll}
              disabled={adminResetBusy}
              className="flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-bold border transition-all bg-destructive/10 text-destructive border-destructive/40 hover:bg-destructive/20"
            >
              <Trash2 className="w-3.5 h-3.5" /> {adminResetBusy ? "Clearing…" : "Clear All Data"}
            </button>
          )}
        </div>
      </div>

      {/* Info banner */}
      <div className="roblox-card px-4 py-3 flex items-start gap-2.5 border-blue-500/30 bg-blue-500/5">
        <Info className="w-4 h-4 text-blue-400 flex-shrink-0 mt-0.5" />
        <p className="text-xs text-blue-300/80 leading-relaxed">
          {tab === "dashboard"
            ? <>Live scorecard for <strong>Q{quarter} {year}</strong>. Scores are calculated automatically from uploaded data. Use the quarter buttons above to switch periods.</>
            : tab === "monthly"
              ? <><strong>Import KPI Tracker</strong> uploads the whole quarter at once (HR1, HR5, HR7 + cohort). <strong>Monthly HC Report</strong> imports a single month and auto-calculates HR1 & HR3 from individual Termination/New Hire sheets.</>
              : tab === "kpis"
                ? <>Enter or review KPI data for <strong>Q{quarter} {year}</strong>. HR1 and HR3 are auto-filled from monthly uploads. Scores recalculate automatically after saving.</>
                : tab === "setup"
                  ? <>Cohort size and leadership count are set once per year. <strong>Cohort size is auto-filled from your first monthly upload</strong> for each quarter. You can override it here.</>
                  : <>Enter monthly timesheet data per client. <strong>Due</strong> = total expected. <strong>On Time</strong> = submitted by 3rd of month. <strong>No Errors</strong> = no Finance corrections. HR5 = (On Time/Due)×0.7 + (No Errors/Due)×0.3.</>
          }
        </p>
      </div>

      {/* Tab strip */}
      <div className="flex gap-1 p-1 bg-card border border-border rounded-2xl w-fit">
        {pageTabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all",
            tab === t.id ? "bg-primary/20 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground hover:bg-white/[0.04]"
          )}><span>{t.emoji}</span>{t.label}</button>
        ))}
      </div>

      {loadError ? (
        <div className="roblox-card px-5 py-8 flex flex-col items-center gap-3 border-destructive/30 bg-destructive/5 text-center">
          <Info className="w-8 h-8 text-destructive/70" />
          <p className="text-sm font-bold text-destructive">{loadError}</p>
        </div>
      ) : loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
      ) : (
        <>
          {/* ── Dashboard ── */}
          {tab === "dashboard" && (() => {
            const qKey        = `q${quarter}` as "q1" | "q2" | "q3" | "q4";
            const weightedTotal = scorecard?.weightedTotals[qKey] ?? null;
            const ytdTotal      = scorecard?.ytdTotal ?? null;
            const hasQData      = (scorecard?.hasData as Record<string, boolean> | undefined)?.[qKey] ?? false;
            const totalPct      = weightedTotal !== null ? Math.round(weightedTotal * 100) : null;
            const overallTier   = healthTier(totalPct);
            const kpisWithData  = scorecard?.kpiScores.filter(k => k[qKey] !== null).length ?? 0;
            return (
              <div className="space-y-6">
                {/* Overall score banner */}
                <div className="roblox-card px-6 py-5"
                  style={{ borderColor: `${overallTier.color}44`, background: `linear-gradient(135deg, ${overallTier.color}08, transparent)` }}>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <div className="flex-1">
                      <div className="text-[11px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                        Overall HR Score — Q{quarter} {year}
                      </div>
                      <div className="flex items-baseline gap-3">
                        <span className="text-5xl font-black" style={{ color: overallTier.color }}>
                          {totalPct !== null ? `${totalPct}%` : "—"}
                        </span>
                        <span className="text-lg font-black px-3 py-1 rounded-full"
                          style={{ color: overallTier.color, background: overallTier.bg }}>
                          {overallTier.label}
                        </span>
                      </div>
                      <div className="mt-3 h-3 rounded-full bg-white/5 overflow-hidden border border-white/10 max-w-sm">
                        <div className="h-full rounded-full transition-all duration-700"
                          style={{
                            width: `${totalPct !== null ? Math.min(totalPct, 100) : 0}%`,
                            background: `linear-gradient(90deg, ${overallTier.color}88, ${overallTier.color})`,
                            boxShadow: `0 0 10px ${overallTier.color}55`,
                          }} />
                      </div>
                    </div>
                    <div className="flex gap-4 flex-wrap text-center">
                      {[
                        { label: "KPIs with Data", val: `${kpisWithData}/7`,                                                                    icon: <CheckCircle className="w-4 h-4" />, color: "#4ade80"  },
                        { label: "Cohort Size",    val: setup.cohort_size ? String(setup.cohort_size) : "—",                                    icon: <Users className="w-4 h-4" />,       color: "#60a5fa"  },
                        { label: "YTD Score",      val: ytdTotal !== null ? `${Math.round(ytdTotal * 100)}%` : "—",                             icon: <TrendingUp className="w-4 h-4" />,  color: HR_COLOR   },
                      ].map(({ label, val, icon, color }) => (
                        <div key={label} className="flex flex-col items-center gap-1">
                          <div className="w-10 h-10 rounded-xl flex items-center justify-center border"
                            style={{ background: `${color}18`, borderColor: `${color}33`, color }}>{icon}</div>
                          <div className="text-lg font-black text-foreground">{val}</div>
                          <div className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">{label}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Summary row */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <HRSummaryBadge label="Cohort Size"   value={setup.cohort_size ? String(setup.cohort_size) : "—"}                         icon={<Users className="w-4 h-4" />}          color="#6366f1" />
                  <HRSummaryBadge label="YTD Score"     value={ytdTotal !== null ? `${Math.round(ytdTotal * 100)}%` : "—"}                   icon={<TrendingUp className="w-4 h-4" />}      color="#10b981" />
                  <HRSummaryBadge label="Quarter"       value={`Q${quarter} / ${year}`}                                                      icon={<Clock className="w-4 h-4" />}           color="#f59e0b" />
                  <HRSummaryBadge label="KPI Framework" value="7 KPIs"                                                                        icon={<AlertTriangle className="w-4 h-4" />}   color="#f97316" />
                </div>

                {/* No-data banner */}
                {!hasQData && (
                  <div className="roblox-card px-6 py-5 border-dashed" style={{ borderColor: `${HR_COLOR}55`, background: `${HR_COLOR}08` }}>
                    <div className="flex items-start gap-4">
                      <div className="text-2xl flex-shrink-0">📂</div>
                      <div>
                        <p className="font-black text-sm text-foreground">No data entered for Q{quarter} {year}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          Enter the {["January–March", "April–June", "July–September", "October–December"][quarter - 1]} monthly data to calculate Q{quarter} scores.
                        </p>
                        <button onClick={() => setTab("monthly")} className="roblox-btn roblox-btn-blue text-xs py-1.5 px-3 mt-3"
                          style={{ background: HR_COLOR, border: `1px solid ${HR_COLOR}` }}>
                          Upload Monthly Data →
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* KPI grid */}
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {(scorecard?.kpiScores ?? KPI_INFO.map((k, i) => ({
                    id: k.id, name: k.name,
                    weight: [0.30, 0.15, 0.10, 0.10, 0.10, 0.10, 0.15][i],
                    target: "", targetRate: 1,
                    q1: null, q2: null, q3: null, q4: null, ytd: null, ytdByQuarter: {},
                  } as KpiScore))).map(kpi => (
                    <HRKpiCard key={kpi.id} kpiScore={kpi} quarter={quarter} />
                  ))}
                </div>

                {/* KPI framework table */}
                <div className="roblox-card overflow-hidden">
                  <div className="px-5 py-3 border-b border-border bg-white/[0.02] flex items-center justify-between">
                    <span className="font-black text-sm text-foreground">HR KPI Framework — Weights & Targets</span>
                    <button onClick={() => setTab("kpis")} className="text-xs font-bold hover:underline" style={{ color: HR_COLOR }}>Enter Data →</button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead><tr className="border-b border-border">
                        <th className="text-left px-4 py-2.5 text-muted-foreground font-bold">Code</th>
                        <th className="text-left px-3 py-2.5 text-muted-foreground font-bold">KPI Name</th>
                        <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Weight</th>
                        <th className="text-left px-3 py-2.5 text-muted-foreground font-bold">Standard Target</th>
                        <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Frequency</th>
                      </tr></thead>
                      <tbody>
                        {[
                          { code: "HR1", name: "Existing Employee Retention",             weight: "30%", target: "Q1≥97% / Q2≥95% / Q3≥92% / Q4≥90%",        freq: "Monthly → Quarterly" },
                          { code: "HR2", name: "New Employee Retention (Post-Probation)", weight: "15%", target: "Q2≥95% / Q3≥92% / Q4≥90%",                  freq: "Quarterly"           },
                          { code: "HR3", name: "Resignation Notification SLA (2hr)",      weight: "10%", target: "100% notified within 2 hours",               freq: "Per event"           },
                          { code: "HR4", name: "Leadership Retention",                    weight: "10%", target: "100% retained",                              freq: "Quarterly"           },
                          { code: "HR5", name: "Timesheet Submission to Finance",         weight: "10%", target: "100% on-time + accurate",                    freq: "Monthly"             },
                          { code: "HR6", name: "Employee Engagement Survey",              weight: "10%", target: "≥70% response + deployed + action plan",     freq: "Quarterly"           },
                          { code: "HR7", name: "HR Process Doc & Audit Compliance",       weight: "15%", target: "Q1:5 docs / Q2-Q4:9 docs + Effective audit", freq: "Quarterly + Annual"  },
                        ].map((row, i) => (
                          <tr key={row.code} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                            <td className="px-4 py-2.5">
                              <span className="font-black font-mono" style={{ color: KPI_INFO.find(k => k.code === row.code)?.color ?? HR_COLOR }}>{row.code}</span>
                            </td>
                            <td className="px-3 py-2.5 text-foreground font-medium">{row.name}</td>
                            <td className="px-3 py-2.5 text-center font-black" style={{ color: HR_COLOR }}>{row.weight}</td>
                            <td className="px-3 py-2.5 text-muted-foreground">{row.target}</td>
                            <td className="px-3 py-2.5 text-center text-muted-foreground">{row.freq}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* ── Monthly Uploads ── */}
          {tab === "monthly" && (
            <div className="space-y-4">
              {calcMsg && (
                <div className={cn(
                  "flex items-start gap-2 px-4 py-3 rounded-xl border text-sm",
                  calcMsg.ok
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                    : "bg-destructive/10 border-destructive/30 text-destructive"
                )}>
                  {calcMsg.ok ? <CheckCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /> : <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />}
                  <p>{calcMsg.text}</p>
                </div>
              )}
              {[1, 2, 3, 4].map(q => {
                const qMonths = [(q - 1) * 3 + 1, (q - 1) * 3 + 2, (q - 1) * 3 + 3];
                const qRows   = monthly.filter(m => qMonths.includes(m.month));
                const hasData = qRows.length > 0;
                return (
                  <div key={q} className="roblox-card overflow-hidden">
                    {/* Quarter header */}
                    <div className="flex items-center justify-between px-5 py-3 border-b border-border bg-white/[0.03]">
                      <div className="flex items-center gap-3">
                        <span className="font-black text-sm text-foreground">Q{q} {year}</span>
                        <span className="text-xs text-muted-foreground">
                          {MONTHS[qMonths[0]]}–{MONTHS[qMonths[2]]}
                        </span>
                        {hasData && (
                          <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            {qRows.length}/3 months uploaded
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => calculateQuarter(q)}
                        disabled={!hasData || calcBusy === q}
                        className={cn(
                          "flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all",
                          hasData && calcBusy !== q
                            ? "bg-primary/15 text-primary border-primary/40 hover:bg-primary/25"
                            : "text-muted-foreground border-border opacity-40 cursor-not-allowed"
                        )}
                        title="Re-aggregate monthly data into quarterly KPI values"
                      >
                        {calcBusy === q
                          ? <Loader2 className="w-3 h-3 animate-spin" />
                          : <Calculator className="w-3 h-3" />}
                        Recalculate Q{q}
                      </button>
                    </div>

                    {/* Month rows */}
                    <div className="divide-y divide-border/40">
                      {qMonths.map(m => {
                        const row = monthly.find(r => r.month === m);
                        return (
                          <div key={m} className="flex items-center gap-4 px-5 py-3">
                            <div className="w-10 text-center">
                              <span className={cn(
                                "text-xs font-black",
                                row ? "text-foreground" : "text-muted-foreground/30"
                              )}>{MONTHS[m]}</span>
                            </div>
                            {row ? (
                              <>
                                <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-0.5">
                                  <Stat label="Cohort Start" val={row.cohort_start} />
                                  <Stat label="Vol. Resignations" val={row.voluntary_resignations} />
                                  <Stat label="Resignations" val={row.resignations} />
                                  <Stat label="New Hires" val={row.new_hires} />
                                </div>
                                <div className="flex items-center gap-2 flex-shrink-0">
                                  <span className="text-[10px] text-muted-foreground/50 truncate max-w-[100px] hidden md:block">{row.file_name}</span>
                                  <button
                                    onClick={() => deleteMonth(m)}
                                    className="text-muted-foreground/40 hover:text-destructive p-1 rounded transition-colors"
                                    title="Remove this month"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            ) : (
                              <div className="flex-1 flex items-center gap-3">
                                <span className="text-xs text-muted-foreground/40">No data uploaded</span>
                                <button
                                  onClick={() => setShowImport(true)}
                                  className="text-[10px] font-bold text-primary/60 hover:text-primary underline underline-offset-2 transition-colors"
                                >
                                  Upload {MONTHS[m]}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* ── KPI Data Entry ── */}
          {tab === "kpis" && (
            <div className="space-y-3">
              {KPI_INFO.map(kpi => (
                <KpiAccordion
                  key={kpi.id} kpi={kpi} quarter={quarter}
                  qData={getQData(kpi.id)}
                  hasData={!!quarterly.find(r => r.kpi_id === kpi.id && r.quarter === quarter)}
                  onSave={saveKpi}
                  onDelete={deleteKpi}
                />
              ))}
            </div>
          )}

          {/* ── Setup ── */}
          {tab === "setup" && (
            <div className="roblox-card p-5 space-y-5 max-w-xl">
              <h2 className="font-black text-base text-foreground">Year Setup — {year}</h2>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Opening Cohort Size</label>
                  <input type="number" min={0} className="rpg-input text-sm w-full"
                    value={setup.cohort_size || ""}
                    onChange={e => setSetup(s => ({ ...s, cohort_size: Number(e.target.value) || 0 }))} />
                  <p className="text-[10px] text-muted-foreground mt-1">Total employees at start of year (used for HR1)</p>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Leadership Count</label>
                  <input type="number" min={0} className="rpg-input text-sm w-full"
                    value={setup.leadership_count || ""}
                    onChange={e => setSetup(s => ({ ...s, leadership_count: Number(e.target.value) || 0 }))} />
                  <p className="text-[10px] text-muted-foreground mt-1">Number of named critical leaders (HR4 denominator)</p>
                </div>
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Leadership Names (one per line)</label>
                <textarea className="rpg-input text-sm w-full min-h-[80px] resize-none"
                  value={(setup.leadership_names ?? []).join("\n")}
                  onChange={e => setSetup(s => ({ ...s, leadership_names: e.target.value.split("\n").map(l => l.trim()).filter(Boolean) }))}
                  placeholder="e.g. Ahmad Al-Rashid" />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Active Clients (one per line)</label>
                <textarea className="rpg-input text-sm w-full min-h-[80px] resize-none"
                  value={(setup.clients ?? []).join("\n")}
                  onChange={e => setSetup(s => ({ ...s, clients: e.target.value.split("\n").map(l => l.trim()).filter(Boolean) }))}
                  placeholder="e.g. Client A" />
                <p className="text-[10px] text-muted-foreground mt-1">Used to pre-populate timesheet rows for HR5.</p>
              </div>
              <button onClick={saveSetup} disabled={setupBusy} className="roblox-btn roblox-btn-blue flex items-center gap-2">
                <Save size={14} /> {setupBusy ? "Saving…" : setupSaved ? "✓ Saved!" : "Save Setup"}
              </button>
            </div>
          )}

          {/* ── Timesheet ── */}
          {tab === "timesheet" && (
            <TimesheetSection year={year} clients={setup.clients ?? []} timesheet={timesheet} onRefresh={load} />
          )}
        </>
      )}
    </div>
  );
}
