import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { Loader2, Plus, Edit2, Trash2, Save, X, ChevronDown, ChevronUp, Target, TrendingUp, AlertTriangle, Users, Upload, Pencil, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { EmployeeKpiImportModal } from "./EmployeeKpiImportModal";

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

interface Dept { id: number; name: string; }

const CATEGORIES = ["Recruitment", "Training", "Compliance", "Performance", "Operations", "HR Process", "Client Services", "Administration", "Competency", "Other"];
const UNITS      = ["%", "Score (0-10)", "Days", "Hours", "Count", "Rating (1-5)", "Score (0-100)", "JOD", "Number"];
const PERIODS    = [
  { value: "weekly",    label: "Weekly",    short: "W" },
  { value: "monthly",   label: "Monthly",   short: "M" },
  { value: "quarterly", label: "Quarterly", short: "Q" },
];
const STATUSES: Record<string, { label: string; color: string; bg: string; border: string }> = {
  ON_TRACK: { label: "On Track",  color: "#60a5fa", bg: "#60a5fa15", border: "#60a5fa40" },
  AT_RISK:  { label: "At Risk",   color: "#fb923c", bg: "#fb923c15", border: "#fb923c40" },
  ACHIEVED: { label: "Achieved",  color: "#4ade80", bg: "#4ade8015", border: "#4ade8040" },
  MISSED:   { label: "Missed",    color: "#f87171", bg: "#f8717115", border: "#f8717140" },
  NA:       { label: "N/A",       color: "#94a3b8", bg: "#94a3b815", border: "#94a3b840" },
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

function StatusBadge({ status }: { status: string }) {
  const s = STATUSES[status] ?? STATUSES.NA;
  return (
    <span className="text-[9px] font-black px-2 py-0.5 rounded-full border"
      style={{ color: s.color, background: s.bg, borderColor: s.border }}>
      {s.label}
    </span>
  );
}

function ScoreChip({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-xs text-muted-foreground font-mono">—</span>;
  const color = pct >= 100 ? "#4ade80" : pct >= 85 ? "#60a5fa" : pct >= 70 ? "#fb923c" : "#f87171";
  return (
    <span className="text-xs font-black font-mono" style={{ color }}>{pct}%</span>
  );
}

const PERIOD_NAMES: Record<string, (n: number) => string> = {
  weekly:    n => `Week ${n}`,
  monthly:   n => ["","Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][n] ?? `Month ${n}`,
  quarterly: n => `Q${n}`,
};

// ─── KPI Form Modal ───────────────────────────────────────────────────────────
interface KpiFormData {
  title: string; category: string; unit: string; target: string; actual: string;
  weight: string; period: string; year: string; period_number: string; notes: string; status: string;
}

function KpiModal({ kpi, defaultPeriod, defaultYear, defaultPNum, onClose, onSaved, forUserId, forUserName }: {
  kpi?: EmployeeKpi; defaultPeriod: string; defaultYear: number; defaultPNum: number;
  onClose: () => void; onSaved: () => void;
  forUserId?: number; forUserName?: string;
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

  // Auto-suggest status from actual vs target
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
      const body: Record<string, unknown> = {
        title: form.title.trim(),
        category: form.category, unit: form.unit,
        target: Number(form.target),
        actual: form.actual !== "" ? Number(form.actual) : null,
        weight: Number(form.weight),
        period: form.period, year: Number(form.year),
        period_number: Number(form.period_number),
        notes: form.notes, status: form.status,
      };
      if (isNew && forUserId) body.user_id = forUserId;
      const url    = isNew ? `${API}/api/employee-kpis` : `${API}/api/employee-kpis/${kpi!.id}`;
      const method = isNew ? "POST" : "PATCH";
      const res = await fetch(url, {
        method, credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) { const d = await res.json(); setError(d.message ?? "Failed"); return; }
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-lg z-10 flex flex-col max-h-[90vh] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-base">{isNew ? "🎯 Add KPI" : "✏️ Edit KPI"}</h2>
            {isNew && forUserName && (
              <div className="text-xs text-primary font-bold mt-0.5">For: {forUserName}</div>
            )}
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        <div className="overflow-y-auto flex-1 p-5 space-y-4">
          {/* Title */}
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">KPI Title *</label>
            <input className="rpg-input text-sm w-full" value={form.title}
              onChange={e => set("title", e.target.value)} placeholder="e.g. Time to Fill — Recruitment" />
          </div>

          {/* Category + Unit */}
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

          {/* Period */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Period Type</label>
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

          {/* Target + Actual + Weight */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Target</label>
              <input className="rpg-input text-sm w-full" type="number" min={0} value={form.target}
                onChange={e => set("target", e.target.value)} />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Actual</label>
              <input className="rpg-input text-sm w-full" type="number" min={0} value={form.actual}
                placeholder="Leave blank if not yet"
                onChange={e => set("actual", e.target.value)}
                onBlur={autoStatus} />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Weight %</label>
              <input className="rpg-input text-sm w-full" type="number" min={0} max={100} value={form.weight}
                onChange={e => set("weight", e.target.value)} />
            </div>
          </div>

          {/* Status */}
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

          {/* Notes */}
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Notes / Comments</label>
            <textarea className="rpg-input text-sm w-full min-h-[60px] resize-none" value={form.notes}
              onChange={e => set("notes", e.target.value)} placeholder="Any context, blockers, or actions…" />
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

// ─── Employee KPI Dashboard ───────────────────────────────────────────────────
function KpiDashboard({ kpis, onAdd }: { kpis: EmployeeKpi[]; onAdd?: () => void }) {
  const score = weightedScore(kpis);
  const totalKpis = kpis.length;
  const achieved  = kpis.filter(k => k.status === "ACHIEVED").length;
  const onTrack   = kpis.filter(k => k.status === "ON_TRACK").length;
  const atRisk    = kpis.filter(k => k.status === "AT_RISK").length;
  const missed    = kpis.filter(k => k.status === "MISSED").length;
  const na        = kpis.filter(k => k.status === "NA").length;

  // KPI vs Competency split detection
  const competencyKpis = kpis.filter(k => k.category === "Competency");
  const performanceKpis = kpis.filter(k => k.category !== "Competency");
  const hasEvalSplit = competencyKpis.length > 0 && performanceKpis.length > 0;
  const kpiScore   = weightedScore(performanceKpis);
  const compScore  = weightedScore(competencyKpis);
  const kpiWeight  = performanceKpis.reduce((s, k) => s + Number(k.weight), 0);
  const compWeight = competencyKpis.reduce((s, k) => s + Number(k.weight), 0);

  // Categorize KPIs
  const catMap = new Map<string, EmployeeKpi[]>();
  for (const k of kpis) {
    if (!catMap.has(k.category)) catMap.set(k.category, []);
    catMap.get(k.category)!.push(k);
  }
  const cats = Array.from(catMap.entries()).sort((a, b) => b[1].length - a[1].length);

  // Score color
  const scoreColor = score === null ? "#94a3b8"
    : score >= 90 ? "#4ade80"
    : score >= 70 ? "#60a5fa"
    : score >= 50 ? "#fb923c"
    : "#f87171";

  const statusBars = [
    { label: "Achieved", count: achieved, color: "#4ade80", bg: "rgba(74,222,128,0.15)" },
    { label: "On Track", count: onTrack,  color: "#60a5fa", bg: "rgba(96,165,250,0.15)" },
    { label: "At Risk",  count: atRisk,   color: "#fb923c", bg: "rgba(251,146,60,0.15)"  },
    { label: "Missed",   count: missed,   color: "#f87171", bg: "rgba(248,113,113,0.15)" },
    { label: "N/A",      count: na,       color: "#94a3b8", bg: "rgba(148,163,184,0.08)" },
  ];

  return (
    <div className="space-y-4">
      {/* Top row: score + status breakdown */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Weighted Score */}
        <div className="roblox-card p-5 flex flex-col items-center justify-center text-center">
          <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">
            {hasEvalSplit ? "Final Eval Score" : "Overall Score"}
          </div>
          <div className="text-5xl font-display font-black leading-none" style={{ color: scoreColor }}>
            {score !== null ? `${score}%` : "—"}
          </div>
          <div className="text-[10px] text-muted-foreground mt-2">Weighted Achievement</div>
          <div className="mt-3 w-full bg-white/5 rounded-full h-2 overflow-hidden">
            <div className="h-2 rounded-full transition-all duration-500"
              style={{ width: `${Math.min(score ?? 0, 100)}%`, background: scoreColor }} />
          </div>
          {hasEvalSplit && (
            <div className="mt-3 w-full space-y-1.5 text-left">
              <div className="text-[9px] font-black text-muted-foreground uppercase tracking-wider mb-1.5 text-center">Breakdown</div>
              {[
                { label: `KPIs (${kpiWeight.toFixed(0)}%)`, score: kpiScore, color: "#60a5fa" },
                { label: `Competencies (${compWeight.toFixed(0)}%)`, score: compScore, color: "#a78bfa" },
              ].map(s => (
                <div key={s.label}>
                  <div className="flex justify-between text-[9px] mb-0.5">
                    <span style={{ color: s.color }} className="font-black">{s.label}</span>
                    <span className="font-mono" style={{ color: s.color }}>{s.score !== null ? `${s.score}%` : "—"}</span>
                  </div>
                  <div className="w-full bg-white/5 rounded-full h-1.5">
                    <div className="h-1.5 rounded-full" style={{ width: `${s.score ?? 0}%`, background: s.color }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Status breakdown */}
        <div className="roblox-card p-5 sm:col-span-2">
          <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-3">Status Breakdown</div>
          <div className="space-y-2">
            {statusBars.map(s => (
              <div key={s.label} className="flex items-center gap-3">
                <div className="text-[10px] font-black w-16 text-right" style={{ color: s.color }}>{s.label}</div>
                <div className="flex-1 bg-white/5 rounded-full h-5 overflow-hidden relative">
                  <div className="h-5 rounded-full transition-all duration-500 flex items-center"
                    style={{
                      width: totalKpis > 0 ? `${(s.count / totalKpis) * 100}%` : "0%",
                      background: s.bg,
                      borderRight: s.count > 0 ? `2px solid ${s.color}` : "none",
                      minWidth: s.count > 0 ? "2rem" : "0"
                    }}>
                    {s.count > 0 && (
                      <span className="text-[9px] font-black pl-2" style={{ color: s.color }}>{s.count}</span>
                    )}
                  </div>
                </div>
                <div className="text-[10px] text-muted-foreground w-14 text-right">
                  {totalKpis > 0 ? `${Math.round((s.count / totalKpis) * 100)}%` : "0%"}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Category breakdown */}
      {cats.length > 0 && (
        <div className="roblox-card p-5">
          <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-3">By Category</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {cats.map(([cat, catKpis]) => {
              const catScore = weightedScore(catKpis);
              const catColor = catScore === null ? "#94a3b8"
                : catScore >= 90 ? "#4ade80"
                : catScore >= 70 ? "#60a5fa"
                : catScore >= 50 ? "#fb923c"
                : "#f87171";
              const achCount = catKpis.filter(k => k.status === "ACHIEVED").length;
              const onTrackCount = catKpis.filter(k => k.status === "ON_TRACK").length;
              const hasIssue = catKpis.some(k => k.status === "AT_RISK" || k.status === "MISSED");
              return (
                <div key={cat} className="rounded-xl border border-border bg-white/[0.02] p-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-1">
                    <div className="text-[10px] font-black text-foreground leading-tight">{cat}</div>
                    {hasIssue && <span className="text-[8px] font-black text-orange-400 bg-orange-400/10 rounded-full px-1.5 py-0.5">⚠</span>}
                  </div>
                  <div className="text-lg font-display font-black leading-none" style={{ color: catColor }}>
                    {catScore !== null ? `${catScore}%` : "—"}
                  </div>
                  <div className="text-[9px] text-muted-foreground">
                    {catKpis.length} KPI{catKpis.length !== 1 ? "s" : ""} · {achCount + onTrackCount} on track
                  </div>
                  <div className="w-full bg-white/5 rounded-full h-1 overflow-hidden">
                    <div className="h-1 rounded-full transition-all"
                      style={{ width: `${Math.min(catScore ?? 0, 100)}%`, background: catColor }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Per-KPI progress */}
      <div className="roblox-card p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">KPI Progress</div>
          <button onClick={onAdd} className="roblox-btn roblox-btn-blue text-xs flex items-center gap-1.5 py-1.5 px-3">
            <Plus size={12} /> Add KPI
          </button>
        </div>
        <div className="space-y-2.5">
          {kpis.map(k => {
            const ach = achievement(k);
            const pct = ach !== null ? Math.min(ach, 100) : null;
            const s = STATUSES[k.status] ?? STATUSES["NA"];
            return (
              <div key={k.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full flex-shrink-0"
                      style={{ color: s.color, background: s.bg }}>{s.label}</span>
                    <span className="text-xs font-black text-foreground truncate">{k.title}</span>
                  </div>
                  <div className="text-[10px] font-mono text-muted-foreground flex-shrink-0">
                    {k.actual !== null && k.actual !== undefined ? `${Number(k.actual)}` : "—"}
                    <span className="text-[8px]"> / {Number(k.target)}{k.unit}</span>
                    {pct !== null && <span className="ml-1 font-black" style={{ color: s.color }}>{pct}%</span>}
                  </div>
                </div>
                <div className="w-full bg-white/5 rounded-full h-1.5 overflow-hidden">
                  <div className="h-1.5 rounded-full transition-all duration-500"
                    style={{ width: `${pct ?? 0}%`, background: s.color, opacity: 0.8 }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── Employee KPI Table ───────────────────────────────────────────────────────
function KpiTable({ kpis, canEdit, onEdit, onDelete, onDeleteAll }: {
  kpis: EmployeeKpi[]; canEdit: boolean;
  onEdit: (k: EmployeeKpi) => void; onDelete: (k: EmployeeKpi) => void;
  onDeleteAll?: () => Promise<void>;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  if (!kpis.length) return (
    <div className="py-8 text-center text-sm text-muted-foreground font-bold">
      No KPIs entered for this period.
    </div>
  );

  const score = weightedScore(kpis);
  const totalWeight = kpis.filter(k => k.status !== "NA").reduce((s, k) => s + Number(k.weight), 0);

  return (
    <div className="space-y-3">
      {/* Summary row */}
      <div className="flex flex-wrap gap-3">
        {[
          { label: "Total KPIs", value: kpis.length, color: "#94a3b8" },
          { label: "Achieved",   value: kpis.filter(k => k.status === "ACHIEVED").length, color: "#4ade80" },
          { label: "On Track",   value: kpis.filter(k => k.status === "ON_TRACK").length,  color: "#60a5fa" },
          { label: "At Risk",    value: kpis.filter(k => k.status === "AT_RISK").length,   color: "#fb923c" },
          { label: "Missed",     value: kpis.filter(k => k.status === "MISSED").length,    color: "#f87171" },
        ].map(s => (
          <div key={s.label} className="roblox-card px-4 py-2.5 flex items-center gap-2.5 min-w-[100px]">
            <div className="w-2 h-2 rounded-full" style={{ background: s.color }} />
            <div>
              <div className="text-xs font-black text-foreground">{s.value}</div>
              <div className="text-[9px] text-muted-foreground">{s.label}</div>
            </div>
          </div>
        ))}
        {score !== null && (
          <div className="roblox-card px-4 py-2.5 flex items-center gap-2.5 bg-primary/10 border-primary/30 min-w-[120px]">
            <TrendingUp className="w-4 h-4 text-primary" />
            <div>
              <div className="text-xs font-black text-primary">{score}%</div>
              <div className="text-[9px] text-muted-foreground">Weighted Score ({totalWeight}% weight)</div>
            </div>
          </div>
        )}
      </div>

      {/* KPI rows */}
      <div className="roblox-card overflow-hidden">
        {/* Delete-all confirm strip */}
        {confirmClear && (
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-destructive/10 border-b border-destructive/30">
            <p className="text-xs font-bold text-destructive">
              Delete all {kpis.length} KPI{kpis.length !== 1 ? "s" : ""} for this period? This cannot be undone.
            </p>
            <div className="flex gap-2 flex-shrink-0">
              <button onClick={() => setConfirmClear(false)}
                className="roblox-btn text-xs py-1 px-2">Cancel</button>
              <button
                disabled={clearing}
                onClick={async () => {
                  setClearing(true);
                  await onDeleteAll?.();
                  setClearing(false);
                  setConfirmClear(false);
                }}
                className="roblox-btn roblox-btn-red text-xs py-1 px-2 flex items-center gap-1 disabled:opacity-40">
                {clearing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                {clearing ? "Deleting…" : "Delete All"}
              </button>
            </div>
          </div>
        )}
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-white/[0.02]">
              <th className="text-left px-4 py-3 text-muted-foreground font-bold">KPI</th>
              <th className="text-left px-3 py-3 text-muted-foreground font-bold">Category</th>
              <th className="text-center px-3 py-3 text-muted-foreground font-bold">Target</th>
              <th className="text-center px-3 py-3 text-muted-foreground font-bold">Actual</th>
              <th className="text-center px-3 py-3 text-muted-foreground font-bold">Achievement</th>
              <th className="text-center px-3 py-3 text-muted-foreground font-bold">Weight</th>
              <th className="text-center px-3 py-3 text-muted-foreground font-bold">Status</th>
              {canEdit && (
                <th className="px-3 py-3 text-right">
                  {onDeleteAll && !confirmClear && (
                    <button onClick={() => setConfirmClear(true)}
                      className="text-[9px] font-black text-destructive/60 hover:text-destructive flex items-center gap-1 ml-auto transition-colors">
                      <Trash2 className="w-3 h-3" /> Clear All
                    </button>
                  )}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {kpis.map((k, i) => {
              const ach = achievement(k);
              return (
                <tr key={k.id} className={cn("border-b border-border/40 hover:bg-white/[0.02] transition-colors",
                  i % 2 === 0 ? "" : "bg-white/[0.01]")}>
                  <td className="px-4 py-3">
                    <div className="font-black text-foreground">{k.title}</div>
                    {k.notes && <div className="text-muted-foreground text-[10px] mt-0.5 line-clamp-1">{k.notes}</div>}
                  </td>
                  <td className="px-3 py-3 text-muted-foreground">{k.category}</td>
                  <td className="px-3 py-3 text-center font-mono text-foreground">
                    {Number(k.target).toLocaleString()} <span className="text-muted-foreground text-[10px]">{k.unit}</span>
                  </td>
                  <td className="px-3 py-3 text-center font-mono text-foreground">
                    {k.actual !== null && k.actual !== undefined
                      ? <>{Number(k.actual).toLocaleString()} <span className="text-muted-foreground text-[10px]">{k.unit}</span></>
                      : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-3 text-center"><ScoreChip pct={ach} /></td>
                  <td className="px-3 py-3 text-center text-muted-foreground font-mono">{Number(k.weight)}%</td>
                  <td className="px-3 py-3 text-center"><StatusBadge status={k.status} /></td>
                  {canEdit && (
                    <td className="px-3 py-3">
                      <div className="flex gap-1 justify-end">
                        <button onClick={() => onEdit(k)}
                          className="w-6 h-6 rounded bg-white/10 hover:bg-primary/20 flex items-center justify-center text-muted-foreground hover:text-primary">
                          <Edit2 className="w-3 h-3" />
                        </button>
                        <button onClick={() => onDelete(k)}
                          className="w-6 h-6 rounded bg-white/10 hover:bg-destructive/20 flex items-center justify-center text-muted-foreground hover:text-destructive">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Manager / Admin Team View ────────────────────────────────────────────────
function TeamView({ kpis, canEdit, isAdmin, period, year, periodNum, onEdit, onDelete, onAddForEmployee, onNameChanged }: {
  kpis: EmployeeKpi[]; canEdit: boolean; isAdmin: boolean; period: string; year: number; periodNum: number;
  onEdit: (k: EmployeeKpi) => void; onDelete: (k: EmployeeKpi) => void;
  onAddForEmployee?: (userId: number, userName: string) => void;
  onNameChanged?: () => void;
}) {
  const [expanded,    setExpanded]    = useState<number | null>(null);
  const [renamingId,  setRenamingId]  = useState<number | null>(null);
  const [renameVal,   setRenameVal]   = useState("");
  const [renameBusy,  setRenameBusy]  = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  async function submitRename(userId: number) {
    const name = renameVal.trim();
    if (!name) { setRenameError("Name cannot be empty"); return; }
    setRenameBusy(true); setRenameError(null);
    try {
      const res = await fetch(`${API}/api/users/${userId}`, {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: name }),
      });
      if (!res.ok) { const d = await res.json(); setRenameError(d.message ?? "Failed to rename"); return; }
      setRenamingId(null);
      onNameChanged?.();
    } finally { setRenameBusy(false); }
  }

  // Group by user
  const userMap = new Map<number, { name: string; avatar: string; email: string; kpis: EmployeeKpi[] }>();
  for (const k of kpis) {
    if (!userMap.has(k.user_id)) {
      userMap.set(k.user_id, { name: k.username, avatar: k.avatar_emoji ?? "🧑‍💻", email: k.email, kpis: [] });
    }
    userMap.get(k.user_id)!.kpis.push(k);
  }
  const users = Array.from(userMap.entries()).map(([id, data]) => ({ id, ...data }));

  const periodLabel = PERIOD_NAMES[period]?.(periodNum) ?? `Period ${periodNum}`;

  if (!users.length) return (
    <div className="roblox-card py-16 text-center">
      <div className="text-3xl mb-2">🎯</div>
      <p className="font-black text-muted-foreground">No KPI data entered for {periodLabel} {year}.</p>
      <p className="text-xs text-muted-foreground mt-1">Employees can add their KPIs from the same page.</p>
    </div>
  );

  // Dept-level summary
  const allDeptKpis = users.flatMap(u => u.kpis);
  const deptScore   = weightedScore(allDeptKpis);

  return (
    <div className="space-y-4">
      {/* Dept-level stats */}
      <div className="flex flex-wrap gap-3">
        {[
          { label: "Team Members",      value: users.length,                                                icon: "👥", color: "#94a3b8" },
          { label: "Total KPIs",        value: allDeptKpis.length,                                         icon: "🎯", color: "#60a5fa" },
          { label: "Achieved",          value: allDeptKpis.filter(k => k.status === "ACHIEVED").length,    icon: "✅", color: "#4ade80" },
          { label: "At Risk / Missed",  value: allDeptKpis.filter(k => ["AT_RISK","MISSED"].includes(k.status)).length, icon: "⚠️", color: "#f87171" },
        ].map(s => (
          <div key={s.label} className="roblox-card px-4 py-3 flex items-center gap-3">
            <span className="text-xl">{s.icon}</span>
            <div>
              <div className="text-sm font-black" style={{ color: s.color }}>{s.value}</div>
              <div className="text-[10px] text-muted-foreground">{s.label}</div>
            </div>
          </div>
        ))}
        {deptScore !== null && (
          <div className="roblox-card px-4 py-3 flex items-center gap-3 bg-primary/10 border-primary/30">
            <span className="text-xl">📊</span>
            <div>
              <div className="text-sm font-black text-primary">{deptScore}%</div>
              <div className="text-[10px] text-muted-foreground">Dept Weighted Score</div>
            </div>
          </div>
        )}
      </div>

      {/* Employee rows */}
      {users.map(u => {
        const score = weightedScore(u.kpis);
        const isOpen = expanded === u.id;
        const statusCounts = {
          ACHIEVED: u.kpis.filter(k => k.status === "ACHIEVED").length,
          ON_TRACK: u.kpis.filter(k => k.status === "ON_TRACK").length,
          AT_RISK:  u.kpis.filter(k => k.status === "AT_RISK").length,
          MISSED:   u.kpis.filter(k => k.status === "MISSED").length,
        };
        return (
          <div key={u.id} className="roblox-card overflow-hidden">
            <button
              className="group w-full flex items-center justify-between px-5 py-4 text-left hover:bg-white/[0.02] transition-colors"
              onClick={() => setExpanded(isOpen ? null : u.id)}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-lg flex-shrink-0">
                  {u.avatar}
                </div>
                <div>
                  {renamingId === u.id ? (
                    <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                      <input
                        autoFocus
                        className="rpg-input text-sm py-0.5 px-2 h-7 w-40"
                        value={renameVal}
                        onChange={e => { setRenameVal(e.target.value); setRenameError(null); }}
                        onKeyDown={e => {
                          if (e.key === "Enter") submitRename(u.id);
                          if (e.key === "Escape") setRenamingId(null);
                        }}
                      />
                      <button
                        disabled={renameBusy}
                        onClick={() => submitRename(u.id)}
                        className="w-6 h-6 rounded-md bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 flex items-center justify-center disabled:opacity-40"
                      >
                        {renameBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                      </button>
                      <button
                        onClick={() => { setRenamingId(null); setRenameError(null); }}
                        className="w-6 h-6 rounded-md bg-white/5 text-muted-foreground hover:bg-white/10 flex items-center justify-center"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      {renameError && <span className="text-[10px] text-destructive">{renameError}</span>}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <div className="font-black text-sm text-foreground">{u.name}</div>
                      {isAdmin && (
                        <button
                          onClick={e => { e.stopPropagation(); setRenamingId(u.id); setRenameVal(u.name); setRenameError(null); }}
                          className="w-5 h-5 rounded flex items-center justify-center text-muted-foreground/40 hover:text-muted-foreground hover:bg-white/[0.06] transition-colors opacity-0 group-hover:opacity-100"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                  <div className="text-[10px] text-muted-foreground">{u.email}</div>
                </div>
                <div className="flex gap-1.5 ml-3">
                  {Object.entries(statusCounts).filter(([,v]) => v > 0).map(([k, v]) => (
                    <span key={k} className="text-[9px] font-black px-2 py-0.5 rounded-full border"
                      style={{ color: STATUSES[k].color, background: STATUSES[k].bg, borderColor: STATUSES[k].border }}>
                      {v} {STATUSES[k].label}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-3 flex-shrink-0">
                {canEdit && onAddForEmployee && (
                  <button
                    onClick={e => { e.stopPropagation(); onAddForEmployee(u.id, u.name); }}
                    className="roblox-btn roblox-btn-blue text-[10px] py-1 px-2.5 flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add KPI
                  </button>
                )}
                <div className="text-right hidden sm:block">
                  {score !== null ? (
                    <>
                      <div className="text-sm font-black" style={{
                        color: score >= 95 ? "#4ade80" : score >= 90 ? "#60a5fa" : score >= 70 ? "#fb923c" : "#f87171"
                      }}>{score}%</div>
                      <div className="text-[9px] text-muted-foreground">Weighted</div>
                    </>
                  ) : (
                    <div className="text-xs text-muted-foreground font-bold">{u.kpis.length} KPI{u.kpis.length !== 1 ? "s" : ""}</div>
                  )}
                </div>
                {isOpen ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
              </div>
            </button>
            {isOpen && (
              <div className="border-t border-border px-5 py-4">
                <KpiTable
                  kpis={u.kpis}
                  canEdit={canEdit}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  onDeleteAll={canEdit ? async () => {
                    await fetch(`${API}/api/employee-kpis/bulk`, {
                      method: "DELETE",
                      credentials: "include",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ user_id: u.id, period, year, period_number: periodNum }),
                    });
                    onNameChanged?.();
                  } : undefined}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Confirm Delete ───────────────────────────────────────────────────────────
function ConfirmDelete({ label, onClose, onConfirm }: { label: string; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-sm z-10 p-6 text-center">
        <div className="text-4xl mb-3">⚠️</div>
        <h2 className="font-black text-lg mb-2">Delete KPI?</h2>
        <p className="text-sm text-muted-foreground mb-5">
          Remove <strong className="text-foreground">"{label}"</strong>? This cannot be undone.
        </p>
        <div className="flex gap-3">
          <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
          <button disabled={busy} className="roblox-btn roblox-btn-red flex-1" onClick={async () => {
            setBusy(true); await onConfirm(); setBusy(false);
          }}>
            {busy ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Period Selector ──────────────────────────────────────────────────────────
function PeriodSelector({ period, year, periodNum, onChange }: {
  period: string; year: number; periodNum: number;
  onChange: (p: string, y: number, n: number) => void;
}) {
  const maxPNum = period === "weekly" ? 52 : period === "monthly" ? 12 : 4;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex rounded-xl border border-border overflow-hidden">
        {PERIODS.map(p => (
          <button key={p.value} onClick={() => onChange(p.value, year, 1)}
            className={cn("px-4 py-2 text-xs font-black transition-colors",
              period === p.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
            {p.label}
          </button>
        ))}
      </div>
      <select className="rpg-input text-sm py-2" value={year}
        onChange={e => onChange(period, Number(e.target.value), periodNum)}>
        {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
      </select>
      <select className="rpg-input text-sm py-2" value={periodNum}
        onChange={e => onChange(period, year, Number(e.target.value))}>
        {Array.from({ length: maxPNum }, (_, i) => i + 1).map(n => (
          <option key={n} value={n}>{PERIOD_NAMES[period]?.(n) ?? n}</option>
        ))}
      </select>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export function EmployeeKpisPage() {
  const { user } = useAuth();
  const isAdmin   = user?.role === "SUPER_ADMIN";
  const isManager = user?.role === "MANAGER";
  const canSeeTeam = isAdmin || isManager;

  const isEmployee = user?.role === "EMPLOYEE";
  const now = new Date();
  const [tab,       setTab]       = useState<"my" | "team">("my");
  const [period,    setPeriod]    = useState("quarterly");
  const [year,      setYear]      = useState(now.getFullYear());
  const [periodNum, setPeriodNum] = useState(Math.ceil((now.getMonth() + 1) / 3));
  const [deptFilter, setDeptFilter] = useState<string>("");
  const [depts,     setDepts]     = useState<Dept[]>([]);
  const [kpis,      setKpis]      = useState<EmployeeKpi[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [editing,    setEditing]    = useState<EmployeeKpi | null | "new">(null);
  const [deleting,   setDeleting]   = useState<EmployeeKpi | null>(null);
  const [forEmployee, setForEmployee] = useState<{ userId: number; userName: string } | null>(null);
  const [showImport, setShowImport] = useState(false);

  const isTeamTab = canSeeTeam && tab === "team";
  const [viewMode, setViewMode] = useState<"dashboard" | "table">("dashboard");

  // Load departments for admin filter
  useEffect(() => {
    if (!isAdmin) return;
    fetch(`${API}/api/departments`, { credentials: "include" })
      .then(r => r.ok ? r.json() : [])
      .then(setDepts)
      .catch(() => {});
  }, [isAdmin]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        period, year: String(year), period_number: String(periodNum),
      });
      // "My KPIs" tab — always scope to own entries only
      if (!isTeamTab) params.set("userId", String(user?.id));
      // Team tab with admin dept filter
      if (isTeamTab && isAdmin && deptFilter) params.set("departmentId", deptFilter);
      const res = await fetch(`${API}/api/employee-kpis?${params}`, { credentials: "include" });
      if (res.ok) setKpis(await res.json());
    } finally { setLoading(false); }
  }, [period, year, periodNum, deptFilter, isAdmin, isTeamTab, user?.id]);

  useEffect(() => { load(); }, [load]);

  function changePeriod(p: string, y: number, n: number) {
    setPeriod(p); setYear(y); setPeriodNum(n);
  }

  async function doDelete(k: EmployeeKpi) {
    await fetch(`${API}/api/employee-kpis/${k.id}`, { method: "DELETE", credentials: "include" });
    setDeleting(null);
    await load();
  }

  const periodLabel = PERIOD_NAMES[period]?.(periodNum) ?? `Period ${periodNum}`;

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            {isTeamTab
              ? <><span className="text-primary">Team</span> KPI Dashboard</>
              : <><span className="text-primary">My</span> KPIs</>
            }
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {isTeamTab
              ? "Your department's individual performance — managers see their team only"
              : "Log and track your personal KPIs by period"}
          </p>
        </div>
        {/* Add / Import buttons: visible for managers/admins on My tab */}
        {!isTeamTab && !isEmployee && (
          <div className="flex items-center gap-2 self-start">
            <button onClick={() => setShowImport(true)} className="roblox-btn flex items-center gap-2 text-sm">
              <Upload size={14} /> Import Excel
            </button>
            <button onClick={() => setEditing("new")} className="roblox-btn roblox-btn-blue flex items-center gap-2">
              <Plus size={15} /> Add KPI
            </button>
          </div>
        )}
      </div>

      {/* Tab switcher — only for managers/admins */}
      {canSeeTeam && (
        <div className="flex rounded-xl border border-border overflow-hidden w-fit">
          <button onClick={() => setTab("my")}
            className={cn("px-5 py-2.5 text-sm font-black flex items-center gap-2 transition-colors",
              tab === "my" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
            🎯 My HR KPIs
          </button>
          <button onClick={() => setTab("team")}
            className={cn("px-5 py-2.5 text-sm font-black flex items-center gap-2 transition-colors border-l border-border",
              tab === "team" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
            👥 Team Dashboard
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <PeriodSelector period={period} year={year} periodNum={periodNum} onChange={changePeriod} />
        {isTeamTab && isAdmin && depts.length > 0 && (
          <select className="rpg-input text-sm py-2" value={deptFilter} onChange={e => setDeptFilter(e.target.value)}>
            <option value="">All Departments</option>
            {depts.map(d => <option key={d.id} value={String(d.id)}>{d.name}</option>)}
          </select>
        )}
      </div>

      {/* Current period label */}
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
      ) : isTeamTab ? (
        <TeamView
          kpis={kpis}
          canEdit={isAdmin}
          isAdmin={isAdmin}
          period={period} year={year} periodNum={periodNum}
          onEdit={setEditing}
          onDelete={setDeleting}
          onAddForEmployee={isAdmin ? (userId, userName) => {
            setForEmployee({ userId, userName });
            setEditing("new");
          } : undefined}
          onNameChanged={load}
        />
      ) : (
        <div className="space-y-4">
          {kpis.length === 0 ? (
            <div className="roblox-card py-16 text-center">
              <div className="text-4xl mb-3">🎯</div>
              <p className="font-black text-muted-foreground">No KPIs for {periodLabel} {year}</p>
              {isEmployee ? (
                <p className="text-xs text-muted-foreground mt-1">Your manager will add KPIs for you to track here.</p>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground mt-1">Click "Add KPI" to log your performance targets.</p>
                  <button onClick={() => setEditing("new")} className="roblox-btn roblox-btn-blue mt-4 mx-auto flex items-center gap-2">
                    <Plus size={14} /> Add Your First KPI
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* View toggle + Add button (managers/admins only) */}
              <div className="flex items-center justify-between">
                <div className="flex rounded-xl border border-border overflow-hidden w-fit">
                  <button onClick={() => setViewMode("dashboard")}
                    className={cn("px-4 py-2 text-xs font-black flex items-center gap-1.5 transition-colors",
                      viewMode === "dashboard" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
                    📊 Dashboard
                  </button>
                  <button onClick={() => setViewMode("table")}
                    className={cn("px-4 py-2 text-xs font-black flex items-center gap-1.5 transition-colors border-l border-border",
                      viewMode === "table" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
                    📋 Table
                  </button>
                </div>
                {!isEmployee && (
                  <div className="flex items-center gap-2">
                    <button onClick={() => setShowImport(true)} className="roblox-btn flex items-center gap-2 text-sm">
                      <Upload size={13} /> Import Excel
                    </button>
                    <button onClick={() => setEditing("new")} className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm">
                      <Plus size={13} /> Add KPI
                    </button>
                  </div>
                )}
              </div>

              {viewMode === "dashboard"
                ? <KpiDashboard kpis={kpis} onAdd={!isEmployee ? () => setEditing("new") : undefined} />
                : <KpiTable kpis={kpis} canEdit={!isEmployee} onEdit={setEditing} onDelete={setDeleting} />
              }
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      {editing !== null && (
        <KpiModal
          kpi={editing === "new" ? undefined : editing}
          defaultPeriod={period} defaultYear={year} defaultPNum={periodNum}
          onClose={() => { setEditing(null); setForEmployee(null); }}
          onSaved={async () => { setEditing(null); setForEmployee(null); await load(); }}
          forUserId={forEmployee?.userId}
          forUserName={forEmployee?.userName}
        />
      )}
      {deleting && (
        <ConfirmDelete
          label={deleting.title}
          onClose={() => setDeleting(null)}
          onConfirm={() => doDelete(deleting)}
        />
      )}
      {showImport && (
        <EmployeeKpiImportModal
          period={period}
          year={year}
          periodNum={periodNum}
          onClose={() => setShowImport(false)}
          onApplied={async () => { setShowImport(false); await load(); }}
        />
      )}
    </div>
  );
}
