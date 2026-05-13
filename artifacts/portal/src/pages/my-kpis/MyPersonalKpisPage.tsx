import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { Loader2, Edit2, Trash2, Save, X, TrendingUp, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

// ─── Types ────────────────────────────────────────────────────────────────────
interface EmployeeKpi {
  id: number;
  user_id: number;
  username: string;
  email: string;
  avatar_emoji: string;
  department_name: string | null;
  title: string;
  category: string;
  unit: string;
  target: number;
  actual: number | null;
  weight: number;
  period: "weekly" | "monthly" | "quarterly";
  year: number;
  period_number: number;
  notes: string;
  status: "ON_TRACK" | "AT_RISK" | "ACHIEVED" | "MISSED" | "NA";
  created_at: string;
}

const CATEGORIES = ["Recruitment", "Training", "Compliance", "Performance", "Operations", "HR Process", "Client Services", "Administration", "Competency", "Other"];
const UNITS      = ["%", "Score (0-10)", "Days", "Hours", "Count", "Rating (1-5)", "Score (0-100)", "JOD", "Number"];
const PERIODS    = [
  { value: "weekly",    label: "Weekly" },
  { value: "monthly",   label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
];
const STATUSES: Record<string, { label: string; color: string; bg: string; border: string }> = {
  ON_TRACK: { label: "On Track",  color: "#60a5fa", bg: "#60a5fa15", border: "#60a5fa40" },
  AT_RISK:  { label: "At Risk",   color: "#fb923c", bg: "#fb923c15", border: "#fb923c40" },
  ACHIEVED: { label: "Achieved",  color: "#4ade80", bg: "#4ade8015", border: "#4ade8040" },
  MISSED:   { label: "Missed",    color: "#f87171", bg: "#f8717115", border: "#f8717140" },
  NA:       { label: "N/A",       color: "#94a3b8", bg: "#94a3b815", border: "#94a3b840" },
};

const PERIOD_NAMES: Record<string, (n: number) => string> = {
  weekly:    n => `Week ${n}`,
  monthly:   n => ["","Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][n] ?? `Month ${n}`,
  quarterly: n => `Q${n}`,
};

function achievement(kpi: EmployeeKpi): number | null {
  if (kpi.status === "NA" || kpi.actual === null || kpi.actual === undefined) return null;
  if (!kpi.target || kpi.target === 0) return null;
  return Math.round((Number(kpi.actual) / Number(kpi.target)) * 100);
}

function weightedScore(kpis: EmployeeKpi[]): number | null {
  const valid = kpis.filter(k => k.status !== "NA" && k.actual !== null && k.target > 0);
  if (!valid.length) return null;
  const totalWeight = valid.reduce((s, k) => s + Number(k.weight), 0);
  if (!totalWeight) return null;
  const weighted = valid.reduce((s, k) => {
    const pct = Math.round((Number(k.actual!) / Number(k.target)) * 100);
    return s + pct * Number(k.weight);
  }, 0);
  return Math.round(weighted / totalWeight);
}

// ─── KPI Add/Edit Modal ───────────────────────────────────────────────────────
interface KpiFormData {
  title: string; category: string; unit: string; target: string; actual: string;
  weight: string; period: string; year: string; period_number: string; notes: string; status: string;
}

function KpiModal({ kpi, defaultPeriod, defaultYear, defaultPNum, onClose, onSaved }: {
  kpi?: EmployeeKpi; defaultPeriod: string; defaultYear: number; defaultPNum: number;
  onClose: () => void; onSaved: () => void;
}) {
  const isNew = !kpi;
  const [form, setForm] = useState<KpiFormData>({
    title:         kpi?.title ?? "",
    category:      kpi?.category ?? "Performance",
    unit:          kpi?.unit ?? "%",
    target:        kpi?.target !== undefined ? String(kpi.target) : "100",
    actual:        kpi?.actual !== null && kpi?.actual !== undefined ? String(kpi.actual) : "",
    weight:        kpi?.weight !== undefined ? String(kpi.weight) : "0",
    period:        kpi?.period ?? defaultPeriod,
    year:          kpi?.year !== undefined ? String(kpi.year) : String(defaultYear),
    period_number: kpi?.period_number !== undefined ? String(kpi.period_number) : String(defaultPNum),
    notes:         kpi?.notes ?? "",
    status:        kpi?.status ?? "ON_TRACK",
  });
  const [busy, setBusy]   = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof KpiFormData, v: string) => setForm(f => ({ ...f, [k]: v }));

  function autoStatus() {
    const a = Number(form.actual); const t = Number(form.target);
    if (!form.actual || !t) return;
    const pct = (a / t) * 100;
    if (pct >= 100) set("status", "ACHIEVED");
    else if (pct >= 85) set("status", "ON_TRACK");
    else if (pct >= 70) set("status", "AT_RISK");
    else set("status", "MISSED");
  }

  const maxPNum = form.period === "weekly" ? 52 : form.period === "monthly" ? 12 : 4;

  async function submit() {
    if (!form.title.trim()) return setError("KPI title is required");
    setBusy(true); setError("");
    try {
      const body = {
        title: form.title.trim(), category: form.category, unit: form.unit,
        target: Number(form.target), actual: form.actual !== "" ? Number(form.actual) : null,
        weight: Number(form.weight), period: form.period, year: Number(form.year),
        period_number: Number(form.period_number), notes: form.notes, status: form.status,
      };
      const url    = isNew ? `${API}/api/employee-kpis` : `${API}/api/employee-kpis/${kpi!.id}`;
      const method = isNew ? "POST" : "PATCH";
      const res = await fetch(url, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) { const d = await res.json(); setError(d.message ?? "Failed"); return; }
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-lg z-10 flex flex-col max-h-[90vh] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <h2 className="font-black text-base">{isNew ? "🎯 Add KPI" : "✏️ Edit KPI"}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto flex-1 p-5 space-y-4">
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">KPI Title *</label>
            <input className="rpg-input text-sm w-full" value={form.title}
              onChange={e => set("title", e.target.value)} placeholder="e.g. Client Satisfaction Score" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Category</label>
              <select className="rpg-input text-sm w-full" value={form.category} onChange={e => set("category", e.target.value)}>
                {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Unit</label>
              <select className="rpg-input text-sm w-full" value={form.unit} onChange={e => set("unit", e.target.value)}>
                {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Period</label>
              <select className="rpg-input text-sm w-full" value={form.period}
                onChange={e => { set("period", e.target.value); set("period_number", "1"); }}>
                {PERIODS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Year</label>
              <input className="rpg-input text-sm w-full" type="number" min={2024} max={2030}
                value={form.year} onChange={e => set("year", e.target.value)} />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">
                {form.period === "weekly" ? "Week #" : form.period === "monthly" ? "Month" : "Quarter"}
              </label>
              <select className="rpg-input text-sm w-full" value={form.period_number} onChange={e => set("period_number", e.target.value)}>
                {Array.from({ length: maxPNum }, (_, i) => i + 1).map(n => (
                  <option key={n} value={n}>{PERIOD_NAMES[form.period]?.(n) ?? n}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Target</label>
              <input className="rpg-input text-sm w-full" type="number" min={0} value={form.target}
                onChange={e => set("target", e.target.value)} />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Actual</label>
              <input className="rpg-input text-sm w-full" type="number" min={0} value={form.actual}
                placeholder="Leave blank" onChange={e => set("actual", e.target.value)} onBlur={autoStatus} />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Weight %</label>
              <input className="rpg-input text-sm w-full" type="number" min={0} max={100} value={form.weight}
                onChange={e => set("weight", e.target.value)} />
            </div>
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Status</label>
            <div className="flex flex-wrap gap-2">
              {Object.entries(STATUSES).map(([key, s]) => (
                <button key={key} type="button" onClick={() => set("status", key)}
                  className={cn("text-[10px] font-black px-3 py-1.5 rounded-full border transition-all",
                    form.status === key ? "opacity-100 scale-105" : "opacity-50 hover:opacity-80")}
                  style={form.status === key
                    ? { color: s.color, background: s.bg, borderColor: s.border }
                    : { color: "#94a3b8", borderColor: "#334155", background: "transparent" }}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Notes</label>
            <textarea className="rpg-input text-sm w-full min-h-[50px] resize-none" value={form.notes}
              onChange={e => set("notes", e.target.value)} placeholder="Any context or actions…" />
          </div>
          {error && (
            <div className="flex items-center gap-2 text-destructive text-sm font-bold bg-destructive/10 rounded-xl px-3 py-2">
              <AlertTriangle className="w-4 h-4" /> {error}
            </div>
          )}
        </div>
        <div className="flex gap-3 px-5 py-4 border-t border-border flex-shrink-0">
          <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue flex-1 flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Saving…" : isNew ? "Add KPI" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Delete Confirm ───────────────────────────────────────────────────────────
function ConfirmDelete({ label, onClose, onConfirm }: { label: string; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-sm z-10 p-6 text-center">
        <div className="text-4xl mb-3">⚠️</div>
        <h2 className="font-black text-lg mb-2">Delete KPI?</h2>
        <p className="text-sm text-muted-foreground mb-5">Remove <strong className="text-foreground">"{label}"</strong>? Cannot be undone.</p>
        <div className="flex gap-3">
          <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
          <button disabled={busy} className="roblox-btn roblox-btn-red flex-1"
            onClick={async () => { setBusy(true); await onConfirm(); setBusy(false); }}>
            {busy ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Score Gauge ──────────────────────────────────────────────────────────────
function ScoreGauge({ score, color, size = 110 }: { score: number | null; color: string; size?: number }) {
  const radius   = (size - 14) / 2;
  const circ     = 2 * Math.PI * radius;
  const progress = score !== null ? Math.min(score, 150) / 150 : 0;
  const dash     = progress * circ;
  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size/2} cy={size/2} r={radius} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={10} />
        <circle cx={size/2} cy={size/2} r={radius} fill="none"
          stroke={score !== null ? color : "#94a3b8"} strokeWidth={10}
          strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
          style={{ transition: "stroke-dasharray 0.8s ease", filter: score !== null ? `drop-shadow(0 0 8px ${color}88)` : "none" }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-black leading-none" style={{ color: score !== null ? color : "#94a3b8" }}>
          {score !== null ? `${score}%` : "—"}
        </span>
        <span className="text-[9px] font-bold text-muted-foreground mt-0.5">Weighted</span>
      </div>
    </div>
  );
}

// ─── KPI Card ─────────────────────────────────────────────────────────────────
function KpiCard({ kpi, color, onEdit, onDelete, isEmployee }: {
  kpi: EmployeeKpi; color: string; onEdit: () => void; onDelete: () => void; isEmployee: boolean;
}) {
  const s     = STATUSES[kpi.status] ?? STATUSES.NA;
  const ach   = achievement(kpi);
  const pct   = ach !== null ? Math.min(ach, 100) : null;
  return (
    <div className="roblox-card p-4 flex flex-col gap-3 hover:border-primary/20 transition-all duration-200 group">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-1 flex-wrap">
            <span className="text-[9px] font-black px-2 py-0.5 rounded-full border"
              style={{ color: s.color, background: s.bg, borderColor: s.border }}>{s.label}</span>
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-border text-muted-foreground">{kpi.category}</span>
          </div>
          <p className="text-sm font-black text-foreground leading-snug truncate" title={kpi.title}>{kpi.title}</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">
            Weight: <span className="font-bold text-foreground">{Number(kpi.weight)}%</span>
            {kpi.notes && <span className="ml-2 truncate inline-block max-w-[120px]">{kpi.notes}</span>}
          </p>
        </div>
        {!isEmployee && (
          <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
            <button onClick={onEdit}
              className="w-6 h-6 rounded bg-white/10 hover:bg-primary/20 flex items-center justify-center text-muted-foreground hover:text-primary">
              <Edit2 className="w-3 h-3" />
            </button>
            <button onClick={onDelete}
              className="w-6 h-6 rounded bg-white/10 hover:bg-destructive/20 flex items-center justify-center text-muted-foreground hover:text-destructive">
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-muted-foreground font-bold">Target</span>
          <span className="font-mono text-foreground font-black">{Number(kpi.target).toLocaleString()} <span className="text-muted-foreground">{kpi.unit}</span></span>
        </div>
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-muted-foreground font-bold">Actual</span>
          <span className="font-mono font-black" style={{ color: pct !== null ? s.color : "#94a3b8" }}>
            {kpi.actual !== null && kpi.actual !== undefined
              ? <>{Number(kpi.actual).toLocaleString()} <span className="text-muted-foreground">{kpi.unit}</span></>
              : "—"}
          </span>
        </div>
        {pct !== null && (
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-muted-foreground font-bold">Achievement</span>
            <span className="font-black" style={{ color: s.color }}>{ach}%</span>
          </div>
        )}
      </div>

      <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
        <div className="h-full rounded-full transition-all duration-700"
          style={{ width: `${pct ?? 0}%`, background: pct !== null ? s.color : "transparent", boxShadow: pct !== null && pct > 0 ? `0 0 6px ${s.color}66` : "none" }} />
      </div>
    </div>
  );
}

// ─── Dept KPI snapshot types ──────────────────────────────────────────────────
interface DeptKpiItem {
  id: number;
  name: string;
  weight: number;
  target: string;
  score: number | null;
  ytd: number | null;
}

function scoreToStatus(score: number | null): EmployeeKpi["status"] {
  if (score === null) return "NA";
  if (score >= 1.0)  return "ACHIEVED";
  if (score >= 0.85) return "ON_TRACK";
  if (score >= 0.70) return "AT_RISK";
  return "MISSED";
}

function snapToKpi(item: DeptKpiItem, year: number, quarter: number, userId: number): EmployeeKpi {
  return {
    id:              item.id,
    user_id:         userId,
    username:        "",
    email:           "",
    avatar_emoji:    "",
    department_name: null,
    title:           item.name,
    category:        "Department KPI",
    unit:            "%",
    target:          100,
    actual:          item.score !== null ? +(item.score * 100).toFixed(1) : null,
    weight:          item.weight,
    period:          "quarterly",
    year,
    period_number:   quarter,
    notes:           item.target ? `Target: ${item.target}` : "",
    status:          scoreToStatus(item.score),
    created_at:      "",
  };
}

// ─── Main Component ───────────────────────────────────────────────────────────
export function MyPersonalKpisPage({ dept }: { dept: "hr" | "am" }) {
  const { user } = useAuth();
  const color    = dept === "hr" ? "#818cf8" : "#34d399";
  const label    = dept === "hr" ? "HR" : "AM";

  const now      = new Date();
  const currentQ = Math.ceil((now.getMonth() + 1) / 3);
  const [year,    setYear]    = useState(now.getFullYear());
  const [quarter, setQuarter] = useState(currentQ);
  const [kpis,    setKpis]    = useState<EmployeeKpi[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const endpoint = dept === "hr" ? "hr-ops" : "am-ops";
      const res = await fetch(
        `${API}/api/${endpoint}/kpi-snapshot?year=${year}&quarter=${quarter}`,
        { credentials: "include" }
      );
      if (!res.ok) { setKpis([]); return; }
      const snap: { kpis: DeptKpiItem[] } = await res.json();
      setKpis((snap.kpis ?? []).map(k => snapToKpi(k, year, quarter, user.id)));
    } finally { setLoading(false); }
  }, [dept, year, quarter, user]);

  useEffect(() => { load(); }, [load]);

  const score      = weightedScore(kpis);
  const scoreColor = score === null ? "#94a3b8" : score >= 90 ? "#4ade80" : score >= 70 ? "#60a5fa" : score >= 50 ? "#fb923c" : "#f87171";
  const qLabel     = `Q${quarter}`;

  const byStatus = Object.keys(STATUSES).map(k => ({ key: k, ...STATUSES[k], count: kpis.filter(ki => ki.status === k).length }));

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            My <span style={{ color }}>{label}</span> KPIs
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {label} department performance · {qLabel} {year}
          </p>
        </div>
      </div>

      {/* Year + Quarter selectors */}
      <div className="flex flex-wrap items-center gap-3">
        <select className="rpg-input text-sm py-2" value={year} onChange={e => setYear(Number(e.target.value))}>
          {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <div className="flex rounded-xl border border-border overflow-hidden">
          {([1, 2, 3, 4] as const).map(q => (
            <button key={q} onClick={() => setQuarter(q)}
              className={cn("px-4 py-2 text-xs font-black transition-colors",
                quarter === q ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
              Q{q}
            </button>
          ))}
        </div>
      </div>

      {/* Divider */}
      <div className="flex items-center gap-2">
        <div className="h-px flex-1 bg-border" />
        <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground px-3">
          {qLabel} {year}
        </span>
        <div className="h-px flex-1 bg-border" />
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
      ) : kpis.length === 0 ? (
        <div className="roblox-card py-16 text-center">
          <div className="text-4xl mb-3">🎯</div>
          <p className="font-black text-muted-foreground">No {label} KPI data for {qLabel} {year}</p>
          <p className="text-xs text-muted-foreground mt-1">
            Import data from the {label} KPI page to populate this view.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Overview banner */}
          <div className="roblox-card px-5 py-4 flex flex-col sm:flex-row gap-5 items-center"
            style={{ borderColor: `${color}33`, background: `linear-gradient(135deg, ${color}08, transparent)` }}>
            <ScoreGauge score={score} color={scoreColor} size={110} />
            <div className="flex-1 w-full">
              <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">
                Status Breakdown — {kpis.length} KPI{kpis.length !== 1 ? "s" : ""}
              </div>
              <div className="space-y-1.5">
                {byStatus.filter(s => s.count > 0).map(s => (
                  <div key={s.key} className="flex items-center gap-3">
                    <div className="text-[10px] font-black w-16 text-right shrink-0" style={{ color: s.color }}>{s.label}</div>
                    <div className="flex-1 bg-white/5 rounded-full h-4 overflow-hidden relative">
                      <div className="h-4 rounded-full flex items-center transition-all duration-500"
                        style={{
                          width: `${(s.count / kpis.length) * 100}%`,
                          background: s.bg,
                          borderRight: `2px solid ${s.color}`,
                          minWidth: "2rem",
                        }}>
                        <span className="text-[9px] font-black pl-2" style={{ color: s.color }}>{s.count}</span>
                      </div>
                    </div>
                    <div className="text-[10px] text-muted-foreground w-8 text-right shrink-0">
                      {Math.round((s.count / kpis.length) * 100)}%
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 pt-3 border-t border-border/50 flex flex-wrap gap-4 text-[10px]">
                {[
                  { label: "Total KPIs",   val: kpis.length,                                                              color: "#94a3b8" },
                  { label: "Total Weight", val: `${kpis.filter(k => k.status !== "NA").reduce((s, k) => s + Number(k.weight), 0)}%`, color },
                  { label: "Achieved",     val: kpis.filter(k => k.status === "ACHIEVED").length,                         color: "#4ade80" },
                  { label: "At Risk",      val: kpis.filter(k => k.status === "AT_RISK" || k.status === "MISSED").length, color: "#f87171" },
                ].map(s => (
                  <div key={s.label} className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full" style={{ background: s.color }} />
                    <span className="text-muted-foreground">{s.label}</span>
                    <span className="font-black text-foreground">{s.val}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* KPI cards grid */}
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
              KPI Cards — {qLabel} {year}
            </span>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {kpis.map(kpi => (
              <KpiCard key={kpi.id} kpi={kpi} color={color}
                onEdit={() => {}}
                onDelete={() => {}}
                isEmployee={true} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Dept-specific exports ────────────────────────────────────────────────────
export function MyHRKpisPage()  { return <MyPersonalKpisPage dept="hr" />; }
export function MyAMKpisPage()  { return <MyPersonalKpisPage dept="am" />; }
