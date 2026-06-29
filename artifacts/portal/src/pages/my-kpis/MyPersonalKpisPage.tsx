import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { Loader2, Plus, Edit2, Trash2, Save, X, TrendingUp, AlertTriangle, Upload, ClipboardList } from "lucide-react";
import { cn } from "@/lib/utils";
import { EmployeeKpiImportModal } from "@/pages/employee-kpis/EmployeeKpiImportModal";
import { KPI_CATALOG } from "./kpiCatalog";
import { useToast } from "@/hooks/use-toast";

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
  direction?: "higher" | "lower";
  achievement?: number | null;
  derived_status?: string;
  score?: number | null;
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
  // Prefer the server-computed value (direction-aware + capped at 100%).
  if (kpi.achievement !== undefined) return kpi.achievement;
  if (kpi.actual === null || kpi.actual === undefined) return null;
  if (!kpi.target || Number(kpi.target) <= 0) return null;
  const lower = kpi.direction === "lower";
  const pct = lower
    ? (Number(kpi.actual) <= 0 ? 100 : (Number(kpi.target) / Number(kpi.actual)) * 100)
    : (Number(kpi.actual) / Number(kpi.target)) * 100;
  return Math.round(Math.min(pct, 100));
}

function weightedScore(kpis: EmployeeKpi[]): number | null {
  const valid = kpis.filter(k => achievement(k) !== null && Number(k.weight) > 0);
  if (!valid.length) return null;
  const totalWeight = valid.reduce((s, k) => s + Number(k.weight), 0);
  if (!totalWeight) return null;
  const weighted = valid.reduce((s, k) => s + (achievement(k) ?? 0) * Number(k.weight), 0);
  return Math.round(weighted / totalWeight);
}

// Group a flat KPI list into one bucket per employee (for the manager/admin team view).
const DEPT_KW: Record<string, string[]> = { hr: ["hr", "human"], am: ["am", "account"], sales: ["sales"] };
interface EmpGroup { uid: number; name: string; avatar: string; email: string; kpis: EmployeeKpi[]; }
function groupByEmployee(kpis: EmployeeKpi[], dept: string, role?: string): EmpGroup[] {
  let list = kpis;
  if (role === "SUPER_ADMIN") {
    const kws = DEPT_KW[dept] ?? [];
    if (kws.length) list = kpis.filter(k => kws.some(kw => String((k as any).department_name ?? "").toLowerCase().includes(kw)));
  }
  const m = new Map<number, EmpGroup>();
  for (const k of list) {
    const uid = Number((k as any).user_id);
    if (!m.has(uid)) m.set(uid, { uid, name: (k as any).username ?? `User ${uid}`, avatar: (k as any).avatar_emoji ?? "🧑", email: (k as any).email ?? "", kpis: [] });
    m.get(uid)!.kpis.push(k);
  }
  return [...m.values()].sort((a, b) => ((weightedScore(b.kpis) ?? -1) - (weightedScore(a.kpis) ?? -1)));
}

// ─── KPI Add/Edit Modal ───────────────────────────────────────────────────────
interface KpiFormData {
  title: string; category: string; unit: string; target: string; actual: string;
  weight: string; period: string; year: string; period_number: string; notes: string; status: string;
  direction: string;
}

interface DeptUser { id: number; username: string; email: string; avatarEmoji: string; }

interface SavedPeriod { period: string; year: number; period_number: number; }

function KpiModal({ kpi, defaultPeriod, defaultYear, defaultPNum, selfOnly, defaultUserId, onClose, onSaved }: {
  kpi?: EmployeeKpi; defaultPeriod: string; defaultYear: number; defaultPNum: number;
  selfOnly?: boolean; defaultUserId?: number;
  onClose: () => void; onSaved: (created: SavedPeriod) => void;
}) {
  const { user }  = useAuth();
  const isNew     = !kpi;
  // selfOnly=true means "add for yourself" — skip the employee picker.
  // Otherwise any non-employee (managers/admins) can assign a new KPI to a chosen employee.
  const canAssign = !selfOnly && isNew && user?.role !== "EMPLOYEE";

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
    direction:     kpi?.direction ?? "higher",
  });
  const [busy,        setBusy]        = useState(false);
  const [error,       setError]       = useState("");
  const [deptUsers,   setDeptUsers]   = useState<DeptUser[]>([]);
  const [targetUserId, setTargetUserId] = useState<number | undefined>(defaultUserId ?? user?.id);

  useEffect(() => {
    if (!canAssign) return;
    fetch(`${API}/api/users`, { credentials: "include" })
      .then(r => r.ok ? r.json() : [])
      .then((us: DeptUser[]) => {
        setDeptUsers(Array.isArray(us) ? us : []);
        if (!targetUserId && us.length > 0) setTargetUserId(us[0].id);
      })
      .catch(() => {});
  }, [canAssign]);

  const set = (k: keyof KpiFormData, v: string) => setForm(f => ({ ...f, [k]: v }));

  function autoStatus() {
    const a = Number(form.actual); const t = Number(form.target);
    if (!form.actual || !t) return;
    const lower = form.direction === "lower";
    const pct = Math.min(lower ? (a <= 0 ? 100 : (t / a) * 100) : (a / t) * 100, 100);
    if (pct >= 100) set("status", "ACHIEVED");
    else if (pct >= 80) set("status", "ON_TRACK");
    else if (pct >= 60) set("status", "AT_RISK");
    else set("status", "MISSED");
  }

  const maxPNum = form.period === "weekly" ? 52 : form.period === "monthly" ? 12 : 4;

  async function submit() {
    if (!form.title.trim()) return setError("KPI title is required");
    if (canAssign && !targetUserId) return setError("Select an employee to assign this KPI to");
    setBusy(true); setError("");
    try {
      const body: Record<string, unknown> = {
        title: form.title.trim(), category: form.category, unit: form.unit,
        target: Number(form.target), actual: form.actual !== "" ? Number(form.actual) : null,
        weight: Number(form.weight), period: form.period, year: Number(form.year),
        period_number: Number(form.period_number), notes: form.notes, status: form.status,
        direction: form.direction,
      };
      if (canAssign && targetUserId) body.user_id = targetUserId;
      const url    = isNew ? `${API}/api/employee-kpis` : `${API}/api/employee-kpis/${kpi!.id}`;
      const method = isNew ? "POST" : "PATCH";
      const res = await fetch(url, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) { const d = await res.json(); setError(d.message ?? "Failed"); return; }
      const created = await res.json();
      onSaved({
        period:        created.period        ?? form.period,
        year:          created.year          ?? Number(form.year),
        period_number: created.period_number ?? Number(form.period_number),
      });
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
          {/* Employee picker — managers/admins only, new KPI only */}
          {canAssign && (
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">
                Assign To *
              </label>
              {deptUsers.length === 0 ? (
                <p className="text-xs text-muted-foreground">Loading employees…</p>
              ) : (
                <select className="rpg-input text-sm w-full" value={targetUserId ?? ""}
                  onChange={e => setTargetUserId(Number(e.target.value))}>
                  {deptUsers.map(u => (
                    <option key={u.id} value={u.id}>
                      {u.avatarEmoji ? `${u.avatarEmoji} ` : ""}{u.username} ({u.email})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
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
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Better when</label>
            <select className="rpg-input text-sm w-full" value={form.direction} onChange={e => { set("direction", e.target.value); }}>
              <option value="higher">Higher is better (e.g. satisfaction, hires, on-time %)</option>
              <option value="lower">Lower is better (e.g. absenteeism days, time-to-hire, complaints)</option>
            </select>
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
function KpiCard({ kpi, color, onEdit, onDelete, isEmployee, selectable, selected, onToggleSelect }: {
  kpi: EmployeeKpi; color: string; onEdit: () => void; onDelete: () => void; isEmployee: boolean;
  selectable?: boolean; selected?: boolean; onToggleSelect?: () => void;
}) {
  const s     = STATUSES[kpi.status] ?? STATUSES.NA;
  const ach   = achievement(kpi);
  const pct   = ach !== null ? Math.min(ach, 100) : null;
  return (
    <div className={cn("roblox-card p-4 flex flex-col gap-3 hover:border-primary/20 transition-all duration-200 group", selected && "ring-2 ring-destructive/70")}>
      <div className="flex items-start justify-between gap-2">
        {selectable && (
          <input type="checkbox" checked={!!selected} onChange={onToggleSelect}
            className="mt-1 w-4 h-4 cursor-pointer flex-shrink-0" style={{ accentColor: color }} />
        )}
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

// ─── Main Component ───────────────────────────────────────────────────────────
// Add-from-Template (Catalog) Modal
function CatalogModal({ defaultUserId, defaultPeriod, defaultYear, defaultPNum, roster, color, onClose, onDone }: {
  defaultUserId?: number; defaultPeriod: string; defaultYear: number; defaultPNum: number;
  roster: DeptUser[]; color: string; onClose: () => void; onDone: () => void;
}) {
  const { user }  = useAuth();
  const [role, setRole]   = useState(KPI_CATALOG[0]?.role ?? "");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [targetUserId, setTargetUserId] = useState<number | undefined>(defaultUserId ?? user?.id);
  const [busy, setBusy]   = useState(false);
  const [done, setDone]   = useState(0);
  const roleData = KPI_CATALOG.find(r => r.role === role) ?? KPI_CATALOG[0];
  const items    = roleData?.items ?? [];
  const groups   = [...new Set(items.map(i => i.group))];
  const allSel   = items.length > 0 && picked.size === items.length;
  const toggle      = (i: number) => setPicked(p => { const n = new Set(p); n.has(i) ? n.delete(i) : n.add(i); return n; });
  const toggleAll   = () => setPicked(allSel ? new Set() : new Set(items.map((_, i) => i)));
  const groupIdxs   = (g: string) => items.map((it, i) => ({ it, i })).filter(x => x.it.group === g).map(x => x.i);
  const toggleGroup = (g: string) => { const ix = groupIdxs(g); const all = ix.every(i => picked.has(i)); setPicked(p => { const n = new Set(p); ix.forEach(i => all ? n.delete(i) : n.add(i)); return n; }); };
  async function add() {
    if (!targetUserId || picked.size === 0) return;
    setBusy(true); setDone(0);
    const chosen = [...picked].sort((a, b) => a - b).map(i => items[i]);
    for (const it of chosen) {
      await fetch(`${API}/api/employee-kpis`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: it.title, category: it.kind === "comp" ? "Competency" : it.group, unit: it.unit, target: it.target, actual: null, weight: it.weight, period: defaultPeriod, year: defaultYear, period_number: defaultPNum, notes: it.note, status: "ON_TRACK", direction: "higher", user_id: targetUserId }) });
      setDone(d => d + 1);
    }
    setBusy(false); onDone();
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-2xl z-10 flex flex-col max-h-[90vh] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <h2 className="font-black text-base">Add KPIs from Template</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <div className="px-5 py-3 border-b border-border flex flex-wrap items-end gap-3 flex-shrink-0">
          <div className="flex-1 min-w-[160px]">
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Role Template</label>
            <select className="rpg-input text-sm w-full" value={role} onChange={e => { setRole(e.target.value); setPicked(new Set()); }}>
              {KPI_CATALOG.map(r => <option key={r.role} value={r.role}>{r.role} ({r.items.length})</option>)}
            </select>
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Assign To *</label>
            <select className="rpg-input text-sm w-full" value={targetUserId ?? ""} onChange={e => setTargetUserId(Number(e.target.value))}>
              {!targetUserId && <option value="">Select employee...</option>}
              {roster.map(u => <option key={u.id} value={u.id}>{u.avatarEmoji ? `${u.avatarEmoji} ` : ""}{u.username}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground cursor-pointer pb-2">
            <input type="checkbox" checked={allSel} onChange={toggleAll} className="w-4 h-4" style={{ accentColor: color }} /> Select all
          </label>
        </div>
        <div className="overflow-y-auto flex-1 p-4 space-y-4">
          {groups.map(g => (
            <div key={g}>
              <label className="flex items-center gap-2 mb-2 cursor-pointer">
                <input type="checkbox" checked={groupIdxs(g).every(i => picked.has(i))} onChange={() => toggleGroup(g)} className="w-4 h-4" style={{ accentColor: color }} />
                <span className="text-[11px] font-black uppercase tracking-wider" style={{ color }}>{g}</span>
              </label>
              <div className="space-y-1.5 pl-1">
                {items.map((it, i) => it.group === g && (
                  <label key={i} className={cn("flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition-colors", picked.has(i) ? "border-primary/40 bg-primary/5" : "border-border hover:bg-white/5")}>
                    <input type="checkbox" checked={picked.has(i)} onChange={() => toggle(i)} className="mt-0.5 w-4 h-4 flex-shrink-0" style={{ accentColor: color }} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-foreground">{it.title}</span>
                        <span className="text-[10px] font-black flex-shrink-0" style={{ color }}>{it.weight}% / {it.target}{it.unit}</span>
                      </div>
                      {it.note && <p className="text-[10px] text-muted-foreground mt-0.5">{it.note}</p>}
                    </div>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="px-5 py-3 border-t border-border flex items-center justify-between gap-3 flex-shrink-0">
          <span className="text-xs text-muted-foreground">{busy ? `Adding ${done}/${picked.size}...` : `${picked.size} selected`}</span>
          <div className="flex gap-2">
            <button onClick={onClose} className="roblox-btn text-sm">Cancel</button>
            <button onClick={add} disabled={busy || picked.size === 0 || !targetUserId}
              className="roblox-btn roblox-btn-blue text-sm flex items-center gap-1.5 disabled:opacity-50"
              style={{ background: color, borderColor: color }}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add {picked.size} KPI{picked.size !== 1 ? "s" : ""}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MyPersonalKpisPage({ dept }: { dept: "hr" | "am" | "sales" }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const isEmployee = user?.role === "EMPLOYEE";
  const color      = dept === "hr" ? "#818cf8" : dept === "am" ? "#34d399" : "#f59e0b";
  const label      = dept === "hr" ? "HR" : dept === "am" ? "AM" : "Sales";

  const now      = new Date();
  const currentQ = Math.ceil((now.getMonth() + 1) / 3);
  const [period,    setPeriod]    = useState("quarterly");
  const [year,      setYear]      = useState(now.getFullYear());
  const [periodNum, setPeriodNum] = useState(currentQ);
  const [kpis,      setKpis]      = useState<EmployeeKpi[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [editing,   setEditing]   = useState<EmployeeKpi | null | "new">(null);
  const [deleting,  setDeleting]  = useState<EmployeeKpi | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [roster,     setRoster]     = useState<DeptUser[]>([]);
  const [viewUserId, setViewUserId] = useState<number | "all">("all");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkConfirm, setBulkConfirm] = useState(false);
  useEffect(() => { setSelectedIds([]); }, [viewUserId]);

  // Managers/admins: load the employee roster so they can pick whose dashboard to view / assign KPIs to.
  useEffect(() => {
    if (isEmployee) return;
    fetch(`${API}/api/users`, { credentials: "include" })
      .then(r => r.ok ? r.json() : [])
      .then((us: DeptUser[]) => setRoster(Array.isArray(us) ? us : []))
      .catch(() => {});
  }, [isEmployee]);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setSelectedIds([]);
    try {
      const params = new URLSearchParams({
        period, year: String(year), period_number: String(periodNum),
      });
      // Employees see only their own; managers/admins load the whole team (grouped per employee below).
      if (user.role === "EMPLOYEE") params.set("userId", String(user.id));
      const res = await fetch(`${API}/api/employee-kpis?${params}`, { credentials: "include" });
      if (res.ok) setKpis(await res.json());
    } finally { setLoading(false); }
  }, [period, year, periodNum, user]);

  useEffect(() => { load(); }, [load]);

  async function doDelete(k: EmployeeKpi) {
    await fetch(`${API}/api/employee-kpis/${k.id}`, { method: "DELETE", credentials: "include" });
    setDeleting(null);
    await load();
  }

  // Which employee's KPIs to display. Employees: always self. Managers/admins: the selected employee, or "all" (grouped).
  const viewKpis    = (isEmployee || viewUserId === "all") ? kpis : kpis.filter(k => Number((k as any).user_id) === viewUserId);
  const showGrouped = !isEmployee && viewUserId === "all";
  const toggleSelect    = (id: number) => setSelectedIds(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  const allSelected     = viewKpis.length > 0 && selectedIds.length === viewKpis.length;
  const toggleSelectAll = () => setSelectedIds(allSelected ? [] : viewKpis.map(k => k.id));
  async function doBulkDelete() {
    setBulkConfirm(false);
    await Promise.all(selectedIds.map(id => fetch(`${API}/api/employee-kpis/${id}`, { method: "DELETE", credentials: "include" })));
    setSelectedIds([]);
    await load();
  }
  const score       = weightedScore(viewKpis);
  const scoreColor  = score === null ? "#94a3b8" : score >= 90 ? "#4ade80" : score >= 70 ? "#60a5fa" : score >= 50 ? "#fb923c" : "#f87171";
  const periodLabel = PERIOD_NAMES[period]?.(periodNum) ?? `Period ${periodNum}`;
  const maxPNum     = period === "weekly" ? 52 : period === "monthly" ? 12 : 4;

  const byStatus = Object.keys(STATUSES).map(k => ({ key: k, ...STATUSES[k], count: viewKpis.filter(ki => ki.status === k).length }));

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            {isEmployee ? "My" : "Team"} <span style={{ color }}>{ label }</span> KPIs
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {isEmployee ? "Your personal" : "Your team's"} {label} performance · {periodLabel} {year}
          </p>
        </div>
        {!isEmployee && (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button onClick={() => setShowCatalog(true)}
              className="roblox-btn flex items-center gap-2 text-sm">
              <ClipboardList size={14} /> From Template
            </button>
            <button onClick={() => setShowImport(true)}
              className="roblox-btn flex items-center gap-2 text-sm">
              <Upload size={14} /> Import
            </button>
            <button onClick={() => setEditing("new")}
              className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm"
              style={{ background: color, borderColor: color }}>
              <Plus size={14} /> Add KPI
            </button>
          </div>
        )}
      </div>

      {/* Period selectors */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl border border-border overflow-hidden">
          {PERIODS.map(p => (
            <button key={p.value} onClick={() => { setPeriod(p.value); setPeriodNum(1); }}
              className={cn("px-4 py-2 text-xs font-black transition-colors",
                period === p.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
              {p.label}
            </button>
          ))}
        </div>
        <select className="rpg-input text-sm py-2" value={year} onChange={e => setYear(Number(e.target.value))}>
          {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <select className="rpg-input text-sm py-2" value={periodNum} onChange={e => setPeriodNum(Number(e.target.value))}>
          {Array.from({ length: maxPNum }, (_, i) => i + 1).map(n => (
            <option key={n} value={n}>{PERIOD_NAMES[period]?.(n) ?? n}</option>
          ))}
        </select>
        {!isEmployee && (
          <select className="rpg-input text-sm py-2 font-bold" value={String(viewUserId)}
            onChange={e => setViewUserId(e.target.value === "all" ? "all" : Number(e.target.value))}
            title="Select an employee to view their KPI dashboard">
            <option value="all">👥 All employees</option>
            {roster.map(u => (
              <option key={u.id} value={u.id}>{u.avatarEmoji ? `${u.avatarEmoji} ` : ""}{u.username}</option>
            ))}
          </select>
        )}
      </div>

      {/* Divider */}
      <div className="flex items-center gap-2">
        <div className="h-px flex-1 bg-border" />
        <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground px-3">
          {periodLabel} {year}
        </span>
        <div className="h-px flex-1 bg-border" />
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
      ) : viewKpis.length === 0 ? (
        <div className="roblox-card py-16 text-center">
          <div className="text-4xl mb-3">🎯</div>
          <p className="font-black text-muted-foreground">
            No {label} KPIs for {viewUserId !== "all" && !isEmployee ? (roster.find(u => u.id === viewUserId)?.username ?? "this employee") + " — " : ""}{periodLabel} {year}
          </p>
          {isEmployee
            ? <p className="text-xs text-muted-foreground mt-1">Your manager will add KPIs for you to track here.</p>
            : (
              <>
                <p className="text-xs text-muted-foreground mt-1">Track your personal {label} performance targets here.</p>
                <button onClick={() => setEditing("new")}
                  className="roblox-btn roblox-btn-blue mt-4 mx-auto flex items-center gap-2"
                  style={{ background: color, borderColor: color }}>
                  <Plus size={14} /> Add Your First KPI
                </button>
              </>
            )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Overview banner */}
          <div className="roblox-card px-5 py-4 flex flex-col sm:flex-row gap-5 items-center"
            style={{ borderColor: `${color}33`, background: `linear-gradient(135deg, ${color}08, transparent)` }}>
            <ScoreGauge score={score} color={scoreColor} size={110} />
            <div className="flex-1 w-full">
              <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">
                {showGrouped ? "Team Status Breakdown" : "Status Breakdown"} — {viewKpis.length} KPI{viewKpis.length !== 1 ? "s" : ""}
              </div>
              <div className="space-y-1.5">
                {byStatus.filter(s => s.count > 0).map(s => (
                  <div key={s.key} className="flex items-center gap-3">
                    <div className="text-[10px] font-black w-16 text-right shrink-0" style={{ color: s.color }}>{s.label}</div>
                    <div className="flex-1 bg-white/5 rounded-full h-4 overflow-hidden relative">
                      <div className="h-4 rounded-full flex items-center transition-all duration-500"
                        style={{
                          width: `${(s.count / viewKpis.length) * 100}%`,
                          background: s.bg,
                          borderRight: `2px solid ${s.color}`,
                          minWidth: "2rem",
                        }}>
                        <span className="text-[9px] font-black pl-2" style={{ color: s.color }}>{s.count}</span>
                      </div>
                    </div>
                    <div className="text-[10px] text-muted-foreground w-8 text-right shrink-0">
                      {Math.round((s.count / viewKpis.length) * 100)}%
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 pt-3 border-t border-border/50 flex flex-wrap gap-4 text-[10px]">
                {[
                  { label: "Total KPIs",  val: viewKpis.length,                                                              color: "#94a3b8" },
                  { label: "Total Weight", val: `${viewKpis.filter(k => k.status !== "NA").reduce((s, k) => s + Number(k.weight), 0)}%`, color: color },
                  { label: "Achieved",    val: viewKpis.filter(k => k.status === "ACHIEVED").length,                         color: "#4ade80" },
                  { label: "At Risk",     val: viewKpis.filter(k => k.status === "AT_RISK" || k.status === "MISSED").length, color: "#f87171" },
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
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
              KPI Cards — {periodLabel} {year}
            </span>
            {!isEmployee && (
              <div className="flex items-center gap-2 flex-wrap">
                {viewKpis.length > 0 && (
                  <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground cursor-pointer select-none">
                    <input type="checkbox" checked={allSelected} onChange={toggleSelectAll}
                      className="w-4 h-4 cursor-pointer" style={{ accentColor: color }} />
                    Select all
                  </label>
                )}
                {selectedIds.length > 0 && (
                  <button onClick={() => setBulkConfirm(true)}
                    className="roblox-btn text-xs flex items-center gap-1.5 py-1.5 px-3 border-destructive/60 text-destructive hover:bg-destructive/10">
                    <Trash2 size={12} /> Delete {selectedIds.length}
                  </button>
                )}
                <button onClick={() => setEditing("new")}
                  className="roblox-btn roblox-btn-blue text-xs flex items-center gap-1.5 py-1.5 px-3"
                  style={{ background: color, borderColor: color }}>
                  <Plus size={12} /> Add KPI
                </button>
              </div>
            )}
          </div>
          {!showGrouped ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {viewKpis.map(kpi => (
                <KpiCard key={kpi.id} kpi={kpi} color={color}
                  onEdit={() => setEditing(kpi)} onDelete={() => setDeleting(kpi)} isEmployee={isEmployee}
                  selectable={!isEmployee} selected={selectedIds.includes(kpi.id)} onToggleSelect={() => toggleSelect(kpi.id)} />
              ))}
            </div>
          ) : (
            <div className="space-y-6">
              {groupByEmployee(kpis, dept, user?.role).map(g => {
                const gScore = weightedScore(g.kpis);
                const gColor = gScore === null ? "#94a3b8" : gScore >= 90 ? "#4ade80" : gScore >= 70 ? "#60a5fa" : gScore >= 50 ? "#fb923c" : "#f87171";
                return (
                  <div key={g.uid} className="roblox-card p-4">
                    <div className="flex items-center gap-3 mb-4 pb-3 border-b border-border/50">
                      <div className="text-2xl flex-shrink-0">{g.avatar}</div>
                      <div className="flex-1 min-w-0">
                        <p className="font-black text-sm text-foreground truncate">{g.name}</p>
                        <p className="text-[10px] text-muted-foreground truncate">{g.email} · {g.kpis.length} KPI{g.kpis.length !== 1 ? "s" : ""}</p>
                      </div>
                      <ScoreGauge score={gScore} color={gColor} size={72} />
                    </div>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {g.kpis.map(kpi => (
                        <KpiCard key={kpi.id} kpi={kpi} color={color}
                          onEdit={() => setEditing(kpi)} onDelete={() => setDeleting(kpi)} isEmployee={isEmployee}
                          selectable={!isEmployee} selected={selectedIds.includes(kpi.id)} onToggleSelect={() => toggleSelect(kpi.id)} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      {editing !== null && (
        <KpiModal
          kpi={editing === "new" ? undefined : editing}
          defaultPeriod={period} defaultYear={year} defaultPNum={periodNum}
          defaultUserId={!isEmployee && viewUserId !== "all" ? viewUserId : undefined}
          onClose={() => setEditing(null)}
          onSaved={(created) => {
            setEditing(null);
            toast({ title: editing === "new" ? "KPI added" : "KPI updated", description: created ? `Saved for ${created.period === "quarterly" ? `Q${created.period_number}` : created.period === "monthly" ? created.period_number : `Week ${created.period_number}`} ${created.year}` : undefined });
            const periodChanged = created && (created.period !== period || created.year !== year || created.period_number !== periodNum);
            if (periodChanged) {
              if (created.period !== period)       setPeriod(created.period);
              if (created.year !== year)           setYear(created.year);
              if (created.period_number !== periodNum) setPeriodNum(created.period_number);
            } else {
              void load();
            }
          }}
        />
      )}
      {deleting && (
        <ConfirmDelete label={deleting.title} onClose={() => setDeleting(null)} onConfirm={() => doDelete(deleting)} />
      )}
      {bulkConfirm && (
        <ConfirmDelete label={`${selectedIds.length} selected KPI${selectedIds.length !== 1 ? "s" : ""}`}
          onClose={() => setBulkConfirm(false)} onConfirm={doBulkDelete} />
      )}
      {showCatalog && (
        <CatalogModal
          defaultUserId={!isEmployee && viewUserId !== "all" ? viewUserId : undefined}
          defaultPeriod={period} defaultYear={year} defaultPNum={periodNum}
          roster={roster} color={color}
          onClose={() => setShowCatalog(false)}
          onDone={() => { setShowCatalog(false); void load(); }} />
      )}
      {showImport && (
        <EmployeeKpiImportModal
          period={period} year={year} periodNum={periodNum}
          defaultUserId={user?.id}
          onClose={() => setShowImport(false)}
          onApplied={(result) => {
            setShowImport(false);
            if (result.ok > 0) {
              toast({ title: `${result.ok} KPI${result.ok !== 1 ? "s" : ""} imported`, description: result.fail > 0 ? `${result.fail} failed — check the console for details` : undefined });
            } else {
              toast({ title: "Import failed", description: "No KPIs were saved. Check that you selected an employee and the file has valid rows.", variant: "destructive" });
            }
            void load();
          }}
        />
      )}
    </div>
  );
}

// ─── Dept-specific exports ────────────────────────────────────────────────────
export function MyHRKpisPage()    { return <MyPersonalKpisPage dept="hr" />; }
export function MyAMKpisPage()    { return <MyPersonalKpisPage dept="am" />; }
export function MySalesKpisPage() { return <MyPersonalKpisPage dept="sales" />; }
