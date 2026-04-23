import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth-context";
import { Loader2, TrendingUp, Users, Shield, AlertTriangle, CheckCircle, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { Link } from "wouter";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

interface KpiSnapshotItem {
  id: number;
  name: string;
  weight: number;
  target: string;
  score: number | null;
  ytd: number | null;
}
interface KpiSnapshot {
  year: number;
  quarter: number;
  kpis: KpiSnapshotItem[];
  weightedTotal: number | null;
  ytdTotal: number | null;
  setup: { cohort_size: number; leadership_count: number };
  hasData: boolean;
}

const KPI_META: Record<number, { emoji: string; color: string; desc: string; code: string }> = {
  1: { emoji: "👥", color: "#10b981", desc: "Existing Employee Retention",             code: "HR1" },
  2: { emoji: "🆕", color: "#6366f1", desc: "New Employee Retention (Post-Probation)", code: "HR2" },
  3: { emoji: "⏱️", color: "#f59e0b", desc: "Resignation Notification SLA (2hr)",      code: "HR3" },
  4: { emoji: "👑", color: "#8b5cf6", desc: "Leadership Retention",                    code: "HR4" },
  5: { emoji: "📄", color: "#0ea5e9", desc: "Timesheet Submission to Finance",          code: "HR5" },
  6: { emoji: "📣", color: "#ec4899", desc: "Employee Engagement Survey",               code: "HR6" },
  7: { emoji: "📋", color: "#f97316", desc: "HR Process Doc & Audit Compliance",        code: "HR7" },
};

function scorePct(score: number | null) {
  if (score === null) return null;
  return parseFloat((score * 100).toFixed(2));
}

function healthTier(pct: number | null): { label: string; color: string; bg: string } {
  if (pct === null) return { label: "No Data", color: "#94a3b8", bg: "#94a3b815" };
  if (pct >= 120) return { label: "Legendary", color: "#fcd34d", bg: "#fcd34d15" };
  if (pct >= 90)  return { label: "On Target",  color: "#4ade80", bg: "#4ade8015" };
  if (pct >= 70)  return { label: "At Risk",    color: "#fb923c", bg: "#fb923c15" };
  return                 { label: "Critical",   color: "#f87171", bg: "#f8717115" };
}

function ScoreGauge({ pct, color, size = 80 }: { pct: number | null; color: string; size?: number }) {
  const radius = (size - 12) / 2;
  const circ = 2 * Math.PI * radius;
  const progress = pct !== null ? Math.min(pct, 150) / 150 : 0;
  const dash = progress * circ;

  return (
    <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={8} />
      <circle
        cx={size / 2} cy={size / 2} r={radius} fill="none"
        stroke={pct !== null ? color : "#94a3b8"}
        strokeWidth={8}
        strokeDasharray={`${dash} ${circ}`}
        strokeLinecap="round"
        style={{ transition: "stroke-dasharray 0.8s ease", filter: pct !== null ? `drop-shadow(0 0 6px ${color}88)` : "none" }}
      />
    </svg>
  );
}

function KpiCard({ kpi, showYtd = true }: { kpi: KpiSnapshotItem; showYtd?: boolean }) {
  const meta = KPI_META[kpi.id] ?? { emoji: "📊", color: "#94a3b8", desc: kpi.name, code: `HR${kpi.id}` };
  const pct = scorePct(kpi.score);
  const tier = healthTier(pct);
  const ytdPct = scorePct(kpi.ytd);

  return (
    <div className="roblox-card p-4 flex flex-col gap-3 hover:border-primary/30 transition-all duration-200 group">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 mb-1">
            <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded border" style={{ color: meta.color, borderColor: `${meta.color}44`, background: `${meta.color}12` }}>
              {meta.code}
            </span>
            <span className="text-[10px] font-black px-1.5 py-0.5 rounded" style={{ color: tier.color, background: tier.bg }}>
              {tier.label}
            </span>
          </div>
          <p className="text-xs font-bold text-foreground leading-snug">{kpi.name}</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">Weight: {(kpi.weight * 100).toFixed(0)}%</p>
        </div>
        <div className="relative flex-shrink-0">
          <ScoreGauge pct={pct} color={meta.color} size={64} />
          <div className="absolute inset-0 flex items-center justify-center" style={{ transform: "rotate(0deg)" }}>
            <span className="text-xs font-black" style={{ color: pct !== null ? meta.color : "#94a3b8" }}>
              {pct !== null ? `${pct}%` : "N/A"}
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-muted-foreground font-bold">Target</span>
          <span className="text-foreground font-bold truncate max-w-[130px] text-right">{kpi.target}</span>
        </div>
        {showYtd && ytdPct !== null && (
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

function SummaryBadge({ label, value, icon, color }: { label: string; value: string; icon: React.ReactNode; color: string }) {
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

export function HRDashboardHome() {
  const { user } = useAuth();
  const canSeeKpis = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";

  const now = new Date();
  const currentQ = Math.ceil((now.getMonth() + 1) / 3);
  const [year, setYear]       = useState(now.getFullYear());
  const [quarter, setQuarter] = useState(currentQ);

  const { data, isLoading } = useQuery<KpiSnapshot>({
    queryKey: ["hr-kpi-snapshot", year, quarter],
    queryFn: async () => {
      const res = await fetch(`${API}/api/hr-ops/kpi-snapshot?year=${year}&quarter=${quarter}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: canSeeKpis,
  });

  const { data: usersData } = useQuery<unknown[]>({
    queryKey: ["users-list"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/users`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: canSeeKpis,
  });

  const totalPct = data?.weightedTotal !== null && data?.weightedTotal !== undefined
    ? Math.round(data.weightedTotal * 100) : null;
  const overallTier = healthTier(totalPct);

  const kpisWithData  = data?.kpis.filter(k => k.score !== null).length ?? 0;
  const kpisTotal     = data?.kpis.length ?? 7;

  if (!canSeeKpis) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl text-foreground"><span className="text-primary">HR</span> Dashboard</h1>
          <p className="text-muted-foreground text-sm mt-1">Welcome to the Nextwo HR Portal</p>
        </div>
        <div className="roblox-card py-20 text-center">
          <div className="text-4xl mb-3">🔒</div>
          <p className="font-black text-muted-foreground">HR KPI data is visible to managers and administrators.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground"><span className="text-primary">HR</span> Dashboard</h1>
          <p className="text-muted-foreground text-sm mt-0.5">HR Operations KPI scorecard · {`Q${quarter} ${year}`}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select value={year} onChange={e => setYear(Number(e.target.value))} className="rpg-input text-sm py-1.5 px-3 pr-8">
            {[2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          {[1, 2, 3, 4].map(q => (
            <button key={q} onClick={() => setQuarter(q)} className={cn(
              "px-4 py-1.5 rounded-lg text-sm font-bold border transition-all",
              quarter === q ? "bg-primary/20 text-primary border-primary/40" : "bg-card text-muted-foreground border-border hover:border-primary/30 hover:text-foreground"
            )}>Q{q}</button>
          ))}
          <Link href="/hr-kpis">
            <button className="roblox-btn roblox-btn-blue text-sm py-1.5 px-4">✏️ Edit KPIs</button>
          </Link>
        </div>
      </div>

      {/* Overall score banner */}
      {!isLoading && (
        <div className="roblox-card px-6 py-5" style={{ borderColor: `${overallTier.color}44`, background: `linear-gradient(135deg, ${overallTier.color}08, transparent)` }}>
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex-1">
              <div className="text-[11px] font-black uppercase tracking-widest text-muted-foreground mb-1">Overall HR Score — Q{quarter} {year}</div>
              <div className="flex items-baseline gap-3">
                <span className="text-5xl font-black" style={{ color: overallTier.color }}>
                  {totalPct !== null ? `${totalPct}%` : "—"}
                </span>
                <span className="text-lg font-black px-3 py-1 rounded-full" style={{ color: overallTier.color, background: overallTier.bg }}>
                  {overallTier.label}
                </span>
              </div>
              <div className="mt-3 h-3 rounded-full bg-white/5 overflow-hidden border border-white/10 max-w-sm">
                <div className="h-full rounded-full transition-all duration-700"
                  style={{
                    width: `${totalPct !== null ? Math.min(totalPct, 150) / 1.5 : 0}%`,
                    background: `linear-gradient(90deg, ${overallTier.color}88, ${overallTier.color})`,
                    boxShadow: `0 0 10px ${overallTier.color}55`,
                  }} />
              </div>
            </div>
            <div className="flex gap-4 flex-wrap text-center">
              {[
                { label: "KPIs with Data", val: `${kpisWithData}/${kpisTotal}`, icon: <CheckCircle className="w-4 h-4" />, color: "#4ade80" },
                { label: "Cohort Size",    val: data?.setup?.cohort_size ?? "—", icon: <Users className="w-4 h-4" />,        color: "#60a5fa" },
                { label: "Leaders",        val: data?.setup?.leadership_count ?? "—", icon: <Shield className="w-4 h-4" />,  color: "#c084fc" },
              ].map(({ label, val, icon, color }) => (
                <div key={label} className="flex flex-col items-center gap-1">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center border" style={{ background: `${color}18`, borderColor: `${color}33`, color }}>{icon}</div>
                  <div className="text-lg font-black text-foreground">{String(val)}</div>
                  <div className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">{label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Summary row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <SummaryBadge label="Total Users" value={usersData ? String(usersData.length) : "—"} icon={<Users className="w-4 h-4" />} color="#6366f1" />
        <SummaryBadge label="YTD Score" value={data?.ytdTotal !== null && data?.ytdTotal !== undefined ? `${Math.round(data.ytdTotal * 100)}%` : "—"} icon={<TrendingUp className="w-4 h-4" />} color="#10b981" />
        <SummaryBadge label="Quarter" value={`Q${quarter} / ${year}`} icon={<Clock className="w-4 h-4" />} color="#f59e0b" />
        <SummaryBadge label="KPI Weight" value="7 KPIs" icon={<AlertTriangle className="w-4 h-4" />} color="#f97316" />
      </div>

      {/* No-data banner when no monthly report uploaded for this quarter */}
      {!isLoading && data && !data.hasData && (
        <div className="roblox-card px-6 py-5 border-dashed" style={{ borderColor: "#f59e0b55", background: "#f59e0b08" }}>
          <div className="flex items-start gap-4">
            <div className="text-2xl flex-shrink-0">📂</div>
            <div>
              <p className="font-black text-sm text-foreground">No data uploaded for Q{quarter} {year}</p>
              <p className="text-xs text-muted-foreground mt-1">
                Upload the {["January–March", "April–June", "July–September", "October–December"][quarter - 1]} HC Monthly Reports to calculate Q{quarter} scores.
              </p>
              <Link href="/hr-kpis">
                <button className="roblox-btn roblox-btn-blue text-xs py-1.5 px-3 mt-3">Upload Monthly Report →</button>
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* KPI grid */}
      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {(data?.kpis ?? Array.from({ length: 7 }, (_, i) => ({
            id: i + 1,
            name: KPI_META[i + 1]?.desc ?? `KPI ${i + 1}`,
            weight: [0.30, 0.15, 0.10, 0.10, 0.10, 0.10, 0.15][i],
            target: "—",
            score: null,
            ytd: null,
          }))).map(kpi => <KpiCard key={kpi.id} kpi={kpi} showYtd={data?.hasData ?? true} />)}
        </div>
      )}

      {/* KPI weight table */}
      <div className="roblox-card overflow-hidden">
        <div className="px-5 py-3 border-b border-border bg-white/[0.02] flex items-center justify-between">
          <span className="font-black text-sm text-foreground">HR KPI Framework — Weights & Targets</span>
          <Link href="/hr-kpis">
            <button className="text-xs text-primary font-bold hover:underline">Enter Data →</button>
          </Link>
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
                { code: "HR1", name: "Existing Employee Retention",             weight: "30%", target: "Q1≥97%, Q2≥95%, Q3≥92%, Q4≥90%",     freq: "Quarterly" },
                { code: "HR2", name: "New Employee Retention (Post-Probation)", weight: "15%", target: "Q2≥95%, Q3≥92%, Q4≥90% (N/A in Q1)", freq: "Quarterly" },
                { code: "HR3", name: "Resignation Notification SLA (2hr)",      weight: "10%", target: "100% within 2 hours",                  freq: "Quarterly" },
                { code: "HR4", name: "Leadership Retention",                    weight: "10%", target: "100% of identified leaders",           freq: "Quarterly" },
                { code: "HR5", name: "Timesheet Submission to Finance",         weight: "10%", target: "100% on-time + error-free",            freq: "Monthly → Quarterly" },
                { code: "HR6", name: "Employee Engagement Survey",              weight: "10%", target: "≥70% response rate, deployed, plan",   freq: "Semi-annual (Q2, Q4)" },
                { code: "HR7", name: "HR Process Doc & Audit Compliance",       weight: "15%", target: "Q1: 5 docs; Q2-Q4: 9 docs + audit",   freq: "Quarterly" },
              ].map((row, i) => (
                <tr key={row.code} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                  <td className="px-4 py-2.5"><span className="font-black font-mono text-primary/80">{row.code}</span></td>
                  <td className="px-3 py-2.5 text-foreground font-medium">{row.name}</td>
                  <td className="px-3 py-2.5 text-center font-black text-primary">{row.weight}</td>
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
}
