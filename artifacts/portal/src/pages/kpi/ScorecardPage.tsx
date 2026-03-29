import React, { useState, useEffect, useCallback } from "react";
import { motion } from "framer-motion";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from "recharts";
import { RefreshCw, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatTarget } from "@/lib/kpiEngine";

// ── Types ─────────────────────────────────────────────────────────────────────
interface KpiQuarter {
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

interface QuarterScore {
  quarter: number;
  bossHealthPct: number;
  hasData: boolean;
  kpis: KpiQuarter[];
}

interface GuildScorecard {
  id: string;
  label: string;
  emoji: string;
  quarters: QuarterScore[];
  ytdScore: number | null;
}

interface ScorecardData {
  year: number;
  guilds: GuildScorecard[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function pct(v: number | null): string {
  if (v === null) return "—";
  return `${v.toFixed(1)}%`;
}

function scoreColor(v: number | null): string {
  if (v === null) return "text-muted-foreground";
  if (v >= 90) return "text-emerald-400";
  if (v >= 70) return "text-amber-400";
  return "text-red-400";
}

function scoreBg(v: number | null): string {
  if (v === null) return "";
  if (v >= 90) return "bg-emerald-500/8";
  if (v >= 70) return "bg-amber-500/8";
  return "bg-red-500/8";
}

function StatusDot({ v }: { v: number | null }) {
  const cls = v === null ? "bg-muted" : v >= 90 ? "bg-emerald-500" : v >= 70 ? "bg-amber-500" : "bg-red-500";
  return <span className={cn("inline-block w-2 h-2 rounded-full shrink-0", cls)} />;
}

// ── Summary Cards ─────────────────────────────────────────────────────────────
function SummaryCards({ guilds }: { guilds: GuildScorecard[] }) {
  const avg = (arr: number[]) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
  const ytds = guilds.map(g => g.ytdScore).filter((v): v is number => v !== null);
  const overallYtd = avg(ytds);

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div className="roblox-card p-4 text-center">
        <p className={cn("text-2xl font-black", scoreColor(overallYtd))}>{pct(overallYtd)}</p>
        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mt-1">Company YTD Avg</p>
      </div>
      {guilds.map(g => (
        <div key={g.id} className="roblox-card p-4 text-center">
          <div className="text-xl mb-1">{g.emoji}</div>
          <p className={cn("text-xl font-black", scoreColor(g.ytdScore))}>{pct(g.ytdScore)}</p>
          <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mt-0.5 truncate">{g.label}</p>
        </div>
      ))}
    </div>
  );
}

// ── Guild Scorecard Card ───────────────────────────────────────────────────────
function GuildCard({ guild }: { guild: GuildScorecard }) {
  const [expanded, setExpanded] = useState(false);
  const quarters = guild.quarters;

  const barData = quarters.map(q => ({
    name: `Q${q.quarter}`,
    score: q.hasData ? parseFloat(q.bossHealthPct.toFixed(1)) : 0,
    hasData: q.hasData,
  }));

  return (
    <div className="roblox-card overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-3xl">{guild.emoji}</span>
          <div>
            <h2 className="font-black text-foreground">{guild.label}</h2>
            <div className="flex items-center gap-3 mt-0.5">
              {quarters.map(q => (
                <span key={q.quarter} className="text-[10px] font-black text-muted-foreground">
                  Q{q.quarter}: <span className={scoreColor(q.hasData ? q.bossHealthPct : null)}>
                    {q.hasData ? pct(q.bossHealthPct) : "—"}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className={cn("text-2xl font-black", scoreColor(guild.ytdScore))}>{pct(guild.ytdScore)}</div>
            <div className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">YTD</div>
          </div>
          <button
            onClick={() => setExpanded(e => !e)}
            className="p-2 rounded-xl hover:bg-white/5 text-muted-foreground hover:text-foreground transition-colors"
          >
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </div>

      {/* Mini bar chart always visible */}
      <div className="px-5 py-3">
        <ResponsiveContainer width="100%" height={80}>
          <BarChart data={barData} barGap={4} margin={{ top: 4, right: 0, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
            <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#888" }} />
            <YAxis tick={{ fontSize: 10, fill: "#888" }} tickFormatter={v => `${v}%`} domain={[0, 120]} />
            <Tooltip
              contentStyle={{ background: "#1a1a2e", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, fontSize: 11 }}
              formatter={(v: number) => [`${v}%`, "Score"]}
            />
            <Bar dataKey="score" radius={[3, 3, 0, 0]}>
              {barData.map((d, i) => (
                <Cell key={i} fill={!d.hasData ? "#333" : d.score >= 90 ? "#10b981" : d.score >= 70 ? "#f59e0b" : "#ef4444"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Expanded: per-KPI breakdown across quarters */}
      {expanded && (
        <div className="border-t border-border">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-white/3">
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground min-w-[200px]">KPI</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Wt</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Target</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Q1</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Q2</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Q3</th>
                  <th className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Q4</th>
                </tr>
              </thead>
              <tbody>
                {guild.quarters[0].kpis.map((kpi, idx) => {
                  const qScores = guild.quarters.map(q => {
                    const k = q.kpis.find(x => x.key === kpi.key);
                    return k?.hasData ? k.progressPct : null;
                  });
                  return (
                    <tr key={kpi.key} className={cn("border-b border-border", idx % 2 === 1 ? "bg-white/1" : "")}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black bg-primary/15 text-primary px-1.5 py-0.5 rounded font-mono">{kpi.key}</span>
                          <span className="text-xs font-bold text-foreground">{kpi.label}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-center text-xs font-black text-primary">
                        {(kpi.weight * 100).toFixed(0)}%
                      </td>
                      <td className="px-4 py-2.5 text-center text-xs text-muted-foreground">
                        {formatTarget(kpi.target, kpi.unit as "currency" | "count" | "percentage")}
                      </td>
                      {qScores.map((score, qi) => (
                        <td key={qi} className={cn("px-4 py-2.5 text-center", scoreBg(score))}>
                          <div className="flex items-center justify-center gap-1">
                            <StatusDot v={score} />
                            <span className={cn("text-xs font-black tabular-nums", scoreColor(score))}>
                              {score !== null ? `${score.toFixed(0)}%` : "—"}
                            </span>
                          </div>
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {/* Weighted total row */}
                <tr className="border-t-2 border-border bg-white/5">
                  <td colSpan={3} className="px-4 py-2.5 text-xs font-black uppercase tracking-wider text-foreground">
                    Weighted Total
                  </td>
                  {guild.quarters.map(q => (
                    <td key={q.quarter} className={cn("px-4 py-2.5 text-center", scoreBg(q.hasData ? q.bossHealthPct : null))}>
                      <span className={cn("text-sm font-black tabular-nums", scoreColor(q.hasData ? q.bossHealthPct : null))}>
                        {q.hasData ? pct(q.bossHealthPct) : "—"}
                      </span>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <div className="px-5 py-2.5 border-t border-border">
            <p className="text-[10px] text-muted-foreground">
              <span className="text-emerald-400 font-black">● Green</span> = On Target (≥90%) &nbsp;·&nbsp;
              <span className="text-amber-400 font-black">● Yellow</span> = At Risk (70–89%) &nbsp;·&nbsp;
              <span className="text-red-400 font-black">● Red</span> = Off Track (&lt;70%)
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export function ScorecardPage() {
  const base = import.meta.env.BASE_URL;
  const nowYear = new Date().getFullYear();
  const [year, setYear] = useState(nowYear);
  const [data, setData] = useState<ScorecardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const YEARS = [nowYear - 1, nowYear, nowYear + 1];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${base}api/war-room/scorecard?year=${year}`, { credentials: "include" });
      if (res.ok) {
        setData(await res.json());
      } else {
        setError("Failed to load scorecard data.");
      }
    } catch {
      setError("Network error. Please try refreshing.");
    } finally {
      setLoading(false);
    }
  }, [base, year]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl text-foreground">📊 All-Departments Scorecard</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Quarterly KPI performance for every guild, calculated from War Room data.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={year}
            onChange={e => setYear(Number(e.target.value))}
            className="rpg-input text-sm"
          >
            {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button onClick={load} className="roblox-btn roblox-btn-ghost p-2.5" title="Refresh">
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="roblox-card p-16 flex flex-col items-center justify-center gap-4">
          <div className="text-5xl animate-bounce">📊</div>
          <p className="font-black text-muted-foreground">Calculating scores…</p>
        </div>
      ) : error ? (
        <div className="roblox-card p-10 text-center text-muted-foreground">{error}</div>
      ) : data ? (
        <div className="space-y-5">
          <SummaryCards guilds={data.guilds} />

          <div className="roblox-card p-4 flex items-center gap-3 text-xs text-muted-foreground">
            <span className="font-black text-foreground">Legend:</span>
            <span>Scores are % of target achieved per quarter. Expand any guild row to see individual KPI breakdowns.</span>
          </div>

          <div className="space-y-4">
            {data.guilds.map((guild, i) => (
              <motion.div key={guild.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }}>
                <GuildCard guild={guild} />
              </motion.div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
