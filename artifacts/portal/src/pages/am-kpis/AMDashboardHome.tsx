import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth-context";
import { Loader2, TrendingUp, Building2, AlertTriangle, CheckCircle, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { AMKpiImportModal } from "./AMKpiImportModal";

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
  setup: { baseline_mrr: number; total_clients: number; clients_over_30_days: number };
  hasData: boolean;
}

const AM_COLOR = "#34d399";

const KPI_META: Record<number, { emoji: string; color: string; desc: string; code: string }> = {
  1: { emoji: "📈", color: "#10b981", desc: "Net Revenue Retention (NRR)",       code: "AM1" },
  2: { emoji: "💰", color: "#6366f1", desc: "Upselling Revenue",                 code: "AM2" },
  3: { emoji: "💳", color: "#f59e0b", desc: "Collection On Time",                code: "AM3" },
  4: { emoji: "😊", color: "#8b5cf6", desc: "Client Satisfaction Score",         code: "AM4" },
  5: { emoji: "🤝", color: "#0ea5e9", desc: "Client Engagement (Visits + QBRs)", code: "AM5" },
  6: { emoji: "🏢", color: "#ec4899", desc: "Client Visits (Client to Nextwo)",  code: "AM6" },
  7: { emoji: "🛡️", color: "#f97316", desc: "Stability & Engagement",            code: "AM7" },
  8: { emoji: "📅", color: "#14b8a6", desc: "Payment Terms Improvement",         code: "AM8" },
  9: { emoji: "✅", color: "#a855f7", desc: "Audit Compliance",                  code: "AM9" },
};

function scorePct(score: number | null) {
  if (score === null) return null;
  return parseFloat((score * 100).toFixed(2));
}

function healthTier(pct: number | null): { label: string; color: string; bg: string } {
  if (pct === null) return { label: "No Data", color: "#94a3b8", bg: "#94a3b815" };
  if (pct >= 95)   return { label: "On Target", color: "#4ade80", bg: "#4ade8015" };
  if (pct >= 80)   return { label: "Healthy",   color: "#60a5fa", bg: "#60a5fa15" };
  if (pct >= 60)   return { label: "At Risk",   color: "#fb923c", bg: "#fb923c15" };
  return                  { label: "Critical",  color: "#f87171", bg: "#f8717115" };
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

function KpiCard({ kpi, showYtd = true }: { kpi: KpiSnapshotItem; showYtd?: boolean }) {
  const meta   = KPI_META[kpi.id] ?? { emoji: "📊", color: "#94a3b8", desc: kpi.name, code: `AM${kpi.id}` };
  const pct    = scorePct(kpi.score);
  const tier   = healthTier(pct);
  const ytdPct = scorePct(kpi.ytd);
  return (
    <div className="roblox-card p-4 flex flex-col gap-3 hover:border-primary/30 transition-all duration-200 group">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 mb-1">
            <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded border"
              style={{ color: meta.color, borderColor: `${meta.color}44`, background: `${meta.color}12` }}>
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
          <div className="absolute inset-0 flex items-center justify-center">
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

export function AMDashboardHome() {
  const { user } = useAuth();
  const deptName   = ((user as unknown as { departmentName?: string | null })?.departmentName ?? "").toLowerCase();
  const canSeeKpis = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER" || deptName.includes("account") || deptName === "am";
  const canEdit    = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";

  const now      = new Date();
  const currentQ = Math.ceil((now.getMonth() + 1) / 3);
  const [year, setYear]       = useState(now.getFullYear());
  const [quarter, setQuarter] = useState(currentQ);

  const [showImport, setShowImport] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);
  const queryClient = useQueryClient();

  async function doClearAm() {
    setClearBusy(true);
    try {
      const res = await fetch(`${API}/api/am-ops/quarter`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ year, quarter }),
      });
      if (!res.ok) throw new Error((await res.json()).message ?? "Failed");
      await queryClient.invalidateQueries({ queryKey: ["am-kpi-snapshot"] });
      setConfirmClear(false);
    } catch (err) {
      alert(`Failed to clear: ${(err as Error).message}`);
    } finally {
      setClearBusy(false);
    }
  }

  const { data, isLoading } = useQuery<KpiSnapshot>({
    queryKey: ["am-kpi-snapshot", year, quarter],
    queryFn: async () => {
      const res = await fetch(`${API}/api/am-ops/kpi-snapshot?year=${year}&quarter=${quarter}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: canSeeKpis,
  });

  const totalPct    = data?.weightedTotal !== null && data?.weightedTotal !== undefined
    ? Math.round(data.weightedTotal * 100) : null;
  const overallTier = healthTier(totalPct);
  const kpisWithData = data?.kpis.filter(k => k.score !== null).length ?? 0;
  const kpisTotal    = data?.kpis.length ?? 9;

  if (!canSeeKpis) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            <span style={{ color: AM_COLOR }}>AM</span> Dashboard
          </h1>
          <p className="text-muted-foreground text-sm mt-1">Welcome to the Nextwo AM Portal</p>
        </div>
        <div className="roblox-card py-20 text-center">
          <div className="text-4xl mb-3">🔒</div>
          <p className="font-black text-muted-foreground">AM KPI data is visible to managers and administrators.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            <span style={{ color: AM_COLOR }}>AM</span> Dashboard
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">Account Management KPI scorecard · {`Q${quarter} ${year}`}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select value={year} onChange={e => setYear(Number(e.target.value))} className="rpg-input text-sm py-1.5 px-3 pr-8">
            {[2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          {[1, 2, 3, 4].map(q => (
            <button key={q} onClick={() => setQuarter(q)} className={cn(
              "px-4 py-1.5 rounded-lg text-sm font-bold border transition-all",
              quarter === q
                ? "border-transparent text-white"
                : "bg-card text-muted-foreground border-border hover:border-primary/30 hover:text-foreground"
            )} style={quarter === q ? { background: AM_COLOR, borderColor: AM_COLOR } : {}}>
              Q{q}
            </button>
          ))}
          {canEdit && (
            <button onClick={() => setShowImport(true)} className="roblox-btn roblox-btn-blue text-sm py-1.5 px-4" style={{ background: AM_COLOR, border: `1px solid ${AM_COLOR}` }}>
              ✏️ Edit KPIs
            </button>
          )}
          {canEdit && !confirmClear && (
            <button
              onClick={() => setConfirmClear(true)}
              title={`Clear Q${quarter} ${year} data`}
              className="px-3 py-1.5 rounded-lg border border-border text-muted-foreground hover:border-destructive/50 hover:text-destructive transition-all text-sm font-bold flex items-center gap-1.5">
              🗑️ Clear Q{quarter}
            </button>
          )}
          {canEdit && confirmClear && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-destructive/40 bg-destructive/8">
              <span className="text-xs font-bold text-destructive">Delete all Q{quarter} {year} data?</span>
              <button onClick={doClearAm} disabled={clearBusy}
                className="text-xs font-black text-destructive hover:underline disabled:opacity-50">
                {clearBusy ? "Clearing…" : "Yes, clear"}
              </button>
              <button onClick={() => setConfirmClear(false)}
                className="text-xs font-black text-muted-foreground hover:underline">Cancel</button>
            </div>
          )}
        </div>
      </div>

      {/* Overall score banner */}
      {!isLoading && (
        <div className="roblox-card px-6 py-5"
          style={{ borderColor: `${overallTier.color}44`, background: `linear-gradient(135deg, ${overallTier.color}08, transparent)` }}>
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex-1">
              <div className="text-[11px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                Overall AM Score — Q{quarter} {year}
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
                { label: "KPIs with Data", val: `${kpisWithData}/${kpisTotal}`,                                                                                  icon: <CheckCircle className="w-4 h-4" />, color: "#4ade80" },
                { label: "Total Clients",  val: String(data?.setup?.total_clients ?? "—"),                                                                       icon: <Building2 className="w-4 h-4" />,   color: "#60a5fa" },
                { label: "Baseline MRR",   val: data?.setup?.baseline_mrr ? `${Math.round(Number(data.setup.baseline_mrr) / 1000)}K` : "—",                      icon: <TrendingUp className="w-4 h-4" />,  color: AM_COLOR   },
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
      )}

      {/* Summary row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <SummaryBadge label="Total Clients" value={data?.setup?.total_clients ? String(data.setup.total_clients) : "—"}      icon={<Building2 className="w-4 h-4" />}     color="#6366f1" />
        <SummaryBadge label="YTD Score"     value={data?.ytdTotal !== null && data?.ytdTotal !== undefined ? `${Math.round(data.ytdTotal * 100)}%` : "—"} icon={<TrendingUp className="w-4 h-4" />}    color="#10b981" />
        <SummaryBadge label="Quarter"       value={`Q${quarter} / ${year}`}                                                  icon={<Clock className="w-4 h-4" />}          color="#f59e0b" />
        <SummaryBadge label="KPI Framework" value="9 KPIs"                                                                   icon={<AlertTriangle className="w-4 h-4" />}  color="#f97316" />
      </div>

      {/* No-data banner */}
      {!isLoading && data && !data.hasData && (
        <div className="roblox-card px-6 py-5 border-dashed" style={{ borderColor: `${AM_COLOR}55`, background: `${AM_COLOR}08` }}>
          <div className="flex items-start gap-4">
            <div className="text-2xl flex-shrink-0">📂</div>
            <div>
              <p className="font-black text-sm text-foreground">No data entered for Q{quarter} {year}</p>
              <p className="text-xs text-muted-foreground mt-1">
                Enter the {["January–March", "April–June", "July–September", "October–December"][quarter - 1]} monthly data to calculate Q{quarter} scores.
              </p>
              <button onClick={() => setShowImport(true)} className="roblox-btn roblox-btn-blue text-xs py-1.5 px-3 mt-3" style={{ background: AM_COLOR, border: `1px solid ${AM_COLOR}` }}>
                Enter Monthly Data →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* KPI grid */}
      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {(data?.kpis ?? Array.from({ length: 9 }, (_, i) => ({
            id: i + 1,
            name: KPI_META[i + 1]?.desc ?? `KPI ${i + 1}`,
            weight: [0.20, 0.20, 0.20, 0.10, 0.08, 0.05, 0.07, 0.05, 0.05][i],
            target: "—",
            score: null,
            ytd: null,
          }))).map(kpi => <KpiCard key={kpi.id} kpi={kpi} showYtd={data?.hasData ?? true} />)}
        </div>
      )}

      {/* KPI weight table */}
      <div className="roblox-card overflow-hidden">
        <div className="px-5 py-3 border-b border-border bg-white/[0.02] flex items-center justify-between">
          <span className="font-black text-sm text-foreground">AM KPI Framework — Weights & Targets</span>
          <button onClick={() => setShowImport(true)} className="text-xs font-bold hover:underline" style={{ color: AM_COLOR }}>Enter Data →</button>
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
                { code: "AM1", name: "Net Revenue Retention (NRR)",       weight: "20%", target: "≥100% NRR",                           freq: "Quarterly" },
                { code: "AM2", name: "Upselling Revenue",                 weight: "20%", target: "325K JOD per quarter",                 freq: "Monthly → Quarterly" },
                { code: "AM3", name: "Collection On Time",                weight: "20%", target: "≥90% collected within terms",          freq: "Monthly → Quarterly" },
                { code: "AM4", name: "Client Satisfaction Score",         weight: "10%", target: "≥80% of clients meet target",          freq: "Monthly → Quarterly" },
                { code: "AM5", name: "Client Engagement (Visits + QBRs)", weight: "8%",  target: "100% visits + QBRs (Mar/Jun/Sep/Dec)", freq: "Monthly → Quarterly" },
                { code: "AM6", name: "Client Visits (Client to Nextwo)",  weight: "5%",  target: "≥6 visits/year cumulative",            freq: "Monthly (cumulative)" },
                { code: "AM7", name: "Stability & Engagement",            weight: "7%",  target: "≥95% issues resolved in 5 days",       freq: "Monthly → Quarterly" },
                { code: "AM8", name: "Payment Terms Improvement",         weight: "5%",  target: "4 clients to ≤30 days by year-end",    freq: "Cumulative" },
                { code: "AM9", name: "Audit Compliance",                  weight: "5%",  target: "Effective + ≥90% findings closed",     freq: "Quarterly + Annual (Q4)" },
              ].map((row, i) => (
                <tr key={row.code} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                  <td className="px-4 py-2.5"><span className="font-black font-mono" style={{ color: AM_COLOR }}>{row.code}</span></td>
                  <td className="px-3 py-2.5 text-foreground font-medium">{row.name}</td>
                  <td className="px-3 py-2.5 text-center font-black" style={{ color: AM_COLOR }}>{row.weight}</td>
                  <td className="px-3 py-2.5 text-muted-foreground">{row.target}</td>
                  <td className="px-3 py-2.5 text-center text-muted-foreground">{row.freq}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showImport && (
        <AMKpiImportModal
          year={year}
          quarter={quarter}
          onClose={() => setShowImport(false)}
          onSaved={() => {
            setShowImport(false);
            queryClient.invalidateQueries({ queryKey: ["am-kpi-snapshot"] });
          }}
        />
      )}
    </div>
  );
}
