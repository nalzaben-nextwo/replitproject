import React, { useState, useEffect, useCallback } from "react";
import { useLocation } from "wouter";
import { Loader2, RefreshCw, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { useAuth } from "@/hooks/use-auth-context";

const API = import.meta.env.VITE_API_BASE_URL ?? "";

// ─── Types ────────────────────────────────────────────────────────────────────

interface KpiDef {
  id: number; code: string; name: string; weight: number; target: string;
}

interface KpiScore extends KpiDef {
  q1: number | null; q2: number | null; q3: number | null; q4: number | null;
  ytd: number | null; ytdByQuarter: Record<number, number | null>;
}

interface SalesSetup {
  year: number; annual_target: number;
  q1_target: number; q2_target: number; q3_target: number; q4_target: number;
  active_sales_reps: number; baseline_deal_size: number;
}

interface Scorecard {
  year: number;
  setup: SalesSetup | null;
  kpiDefs: KpiDef[];
  kpiScores: KpiScore[];
  weightedTotals: Record<string, number | null>;
  ytd: number | null;
  ytdQ: number;
  quarterHasData: Record<number, boolean>;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const CURRENT_YEAR = new Date().getFullYear();
const CURRENT_Q    = Math.ceil((new Date().getMonth() + 1) / 3);
const YEAR_OPTIONS = [CURRENT_YEAR - 1, CURRENT_YEAR, CURRENT_YEAR + 1];

function pct(v: number | null): string {
  if (v === null) return "—";
  return `${Math.round(v * 100)}%`;
}

function scoreColor(v: number | null): string {
  if (v === null) return "text-muted-foreground";
  if (v >= 0.9)  return "text-emerald-400";
  if (v >= 0.75) return "text-amber-400";
  return "text-rose-400";
}

function scoreBg(v: number | null): string {
  if (v === null) return "bg-zinc-800/40";
  if (v >= 0.9)  return "bg-emerald-500/15 border-emerald-500/30";
  if (v >= 0.75) return "bg-amber-500/15 border-amber-500/30";
  return "bg-rose-500/15 border-rose-500/30";
}

function ScoreGauge({ value, size = 80 }: { value: number | null; size?: number }) {
  const r  = (size - 12) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const dashOffset = value !== null ? circumference * (1 - Math.min(value, 1)) : circumference;
  const color = value === null ? "#52525b" : value >= 0.9 ? "#34d399" : value >= 0.75 ? "#f59e0b" : "#f43f5e";

  return (
    <svg width={size} height={size} className="transform -rotate-90">
      <circle cx={cx} cy={cy} r={r} stroke="#27272a" strokeWidth="8" fill="none" />
      <circle
        cx={cx} cy={cy} r={r}
        stroke={color} strokeWidth="8" fill="none"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        strokeLinecap="round"
        style={{ transition: "stroke-dashoffset 0.6s ease" }}
      />
    </svg>
  );
}

function KpiCard({ kpi, quarter }: { kpi: KpiScore; quarter: number }) {
  const val = (kpi as unknown as Record<string, unknown>)[`q${quarter}`] as number | null;
  return (
    <div className={`roblox-card p-4 border ${scoreBg(val)}`}>
      <div className="flex items-center justify-between mb-3">
        <div>
          <span className="text-[10px] font-black text-muted-foreground">{kpi.code}</span>
          <p className="text-xs font-bold text-foreground mt-0.5 leading-tight">{kpi.name}</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">{kpi.target}</p>
        </div>
        <div className="relative flex-shrink-0">
          <ScoreGauge value={val} size={64} />
          <div className="absolute inset-0 flex items-center justify-center">
            <span className={`text-xs font-black rotate-90 ${scoreColor(val)}`}>
              {pct(val)}
            </span>
          </div>
        </div>
      </div>
      <div className="flex gap-1 mt-2">
        {[1, 2, 3, 4].map(q => {
          const qv = (kpi as unknown as Record<string, unknown>)[`q${q}`] as number | null;
          return (
            <div key={q}
              className={`flex-1 h-1.5 rounded-full ${qv !== null
                ? qv >= 0.9 ? "bg-emerald-400" : qv >= 0.75 ? "bg-amber-400" : "bg-rose-400"
                : "bg-zinc-700"}`}
              title={`Q${q}: ${pct(qv)}`}
            />
          );
        })}
      </div>
    </div>
  );
}

function WeightedScoreBanner({ scorecard, quarter }: { scorecard: Scorecard; quarter: number }) {
  const total = scorecard.weightedTotals[`q${quarter}`];
  const color = scoreColor(total);
  const trend = total !== null && total >= 0.9 ? "up" : total !== null && total >= 0.75 ? "neutral" : "down";
  const Icon  = trend === "up" ? TrendingUp : trend === "down" ? TrendingDown : Minus;

  return (
    <div className={`roblox-card p-5 border ${scoreBg(total)}`}>
      <div className="flex items-center gap-6">
        <div className="relative">
          <ScoreGauge value={total} size={100} />
          <div className="absolute inset-0 flex items-center justify-center">
            <span className={`text-lg font-black rotate-90 ${color}`}>{pct(total)}</span>
          </div>
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <Icon size={16} className={color} />
            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              Q{quarter} Weighted Score
            </span>
          </div>
          <p className={`text-3xl font-black ${color}`}>{pct(total)}</p>
          <p className="text-xs text-muted-foreground mt-1">
            {total === null
              ? "No data for this quarter yet."
              : total >= 0.9 ? "Excellent — all targets on track."
              : total >= 0.75 ? "Good — some KPIs need attention."
              : "Below target — immediate action required."}
          </p>
        </div>
        <div className="hidden sm:block text-right">
          <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">Quarter Summary</p>
          <div className="space-y-1 text-xs">
            {scorecard.kpiScores.map(k => {
              const qv = (k as unknown as Record<string, unknown>)[`q${quarter}`] as number | null;
              return (
                <div key={k.id} className="flex items-center gap-2 justify-end">
                  <span className="text-muted-foreground truncate max-w-[120px]">{k.name}</span>
                  <span className={`font-black w-10 text-right ${scoreColor(qv)}`}>{pct(qv)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function SalesKpiDashboardPage() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const canManage = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";

  const [year,    setYear]    = useState(CURRENT_YEAR);
  const [quarter, setQuarter] = useState(CURRENT_Q);
  const [scorecard, setScorecard] = useState<Scorecard | null>(null);
  const [loading,   setLoading]   = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `${API}/api/sales-ops/scorecard?year=${year}&quarter=${quarter}`,
        { credentials: "include" }
      );
      if (res.ok) setScorecard(await res.json());
    } finally { setLoading(false); }
  }, [year, quarter]);

  useEffect(() => { load(); }, [load]);

  const hasData = scorecard?.quarterHasData[quarter] ?? false;

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground flex items-center gap-2">
            💰 Sales KPI Dashboard
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track your sales performance across all 8 core KPIs.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select value={year} onChange={e => setYear(Number(e.target.value))}
            className="rpg-input text-sm px-3 py-1.5 w-24">
            {YEAR_OPTIONS.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <select value={quarter} onChange={e => setQuarter(Number(e.target.value))}
            className="rpg-input text-sm px-3 py-1.5 w-20">
            {[1,2,3,4].map(q => <option key={q} value={q}>Q{q}</option>)}
          </select>
          <button onClick={load}
            className="roblox-btn roblox-btn-ghost flex items-center gap-1.5 text-xs">
            <RefreshCw size={12} /> Refresh
          </button>
          {canManage && (
            <button onClick={() => setLocation("/sales-kpis/data")}
              className="roblox-btn roblox-btn-blue text-xs">
              📊 Data Entry
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-24 text-muted-foreground">
          <Loader2 className="animate-spin mr-2" size={20} /> Loading scorecard…
        </div>
      ) : !scorecard ? (
        <div className="roblox-card py-16 text-center text-muted-foreground">
          Failed to load scorecard. Please try again.
        </div>
      ) : !hasData ? (
        <div className="roblox-card py-16 text-center">
          <div className="text-5xl mb-4">📊</div>
          <p className="text-foreground font-bold mb-1">No data for Q{quarter} {year}</p>
          <p className="text-sm text-muted-foreground">
            {canManage
              ? "Go to Data Entry to add monthly sales data for this quarter."
              : "Contact your Sales manager to add data for this quarter."}
          </p>
          {canManage && (
            <button onClick={() => setLocation("/sales-kpis/data")}
              className="roblox-btn roblox-btn-blue text-sm mt-4">
              Go to Data Entry →
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Weighted Score Banner */}
          <WeightedScoreBanner scorecard={scorecard} quarter={quarter} />

          {/* Setup Info */}
          {scorecard.setup && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: "Q Target",        val: `$${Number(([scorecard.setup.q1_target, scorecard.setup.q2_target, scorecard.setup.q3_target, scorecard.setup.q4_target][quarter - 1])).toLocaleString()}` },
                { label: "Annual Target",   val: `$${Number(scorecard.setup.annual_target).toLocaleString()}` },
                { label: "Sales Reps",      val: String(scorecard.setup.active_sales_reps) },
                { label: "Baseline Deal",   val: `$${Number(scorecard.setup.baseline_deal_size).toLocaleString()}` },
              ].map(item => (
                <div key={item.label} className="roblox-card p-4 text-center">
                  <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">{item.label}</p>
                  <p className="text-lg font-black text-foreground mt-1">{item.val}</p>
                </div>
              ))}
            </div>
          )}

          {/* KPI Cards Grid */}
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-3">
              KPI Breakdown — Q{quarter} {year}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {scorecard.kpiScores.map(kpi => (
                <KpiCard key={kpi.id} kpi={kpi} quarter={quarter} />
              ))}
            </div>
          </div>

          {/* Weight table */}
          <div className="roblox-card overflow-x-auto">
            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground px-4 pt-4 pb-2">
              Full Year Breakdown
            </p>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-4 py-2 text-muted-foreground font-bold">KPI</th>
                  <th className="text-right px-3 py-2 text-muted-foreground font-bold w-14">Wt</th>
                  {[1,2,3,4].map(q => (
                    <th key={q} className={`text-right px-3 py-2 font-bold w-16 ${q === quarter ? "text-amber-400" : "text-muted-foreground"}`}>
                      Q{q}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {scorecard.kpiScores.map((k, i) => (
                  <tr key={k.id} className={`border-b border-border/50 ${i % 2 === 0 ? "bg-white/[0.01]" : ""}`}>
                    <td className="px-4 py-2">
                      <span className="font-black text-[10px] text-muted-foreground mr-2">{k.code}</span>
                      {k.name}
                    </td>
                    <td className="text-right px-3 py-2 text-muted-foreground">{Math.round(k.weight * 100)}%</td>
                    {[1,2,3,4].map(q => {
                      const v = (k as unknown as Record<string, unknown>)[`q${q}`] as number | null;
                      return (
                        <td key={q} className={`text-right px-3 py-2 font-bold ${scoreColor(v)} ${q === quarter ? "bg-amber-500/5" : ""}`}>
                          {pct(v)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="border-t-2 border-border bg-white/[0.02]">
                  <td className="px-4 py-2 font-black">Weighted Total</td>
                  <td className="text-right px-3 py-2 text-muted-foreground">100%</td>
                  {[1,2,3,4].map(q => {
                    const v = scorecard.weightedTotals[`q${q}`] ?? null;
                    return (
                      <td key={q} className={`text-right px-3 py-2 font-black ${scoreColor(v)} ${q === quarter ? "bg-amber-500/5" : ""}`}>
                        {pct(v)}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
