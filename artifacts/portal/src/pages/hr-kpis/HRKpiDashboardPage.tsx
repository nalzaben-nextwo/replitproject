import React, { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth-context";
import {
  Loader2, TrendingUp, Users, CheckCircle, Clock,
  AlertTriangle, PenLine, BarChart3, RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import { toast } from "@/hooks/use-toast";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");
const HR_COLOR = "#818cf8";

// ─── Types ────────────────────────────────────────────────────────────────────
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
  setup: { cohort_size: number; leadership_count: number };
  odooSource?: "odoo" | "manual" | "error" | "unconfigured";
  odooError?: string | null;
  odooAsOf?: string | null;
  odooCohort?: number | null;
}

function SourceBadge({ scorecard }: { scorecard: ScorecardData }) {
  const src = scorecard.odooSource ?? "manual";
  const when = scorecard.odooAsOf ? new Date(scorecard.odooAsOf).toLocaleString() : null;
  const map: Record<string, { label: string; cls: string; title: string }> = {
    odoo:         { label: "● Live · Reins",     cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30", title: when ? `HR1/HR2/HR4 from Odoo, as of ${when}` : "HR1/HR2/HR4 from Odoo" },
    manual:       { label: "● Manual entry",     cls: "bg-amber-500/15 text-amber-400 border-amber-500/30",       title: "Odoo not applied - showing manually-entered values" },
    unconfigured: { label: "● Manual (no Reins)", cls: "bg-amber-500/15 text-amber-400 border-amber-500/30",       title: "Odoo integration not configured" },
    error:        { label: "● Sync error",       cls: "bg-rose-500/15 text-rose-400 border-rose-500/30",          title: scorecard.odooError ? `Odoo sync failed: ${scorecard.odooError}` : "Odoo sync failed - showing manual values" },
  };
  const b = map[src] ?? map.manual;
  return (
    <span title={b.title} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black border whitespace-nowrap ${b.cls}`}>
      {b.label}
    </span>
  );
}

// ─── KPI metadata ─────────────────────────────────────────────────────────────
const KPI_META: Record<number, { emoji: string; color: string; code: string; note?: string }> = {
  1: { emoji: "👥", color: "#10b981", code: "HR1", note: "Q1≥97% · Q2≥95% · Q3≥92% · Q4≥90%" },
  2: { emoji: "🎓", color: "#6366f1", code: "HR2", note: "Q1 N/A · Q2≥95% · Q3≥92% · Q4≥90%" },
  3: { emoji: "⏱️", color: "#f59e0b", code: "HR3", note: "100% notified within 2 hrs" },
  4: { emoji: "🏆", color: "#8b5cf6", code: "HR4", note: "100% leaders retained" },
  5: { emoji: "📄", color: "#0ea5e9", code: "HR5", note: "100% on-time + accurate" },
  6: { emoji: "💬", color: "#ec4899", code: "HR6", note: "Q2 & Q4 only — survey deployed" },
  7: { emoji: "📋", color: "#f97316", code: "HR7", note: "Q1: 5 docs · Q2-Q4: 9 docs" },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
function scorePct(score: number | null) {
  if (score === null) return null;
  return parseFloat((score * 100).toFixed(1));
}

function healthTier(pct: number | null) {
  if (pct === null) return { label: "No Data",  color: "#94a3b8", bg: "#94a3b815" };
  if (pct >= 95)    return { label: "On Target", color: "#4ade80", bg: "#4ade8015" };
  if (pct >= 80)    return { label: "Healthy",   color: "#60a5fa", bg: "#60a5fa15" };
  if (pct >= 60)    return { label: "At Risk",   color: "#fb923c", bg: "#fb923c15" };
  return                   { label: "Critical",  color: "#f87171", bg: "#f8717115" };
}

function ScoreGauge({ pct, color, size = 72 }: { pct: number | null; color: string; size?: number }) {
  const r    = (size - 12) / 2;
  const circ = 2 * Math.PI * r;
  const dash = (pct !== null ? Math.min(pct, 100) / 100 : 0) * circ;
  return (
    <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={8} />
      <circle cx={size/2} cy={size/2} r={r} fill="none"
        stroke={pct !== null ? color : "#94a3b8"} strokeWidth={8}
        strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
        style={{ transition: "stroke-dasharray 0.8s ease", filter: pct !== null ? `drop-shadow(0 0 6px ${color}88)` : "none" }} />
    </svg>
  );
}

// ─── KPI Card ─────────────────────────────────────────────────────────────────
function KpiCard({ kpi, quarter }: { kpi: KpiScore; quarter: number }) {
  const meta   = KPI_META[kpi.id] ?? { emoji: "📊", color: HR_COLOR, code: `HR${kpi.id}` };
  const qKey   = `q${quarter}` as keyof typeof kpi;
  const score  = kpi[qKey] as number | null;
  const pct    = scorePct(score);
  const tier   = healthTier(pct);
  const ytdPct = scorePct((kpi.ytdByQuarter as Record<string, number | null>)[String(quarter)] ?? null);
  return (
    <div className="roblox-card p-4 flex flex-col gap-3 hover:border-primary/30 transition-all duration-200">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 mb-1">
            <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded border"
              style={{ color: meta.color, borderColor: `${meta.color}44`, background: `${meta.color}12` }}>
              {meta.code}
            </span>
            <span className="text-[10px] font-black px-1.5 py-0.5 rounded"
              style={{ color: tier.color, background: tier.bg }}>
              {tier.label}
            </span>
          </div>
          <p className="text-xs font-bold text-foreground leading-snug">{kpi.name}</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">Weight: {(kpi.weight * 100).toFixed(0)}%</p>
        </div>
        <div className="relative flex-shrink-0">
          <ScoreGauge pct={pct} color={meta.color} size={64} />
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-xs font-black" style={{ color: pct !== null ? meta.color : "#94a3b8" }}>
              {pct !== null ? `${pct}%` : "N/A"}
            </span>
          </div>
        </div>
      </div>
      <div className="space-y-1.5">
        {meta.note && (
          <p className="text-[10px] text-muted-foreground/60 leading-tight">{meta.note}</p>
        )}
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
            style={{ width: `${Math.min(pct, 100)}%`, background: meta.color, boxShadow: `0 0 8px ${meta.color}66` }} />
        </div>
      )}
    </div>
  );
}

// ─── Quarterly Comparison Table ───────────────────────────────────────────────
function QuarterlyTable({ scorecard }: { scorecard: ScorecardData }) {
  const quarters = [1, 2, 3, 4] as const;
  return (
    <div className="roblox-card overflow-hidden">
      <div className="px-5 py-3 border-b border-border bg-white/[0.02]">
        <span className="font-black text-sm text-foreground">Quarterly Scorecard — {scorecard.year}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-white/[0.015]">
              <th className="text-left px-4 py-2.5 text-muted-foreground font-bold w-8">Code</th>
              <th className="text-left px-3 py-2.5 text-muted-foreground font-bold">KPI</th>
              <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Wt.</th>
              {quarters.map(q => (
                <th key={q} className="text-center px-3 py-2.5 text-muted-foreground font-bold">
                  Q{q}
                  {scorecard.hasData[`q${q}` as keyof typeof scorecard.hasData] && (
                    <span className="ml-1 text-[9px] text-primary/60">●</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {scorecard.kpiScores.map((kpi, i) => {
              const meta = KPI_META[kpi.id] ?? { emoji: "📊", color: HR_COLOR, code: `HR${kpi.id}` };
              return (
                <tr key={kpi.id} className={cn("border-b border-border/40", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                  <td className="px-4 py-2.5">
                    <span className="font-mono font-black text-[10px]" style={{ color: meta.color }}>{meta.code}</span>
                  </td>
                  <td className="px-3 py-2.5 text-foreground font-medium max-w-[180px] truncate">{kpi.name}</td>
                  <td className="px-3 py-2.5 text-center font-black" style={{ color: HR_COLOR }}>
                    {(kpi.weight * 100).toFixed(0)}%
                  </td>
                  {quarters.map(q => {
                    const qk = `q${q}` as keyof typeof kpi;
                    const s = kpi[qk] as number | null;
                    const p = scorePct(s);
                    const t = healthTier(p);
                    return (
                      <td key={q} className="px-3 py-2.5 text-center">
                        {p !== null ? (
                          <span className="font-black text-xs" style={{ color: t.color }}>{p}%</span>
                        ) : (
                          <span className="text-muted-foreground/30 text-xs">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr className="border-t-2 border-border bg-white/[0.03]">
              <td colSpan={3} className="px-4 py-2.5 font-black text-xs text-foreground">Overall Weighted</td>
              {quarters.map(q => {
                const total = (scorecard.weightedTotals as Record<string, number | null>)[`q${q}`];
                const p = scorePct(total);
                const t = healthTier(p);
                return (
                  <td key={q} className="px-3 py-2.5 text-center">
                    {p !== null ? (
                      <span className="font-black text-xs px-1.5 py-0.5 rounded"
                        style={{ color: t.color, background: t.bg }}>{p}%</span>
                    ) : (
                      <span className="text-muted-foreground/30 text-xs">—</span>
                    )}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export function HRKpiDashboardPage() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const canEdit = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [syncing, setSyncing] = useState(false);

  const syncFromOdoo = async () => {
    setSyncing(true);
    try {
      const res = await fetch(`${API}/api/odoo/sync?year=${year}`, { method: "POST", credentials: "include" });
      const data = (await res.json().catch(() => ({}))) as { message?: string; metrics?: { headcount?: number; attendanceRecords?: number; leaveDays?: number } };
      if (!res.ok) throw new Error(data.message ?? `HTTP ${res.status}`);
      toast({
        title: "Reins sync complete",
        description: `Headcount ${data.metrics?.headcount ?? "?"} | ${data.metrics?.attendanceRecords ?? 0} attendance records | ${data.metrics?.leaveDays ?? 0} leave days`,
      });
    } catch (e) {
      toast({ title: "Odoo sync failed", description: e instanceof Error ? e.message : "Unknown error", variant: "destructive" });
    } finally {
      setSyncing(false);
    }
  };
  const [quarter, setQuarter] = useState<1 | 2 | 3 | 4>(
    Math.ceil((now.getMonth() + 1) / 3) as 1 | 2 | 3 | 4
  );
  const autoSwitched = useRef<number | null>(null);

  const { data: scorecard, isLoading, error } = useQuery<ScorecardData>({
    queryKey: ["hr-scorecard", year],
    queryFn: async () => {
      const res = await fetch(`${API}/api/hr-ops/scorecard?year=${year}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load scorecard");
      return res.json();
    },
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!scorecard) return;
    if (autoSwitched.current === year) return;
    const hd = scorecard.hasData as Record<string, boolean>;
    const qsWithData = ([1, 2, 3, 4] as const).filter(q => hd[`q${q}`]);
    if (qsWithData.length === 0) return;
    autoSwitched.current = year;
    if (!hd[`q${quarter}`]) {
      setQuarter(Math.max(...qsWithData) as 1 | 2 | 3 | 4);
    }
  }, [scorecard, year, quarter]);

  const qKey = `q${quarter}` as "q1" | "q2" | "q3" | "q4";
  const hasQData = scorecard ? (scorecard.hasData as Record<string, boolean>)[qKey] : false;
  const weightedTotal = scorecard ? (scorecard.weightedTotals as Record<string, number | null>)[qKey] : null;
  const totalPct = scorePct(weightedTotal);
  const overallTier = healthTier(totalPct);
  const kpisWithData = scorecard?.kpiScores.filter(k => (k as unknown as Record<string, unknown>)[qKey] !== null).length ?? 0;

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            <span style={{ color: HR_COLOR }}>HR</span> KPI Dashboard
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Human Resources Operations · 7 KPIs · {year}
          </p>
          {scorecard && <div className="mt-2"><SourceBadge scorecard={scorecard} /></div>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
              onClick={syncFromOdoo}
              disabled={syncing}
              className="rpg-input text-sm py-1.5 px-3 flex items-center gap-2 disabled:opacity-50"
              title="Pull HR data from Reins (headcount, attendance, leaves, payroll)"
            >
              <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
              {syncing ? "Syncing..." : "Reins Sync"}
            </button>
            <select value={year} onChange={e => { setYear(Number(e.target.value)); autoSwitched.current = null; }}
            className="rpg-input text-sm py-1.5 px-3 pr-8">
            {[2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          {([1, 2, 3, 4] as const).map(q => (
            <button key={q} onClick={() => setQuarter(q)}
              className={cn("px-4 py-1.5 rounded-lg text-sm font-bold border transition-all",
                quarter === q
                  ? "bg-primary/20 text-primary border-primary/40"
                  : "bg-card text-muted-foreground border-border hover:border-primary/30"
              )}>
              Q{q}
              {scorecard?.hasData[`q${q}` as keyof typeof scorecard.hasData] && (
                <span className="ml-1.5 w-1.5 h-1.5 rounded-full bg-primary inline-block" />
              )}
            </button>
          ))}
          {canEdit && (
            <button onClick={() => navigate("/hr-kpis/data")}
              className="flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-bold border transition-all bg-card text-muted-foreground border-border hover:border-primary/30 hover:text-foreground">
              <PenLine className="w-3.5 h-3.5" /> Enter Data
            </button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="animate-spin text-primary w-8 h-8" />
        </div>
      ) : error ? (
        <div className="roblox-card px-5 py-8 text-center border-destructive/30 bg-destructive/5">
          <AlertTriangle className="w-8 h-8 text-destructive/70 mx-auto mb-2" />
          <p className="text-sm font-bold text-destructive">Failed to load scorecard data.</p>
        </div>
      ) : !scorecard ? null : (
        <div className="space-y-5">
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
              <div className="flex gap-5 flex-wrap text-center">
                {[
                  { label: "KPIs with Data", val: `${kpisWithData}/7`,
                    icon: <CheckCircle className="w-4 h-4" />, color: "#4ade80" },
                  { label: "Cohort Size", val: (scorecard.odooCohort ?? scorecard.setup.cohort_size) ? String(scorecard.odooCohort ?? scorecard.setup.cohort_size) : "—",
                    icon: <Users className="w-4 h-4" />, color: "#60a5fa" },
                  { label: "YTD Score", val: scorecard.ytdTotal !== null
                    ? `${scorePct(scorecard.ytdTotal)}%` : "—",
                    icon: <TrendingUp className="w-4 h-4" />, color: HR_COLOR },
                  { label: "Quarter", val: `Q${quarter} / ${year}`,
                    icon: <Clock className="w-4 h-4" />, color: "#f59e0b" },
                ].map(({ label, val, icon, color }) => (
                  <div key={label} className="flex flex-col items-center gap-1.5">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border"
                      style={{ background: `${color}18`, borderColor: `${color}33`, color }}>{icon}</div>
                    <div className="text-lg font-black text-foreground">{val}</div>
                    <div className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">{label}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* No-data notice */}
          {!hasQData && (
            <div className="roblox-card px-6 py-5 border-dashed"
              style={{ borderColor: `${HR_COLOR}55`, background: `${HR_COLOR}08` }}>
              <div className="flex items-start gap-4">
                <div className="text-2xl flex-shrink-0">📂</div>
                <div>
                  <p className="font-black text-sm text-foreground">No data entered for Q{quarter} {year}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Use the <strong>Enter Data</strong> button above to upload KPI data for this quarter.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* KPI cards */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <BarChart3 className="w-4 h-4" style={{ color: HR_COLOR }} />
              <span className="font-black text-sm text-foreground">KPI Scores — Q{quarter} {year}</span>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {scorecard.kpiScores.map(kpi => (
                <KpiCard key={kpi.id} kpi={kpi} quarter={quarter} />
              ))}
            </div>
          </div>

          {/* Quarterly comparison table */}
          <QuarterlyTable scorecard={scorecard} />

          {/* KPI framework */}
          <div className="roblox-card overflow-hidden">
            <div className="px-5 py-3 border-b border-border bg-white/[0.02]">
              <span className="font-black text-sm text-foreground">HR KPI Framework — Weights & Targets</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left px-4 py-2.5 text-muted-foreground font-bold">Code</th>
                    <th className="text-left px-3 py-2.5 text-muted-foreground font-bold">KPI Name</th>
                    <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Weight</th>
                    <th className="text-left px-3 py-2.5 text-muted-foreground font-bold">Standard Target</th>
                    <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Frequency</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    { code: "HR1", name: "Existing Employee Retention",             weight: "30%", target: "Q1≥97% / Q2≥95% / Q3≥92% / Q4≥90%",        freq: "Monthly → Quarterly" },
                    { code: "HR2", name: "New Employee Retention (Post-Probation)", weight: "15%", target: "Q2≥95% / Q3≥92% / Q4≥90%",                  freq: "Quarterly"           },
                    { code: "HR3", name: "Resignation Notification SLA (2hr)",      weight: "10%", target: "100% notified within 2 hours",               freq: "Per event"           },
                    { code: "HR4", name: "Leadership Retention",                    weight: "10%", target: "100% retained",                              freq: "Quarterly"           },
                    { code: "HR5", name: "Timesheet Submission to Finance",         weight: "10%", target: "100% on-time + accurate",                    freq: "Monthly"             },
                    { code: "HR6", name: "Employee Engagement Survey",              weight: "10%", target: "≥70% response + deployed + action plan",     freq: "Q2 & Q4 only"        },
                    { code: "HR7", name: "HR Process Doc & Audit Compliance",       weight: "15%", target: "Q1:5 docs / Q2-Q4:9 docs + Effective audit", freq: "Quarterly + Annual"  },
                  ].map((row, i) => (
                    <tr key={row.code} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                      <td className="px-4 py-2.5">
                        <span className="font-black font-mono text-[11px]"
                          style={{ color: KPI_META[i + 1]?.color ?? HR_COLOR }}>{row.code}</span>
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
      )}
    </div>
  );
}
