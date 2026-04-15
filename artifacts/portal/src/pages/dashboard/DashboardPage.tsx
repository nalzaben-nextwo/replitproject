import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth-context";
import { Loader2, ChevronDown, ChevronUp, TrendingUp, Users, Shield, Briefcase } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  GUILD_CONFIGS,
  getBossHealthTier,
  formatActual,
  formatTarget,
  currentQuarter,
  quarterLabel,
  type GuildScore,
} from "@/lib/kpiEngine";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

interface QuarterKpiRow {
  key: string;
  label: string;
  weight: number;
  target: number;
  unit: string;
  actual: number;
  progressPct: number;
  weightedScore: number;
  hasData: boolean;
}

interface QuarterData {
  quarter: number;
  bossHealthPct: number;
  hasData: boolean;
  kpis: QuarterKpiRow[];
}

interface DeptScorecard {
  id: string;
  label: string;
  emoji: string;
  quarters: QuarterData[];
  ytdScore: number | null;
}

interface ScorecardResponse {
  year: number;
  guilds: DeptScorecard[];
}

const DEPT_INFO: Record<string, { icon: React.ReactNode; desc: string; color: string }> = {
  "Sales": {
    icon: <Briefcase className="w-5 h-5" />,
    desc: "New revenue, logos, margin & pipeline",
    color: "#f59e0b",
  },
  "Account Management": {
    icon: <Users className="w-5 h-5" />,
    desc: "Retention, upsell, collection & satisfaction",
    color: "#6366f1",
  },
  "HR Operations": {
    icon: <Shield className="w-5 h-5" />,
    desc: "Workforce stability, compliance & engagement",
    color: "#10b981",
  },
};

function scoreDot(pct: number, hasData: boolean) {
  if (!hasData) return <span className="w-2.5 h-2.5 rounded-full bg-muted-foreground/30 inline-block" title="No data" />;
  if (pct >= 90) return <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block shadow-[0_0_6px_#4ade8088]" title={`${pct.toFixed(0)}%`} />;
  if (pct >= 70) return <span className="w-2.5 h-2.5 rounded-full bg-blue-400 inline-block" title={`${pct.toFixed(0)}%`} />;
  if (pct >= 50) return <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" title={`${pct.toFixed(0)}%`} />;
  return <span className="w-2.5 h-2.5 rounded-full bg-red-400 inline-block shadow-[0_0_6px_#f8717188]" title={`${pct.toFixed(0)}%`} />;
}

function HealthBar({ pct, color }: { pct: number; color: string }) {
  const tier = getBossHealthTier(pct);
  const barWidth = Math.min(100, (pct / 150) * 100);
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs font-black tracking-widest" style={{ color: tier.color }}>
          {tier.label}
        </span>
        <span className="text-sm font-black" style={{ color: tier.color }}>{pct.toFixed(1)}%</span>
      </div>
      <div className="h-3 rounded-full bg-white/5 overflow-hidden border border-white/10">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{
            width: `${barWidth}%`,
            background: `linear-gradient(90deg, ${color}88, ${color})`,
            boxShadow: `0 0 10px ${color}66`,
          }}
        />
      </div>
    </div>
  );
}

function DeptCard({ dept, quarter }: { dept: DeptScorecard; quarter: number }) {
  const [expanded, setExpanded] = useState(true);
  const info = DEPT_INFO[dept.id] ?? { color: "#94a3b8", desc: "", icon: null };

  // When quarter === 0 ("All"), aggregate across all quarters with data
  const allQuarters = dept.quarters.filter(q => q.hasData);
  const isAll = quarter === 0;
  const qData = isAll ? undefined : dept.quarters.find(q => q.quarter === quarter);
  const hasData = isAll ? allQuarters.length > 0 : (qData?.hasData ?? false);
  const health = isAll
    ? (allQuarters.length > 0 ? allQuarters.reduce((s, q) => s + q.bossHealthPct, 0) / allQuarters.length : 0)
    : (qData?.bossHealthPct ?? 0);
  const tier = getBossHealthTier(hasData ? health : 0);

  // For "All": merge KPI rows by averaging progressPct/actual across quarters
  const allKpis = isAll && hasData
    ? (() => {
        const map = new Map<string, { key: string; label: string; weight: number; target: number; unit: string; progressSum: number; actualSum: number; count: number }>();
        for (const qd of allQuarters) {
          for (const kpi of qd.kpis) {
            if (!kpi.hasData) continue;
            const existing = map.get(kpi.key);
            if (existing) {
              existing.progressSum += kpi.progressPct;
              existing.actualSum += kpi.actual;
              existing.count += 1;
            } else {
              map.set(kpi.key, { key: kpi.key, label: kpi.label, weight: kpi.weight, target: kpi.target, unit: kpi.unit ?? "", progressSum: kpi.progressPct, actualSum: kpi.actual, count: 1 });
            }
          }
        }
        return Array.from(map.values()).map(v => ({
          key: v.key, label: v.label, weight: v.weight, target: v.target,
          actual: v.actualSum / v.count, progressPct: v.progressSum / v.count, hasData: true,
        }));
      })()
    : null;

  return (
    <div
      className="roblox-card overflow-hidden"
      style={{ borderColor: hasData ? `${info.color}44` : undefined }}
    >
      {/* Header */}
      <div
        className="px-5 py-4 flex items-center justify-between cursor-pointer select-none"
        style={{ background: `linear-gradient(135deg, ${info.color}18, transparent)` }}
        onClick={() => setExpanded(e => !e)}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-xl font-black border"
            style={{ background: `${info.color}22`, borderColor: `${info.color}44`, color: info.color }}
          >
            {dept.emoji}
          </div>
          <div>
            <div className="font-black text-base text-foreground">{dept.label}</div>
            <div className="text-xs text-muted-foreground">{info.desc}</div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {!hasData ? (
            <span className="text-xs text-muted-foreground font-bold bg-white/5 px-3 py-1 rounded-full border border-border">
              No data yet
            </span>
          ) : (
            <span
              className="text-xs font-black px-3 py-1 rounded-full border"
              style={{ color: tier.color, borderColor: `${tier.color}44`, background: `${tier.color}15` }}
            >
              {tier.label} · {health.toFixed(0)}%
            </span>
          )}
          <div className="text-muted-foreground">
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </div>
        </div>
      </div>

      {/* Health bar */}
      {hasData && (
        <div className="px-5 pb-2">
          <HealthBar pct={health} color={info.color} />
        </div>
      )}

      {/* KPI Table */}
      {expanded && (
        <div className="border-t border-border">
          {!hasData ? (
            <div className="px-5 py-8 text-center">
              <div className="text-3xl mb-2">📊</div>
              <div className="text-sm font-bold text-muted-foreground">{isAll ? "No KPI data entered for any quarter" : "No KPI data entered for this quarter"}</div>
              <div className="text-xs text-muted-foreground/60 mt-1">Data will appear here once metrics are recorded</div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-white/[0.02]">
                    <th className="text-left px-4 py-2.5 text-muted-foreground font-bold uppercase tracking-wider">Code</th>
                    <th className="text-left px-3 py-2.5 text-muted-foreground font-bold uppercase tracking-wider">KPI</th>
                    <th className="text-right px-3 py-2.5 text-muted-foreground font-bold uppercase tracking-wider">Weight</th>
                    <th className="text-right px-3 py-2.5 text-muted-foreground font-bold uppercase tracking-wider">Target</th>
                    <th className="text-right px-3 py-2.5 text-muted-foreground font-bold uppercase tracking-wider">{isAll ? "Avg Actual" : "Actual"}</th>
                    <th className="text-center px-3 py-2.5 text-muted-foreground font-bold uppercase tracking-wider">{isAll ? "Avg Score" : "Score"}</th>
                    <th className="text-center px-3 py-2.5 text-muted-foreground font-bold uppercase tracking-wider w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {(isAll ? (allKpis ?? []) : (qData?.kpis ?? [])).map((kpi) => {
                    const cfg = GUILD_CONFIGS.find(g => g.id === dept.id)?.kpis.find(k => k.key === kpi.key);
                    const unit = cfg?.unit ?? "percentage";
                    const scorePct = kpi.hasData
                      ? Math.min(150, (kpi.progressPct))
                      : 0;
                    return (
                      <tr key={kpi.key} className="border-b border-border/50 hover:bg-white/[0.02] transition-colors">
                        <td className="px-4 py-3">
                          <span className="font-black text-primary/80 font-mono">{kpi.key}</span>
                        </td>
                        <td className="px-3 py-3 text-foreground font-medium max-w-[180px]">
                          <span className="line-clamp-2">{kpi.label}</span>
                        </td>
                        <td className="px-3 py-3 text-right text-muted-foreground font-bold">
                          {(kpi.weight * 100).toFixed(0)}%
                        </td>
                        <td className="px-3 py-3 text-right text-muted-foreground font-mono">
                          {formatTarget(kpi.target, unit as "currency" | "count" | "percentage")}
                        </td>
                        <td className="px-3 py-3 text-right font-bold font-mono">
                          {kpi.hasData
                            ? formatActual(kpi.actual, unit as "currency" | "count" | "percentage")
                            : <span className="text-muted-foreground/40">—</span>
                          }
                        </td>
                        <td className="px-3 py-3 text-center">
                          {kpi.hasData ? (
                            <div className="flex items-center gap-1.5 justify-center">
                              <div className="w-16 h-1.5 rounded-full bg-white/10 overflow-hidden">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${Math.min(100, scorePct)}%`,
                                    background: scorePct >= 90 ? "#4ade80" : scorePct >= 70 ? "#60a5fa" : scorePct >= 50 ? "#fb923c" : "#f87171",
                                  }}
                                />
                              </div>
                              <span className="text-[11px] font-black w-10 text-right" style={{
                                color: scorePct >= 90 ? "#4ade80" : scorePct >= 70 ? "#60a5fa" : scorePct >= 50 ? "#fb923c" : "#f87171"
                              }}>
                                {scorePct.toFixed(0)}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-muted-foreground/40 text-[11px]">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center">
                          {scoreDot(kpi.hasData ? scorePct : 0, kpi.hasData)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SummaryCard({ label, value, sub, icon, color }: {
  label: string; value: string; sub?: string; icon: React.ReactNode; color: string;
}) {
  return (
    <div className="roblox-card px-5 py-4 flex items-center gap-4">
      <div
        className="w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 border"
        style={{ background: `${color}20`, borderColor: `${color}40`, color }}
      >
        {icon}
      </div>
      <div>
        <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">{label}</div>
        <div className="text-2xl font-black text-foreground leading-tight">{value}</div>
        {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const now = currentQuarter();
  const [year, setYear] = useState(now.year);
  const [quarter, setQuarter] = useState(now.quarter);

  const { data, isLoading } = useQuery<ScorecardResponse>({
    queryKey: ["scorecard-all", year],
    queryFn: async () => {
      const res = await fetch(`${API}/api/war-room/scorecard?year=${year}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const { data: usersData } = useQuery<{ total: number; active: number; departments: number }>({
    queryKey: ["users-summary"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/users`, { credentials: "include" });
      if (!res.ok) return { total: 0, active: 0, departments: 0 };
      const users = await res.json();
      return {
        total: users.length,
        active: users.filter((u: { employmentStatus?: string }) => u.employmentStatus === "active" || !u.employmentStatus).length,
        departments: new Set(users.map((u: { departmentId?: number }) => u.departmentId).filter(Boolean)).size,
      };
    },
    enabled: user?.role === "SUPER_ADMIN" || user?.role === "MANAGER",
  });

  const scorecard = data?.guilds ?? [];

  const deptsWithData = quarter === 0
    ? scorecard.filter(d => d.quarters.some(q => q.hasData))
    : scorecard.filter(d => d.quarters.find(q => q.quarter === quarter)?.hasData);
  const avgHealth = deptsWithData.length > 0
    ? deptsWithData.reduce((s, d) => {
        if (quarter === 0) {
          const qs = d.quarters.filter(q => q.hasData);
          return s + (qs.length > 0 ? qs.reduce((a, q) => a + q.bossHealthPct, 0) / qs.length : 0);
        }
        const q = d.quarters.find(q => q.quarter === quarter);
        return s + (q?.bossHealthPct ?? 0);
      }, 0) / deptsWithData.length
    : null;

  const overallTier = avgHealth != null ? getBossHealthTier(avgHealth) : null;

  const years = [now.year - 1, now.year, now.year + 1];

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            <span className="text-primary">Dept</span> Analytics
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            KPI performance dashboard · {quarter === 0 ? `All Quarters ${year}` : quarterLabel(year, quarter)}
          </p>
        </div>

        {/* Year / Quarter picker */}
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={year}
            onChange={e => setYear(Number(e.target.value))}
            className="rpg-input text-sm py-1.5 px-3 pr-8"
          >
            {years.map(y => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          {([0, 1, 2, 3, 4] as const).map(q => (
            <button
              key={q}
              onClick={() => setQuarter(q)}
              className={cn(
                "px-4 py-1.5 rounded-lg text-sm font-bold border transition-all",
                quarter === q
                  ? "bg-primary/20 text-primary border-primary/40"
                  : "bg-card text-muted-foreground border-border hover:border-primary/30 hover:text-foreground"
              )}
            >
              {q === 0 ? "All" : `Q${q}`}
            </button>
          ))}
        </div>
      </div>

      {/* Summary row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <SummaryCard
          label="Company Health"
          value={avgHealth != null ? `${avgHealth.toFixed(0)}%` : "—"}
          sub={overallTier?.label ?? "No data"}
          icon={<TrendingUp className="w-5 h-5" />}
          color={overallTier?.color ?? "#94a3b8"}
        />
        <SummaryCard
          label="Departments"
          value={String(scorecard.length)}
          sub={`${deptsWithData.length} with data`}
          icon={<Briefcase className="w-5 h-5" />}
          color="#6366f1"
        />
        <SummaryCard
          label="Guild Members"
          value={usersData ? String(usersData.total) : "—"}
          sub={usersData ? `${usersData.active} active` : undefined}
          icon={<Users className="w-5 h-5" />}
          color="#f59e0b"
        />
        <SummaryCard
          label="KPIs Tracked"
          value={String(GUILD_CONFIGS.reduce((s, g) => s + g.kpis.length, 0))}
          sub={`across ${GUILD_CONFIGS.length} departments`}
          icon={<Shield className="w-5 h-5" />}
          color="#10b981"
        />
      </div>

      {/* Department scorecards */}
      <div className="space-y-4">
        {scorecard.length === 0
          ? GUILD_CONFIGS.map(guild => {
              const empty: DeptScorecard = {
                id: guild.id,
                label: guild.label,
                emoji: guild.emoji,
                quarters: [1, 2, 3, 4].map(q => ({
                  quarter: q,
                  bossHealthPct: 0,
                  hasData: false,
                  kpis: guild.kpis.map(k => ({
                    key: k.key, label: k.label, weight: k.weight,
                    target: k.target, unit: k.unit, actual: 0,
                    progressPct: 0, weightedScore: 0, hasData: false,
                  })),
                })),
                ytdScore: null,
              };
              return <DeptCard key={guild.id} dept={empty} quarter={quarter} />;
            })
          : scorecard.map(dept => (
              <DeptCard key={dept.id} dept={dept} quarter={quarter} />
            ))
        }
      </div>

      {/* KPI legend */}
      <div className="roblox-card px-5 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
        <span className="font-black text-foreground uppercase tracking-wider text-[10px]">Score Legend</span>
        {[
          { color: "#4ade80", label: "≥ 90% — Excellent" },
          { color: "#60a5fa", label: "70–89% — On Track" },
          { color: "#fb923c", label: "50–69% — At Risk" },
          { color: "#f87171", label: "< 50% — Critical" },
        ].map(({ color, label }) => (
          <span key={label} className="flex items-center gap-1.5 font-medium">
            <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: color }} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
