import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer, Cell,
} from "recharts";
import {
  RefreshCw, ChevronDown, ChevronUp, Save, Plus, X,
  BarChart2, Edit3, Settings, Table,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatTarget } from "@/lib/kpiEngine";

const BASE = import.meta.env.BASE_URL;

// ─── Shared helpers ────────────────────────────────────────────────────────────
function pct(v: number | null, digits = 1): string {
  if (v === null) return "—";
  return `${(typeof v === "number" && v > 1 ? v : (v as number) * 100).toFixed(digits)}%`;
}
function pctRaw(v: number | null, digits = 1): string {   // input already in 0-100 range
  if (v === null) return "—";
  return `${v.toFixed(digits)}%`;
}
function pctDec(v: number | null, digits = 1): string {   // input in 0-1 range
  if (v === null) return "—";
  return `${((v as number) * 100).toFixed(digits)}%`;
}
function scoreColorRaw(v: number | null): string {        // 0-100
  if (v === null) return "text-muted-foreground";
  if (v >= 90) return "text-emerald-400";
  if (v >= 70) return "text-amber-400";
  return "text-red-400";
}
function scoreColorDec(v: number | null): string {        // 0-1
  if (v === null) return "text-muted-foreground";
  if (v >= 0.90) return "text-emerald-400";
  if (v >= 0.70) return "text-amber-400";
  return "text-red-400";
}
function scoreBgRaw(v: number | null): string {
  if (v === null) return "";
  if (v >= 90) return "bg-emerald-500/8";
  if (v >= 70) return "bg-amber-500/8";
  return "bg-red-500/8";
}
function scoreBgDec(v: number | null): string {
  if (v === null) return "";
  if (v >= 0.90) return "bg-emerald-500/10";
  if (v >= 0.70) return "bg-amber-500/10";
  return "bg-red-500/10";
}

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const CLIENT_COLORS = ["#6366f1","#10b981","#f59e0b","#ef4444","#8b5cf6","#3b82f6","#ec4899","#14b8a6"];

// ══════════════════════════════════════════════════════════════════════════════
// ALL-DEPTS TAB ── types & components
// ══════════════════════════════════════════════════════════════════════════════
interface AllDeptsKpiQuarter {
  key: string; label: string; weight: number; target: number; unit: string;
  actual: number; progressPct: number; weightedScore: number; hasData: boolean;
}
interface AllDeptsQuarterScore { quarter: number; bossHealthPct: number; hasData: boolean; kpis: AllDeptsKpiQuarter[]; }
interface GuildScorecard { id: string; label: string; emoji: string; quarters: AllDeptsQuarterScore[]; ytdScore: number | null; }
interface AllDeptsData { year: number; guilds: GuildScorecard[]; }

function StatusDotRaw({ v }: { v: number | null }) {
  const cls = v === null ? "bg-muted" : v >= 90 ? "bg-emerald-500" : v >= 70 ? "bg-amber-500" : "bg-red-500";
  return <span className={cn("inline-block w-2 h-2 rounded-full shrink-0", cls)} />;
}

function AllDeptsSummary({ guilds }: { guilds: GuildScorecard[] }) {
  const ytds = guilds.map(g => g.ytdScore).filter((v): v is number => v !== null);
  const overallYtd = ytds.length ? ytds.reduce((a, b) => a + b, 0) / ytds.length : null;
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div className="roblox-card p-4 text-center">
        <p className={cn("text-2xl font-black", scoreColorRaw(overallYtd))}>{pctRaw(overallYtd)}</p>
        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mt-1">Company YTD Avg</p>
      </div>
      {guilds.map(g => (
        <div key={g.id} className="roblox-card p-4 text-center">
          <div className="text-xl mb-1">{g.emoji}</div>
          <p className={cn("text-xl font-black", scoreColorRaw(g.ytdScore))}>{pctRaw(g.ytdScore)}</p>
          <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mt-0.5 truncate">{g.label}</p>
        </div>
      ))}
    </div>
  );
}

function GuildCard({ guild }: { guild: GuildScorecard }) {
  const [expanded, setExpanded] = useState(false);
  const barData = guild.quarters.map(q => ({
    name: `Q${q.quarter}`,
    score: q.hasData ? parseFloat(q.bossHealthPct.toFixed(1)) : 0,
    hasData: q.hasData,
  }));
  return (
    <div className="roblox-card overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-3xl">{guild.emoji}</span>
          <div>
            <h2 className="font-black text-foreground">{guild.label}</h2>
            <div className="flex items-center gap-3 mt-0.5">
              {guild.quarters.map(q => (
                <span key={q.quarter} className="text-[10px] font-black text-muted-foreground">
                  Q{q.quarter}: <span className={scoreColorRaw(q.hasData ? q.bossHealthPct : null)}>
                    {q.hasData ? pctRaw(q.bossHealthPct) : "—"}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className={cn("text-2xl font-black", scoreColorRaw(guild.ytdScore))}>{pctRaw(guild.ytdScore)}</div>
            <div className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">YTD</div>
          </div>
          <button onClick={() => setExpanded(e => !e)}
            className="p-2 rounded-xl hover:bg-white/5 text-muted-foreground hover:text-foreground transition-colors">
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </div>
      <div className="px-5 py-3">
        <ResponsiveContainer width="100%" height={80}>
          <BarChart data={barData} barGap={4} margin={{ top: 4, right: 0, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
            <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#888" }} />
            <YAxis tick={{ fontSize: 10, fill: "#888" }} tickFormatter={v => `${v}%`} domain={[0, 120]} />
            <Tooltip contentStyle={{ background: "#1a1a2e", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, fontSize: 11 }} formatter={(v: number) => [`${v}%`, "Score"]} />
            <Bar dataKey="score" radius={[3,3,0,0]}>
              {barData.map((d, i) => (
                <Cell key={i} fill={!d.hasData ? "#333" : d.score >= 90 ? "#10b981" : d.score >= 70 ? "#f59e0b" : "#ef4444"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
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
                  const qScores = guild.quarters.map(q => { const k = q.kpis.find(x => x.key === kpi.key); return k?.hasData ? k.progressPct : null; });
                  return (
                    <tr key={kpi.key} className={cn("border-b border-border", idx % 2 === 1 ? "bg-white/1" : "")}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black bg-primary/15 text-primary px-1.5 py-0.5 rounded font-mono">{kpi.key}</span>
                          <span className="text-xs font-bold text-foreground">{kpi.label}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-center text-xs font-black text-primary">{(kpi.weight * 100).toFixed(0)}%</td>
                      <td className="px-4 py-2.5 text-center text-xs text-muted-foreground">{formatTarget(kpi.target, kpi.unit as "currency" | "count" | "percentage")}</td>
                      {qScores.map((score, qi) => (
                        <td key={qi} className={cn("px-4 py-2.5 text-center", scoreBgRaw(score))}>
                          <div className="flex items-center justify-center gap-1">
                            <StatusDotRaw v={score} />
                            <span className={cn("text-xs font-black tabular-nums", scoreColorRaw(score))}>{score !== null ? `${score.toFixed(0)}%` : "—"}</span>
                          </div>
                        </td>
                      ))}
                    </tr>
                  );
                })}
                <tr className="border-t-2 border-border bg-white/5">
                  <td colSpan={3} className="px-4 py-2.5 text-xs font-black uppercase tracking-wider text-foreground">Weighted Total</td>
                  {guild.quarters.map(q => (
                    <td key={q.quarter} className={cn("px-4 py-2.5 text-center", scoreBgRaw(q.hasData ? q.bossHealthPct : null))}>
                      <span className={cn("text-sm font-black tabular-nums", scoreColorRaw(q.hasData ? q.bossHealthPct : null))}>
                        {q.hasData ? pctRaw(q.bossHealthPct) : "—"}
                      </span>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <div className="px-5 py-2.5 border-t border-border">
            <Legend_line />
          </div>
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// HR OPS TYPES
// ══════════════════════════════════════════════════════════════════════════════
interface KpiDef { id: number; name: string; weight: number; target: string; targetRate: number; }
interface KpiScore extends KpiDef { q1: number | null; q2: number | null; q3: number | null; q4: number | null; ytd: number | null; }
interface HRWeightedTotals { q1: number | null; q2: number | null; q3: number | null; q4: number | null; }
interface HRScorecardData { year: number; setup: SetupData; kpiScores: KpiScore[]; weightedTotals: HRWeightedTotals; ytdTotal: number | null; kpiDefs: KpiDef[]; }
interface SetupData { cohort_size: number; leadership_count: number; leadership_names: string[]; clients: string[]; }
interface QuarterlyEntry { kpi_id: number; quarter: number; data: Record<string, unknown>; }
interface TimesheetEntry { month: number; client: string; timesheets_due: number; submitted_by_3rd: number; submitted_without_errors: number; }

// ── Shared legend
function Legend_line() {
  return (
    <p className="text-[10px] text-muted-foreground">
      <span className="text-emerald-400 font-black">● Green</span> = On Target (≥90%) &nbsp;·&nbsp;
      <span className="text-amber-400 font-black">● Yellow</span> = At Risk (70–89%) &nbsp;·&nbsp;
      <span className="text-red-400 font-black">● Red</span> = Off Track (&lt;70%)
    </p>
  );
}

// ── Dec status dot
function StatusDotDec({ v }: { v: number | null }) {
  const cls = v === null ? "bg-muted" : v >= 0.90 ? "bg-emerald-500" : v >= 0.70 ? "bg-amber-500" : "bg-red-500";
  return <span className={cn("inline-block w-2.5 h-2.5 rounded-full shrink-0", cls)} />;
}

// ══════════════════════════════════════════════════════════════════════════════
// HR OPS SCORECARD TAB
// ══════════════════════════════════════════════════════════════════════════════
function HROpsScorecard({ data, year }: { data: HRScorecardData; year: number }) {
  const green = data.kpiScores.filter(k => k.ytd !== null && k.ytd >= 0.90).length;
  const amber = data.kpiScores.filter(k => k.ytd !== null && k.ytd >= 0.70 && k.ytd < 0.90).length;
  const red   = data.kpiScores.filter(k => k.ytd !== null && k.ytd < 0.70).length;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="roblox-card p-4 text-center">
          <p className="text-2xl font-black text-foreground">{data.ytdTotal !== null ? pctDec(data.ytdTotal) : "—"}</p>
          <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mt-1">YTD Weighted Score</p>
        </div>
        <div className="roblox-card p-4 text-center bg-emerald-500/5">
          <p className="text-2xl font-black text-emerald-400">{green}</p>
          <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mt-1">On Target</p>
        </div>
        <div className="roblox-card p-4 text-center bg-amber-500/5">
          <p className="text-2xl font-black text-amber-400">{amber}</p>
          <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mt-1">At Risk</p>
        </div>
        <div className="roblox-card p-4 text-center bg-red-500/5">
          <p className="text-2xl font-black text-red-400">{red}</p>
          <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mt-1">Off Track</p>
        </div>
      </div>

      <div className="roblox-card overflow-hidden">
        <div className="px-5 py-3 border-b border-border flex items-center gap-2">
          <h2 className="font-black text-base text-foreground">NEXTWO {year}: HR Operations Scorecard</h2>
          <span className="text-xs text-muted-foreground ml-auto">Auto-calculated from data entry</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-white/3">
                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground w-8">#</th>
                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground min-w-[220px]">KPI</th>
                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Weight</th>
                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Target</th>
                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Q1</th>
                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Q2</th>
                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Q3</th>
                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">Q4</th>
                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-center">YTD</th>
              </tr>
            </thead>
            <tbody>
              {data.kpiScores.map((kpi, i) => (
                <tr key={kpi.id} className={cn("border-b border-border", i % 2 === 1 ? "bg-white/1" : "")}>
                  <td className="px-4 py-3 text-xs font-bold text-muted-foreground">{kpi.id}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <StatusDotDec v={kpi.ytd} />
                      <span className="text-sm font-bold text-foreground">{kpi.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center text-xs font-black text-primary">{(kpi.weight * 100).toFixed(0)}%</td>
                  <td className="px-4 py-3 text-center text-xs text-muted-foreground">{kpi.target}</td>
                  {([kpi.q1, kpi.q2, kpi.q3, kpi.q4] as (number | null)[]).map((score, qi) => (
                    <td key={qi} className={cn("px-4 py-3 text-center tabular-nums", scoreBgDec(score))}>
                      <span className={cn("text-sm font-black", scoreColorDec(score))}>{pctDec(score)}</span>
                    </td>
                  ))}
                  <td className={cn("px-4 py-3 text-center tabular-nums", scoreBgDec(kpi.ytd))}>
                    <span className={cn("text-sm font-black", scoreColorDec(kpi.ytd))}>{pctDec(kpi.ytd)}</span>
                  </td>
                </tr>
              ))}
              <tr className="border-t-2 border-border bg-white/5">
                <td colSpan={2} className="px-4 py-3 text-xs font-black uppercase tracking-wider text-foreground">Weighted Total Score</td>
                <td className="px-4 py-3 text-center text-xs font-black text-primary">100%</td>
                <td />
                {(["q1","q2","q3","q4"] as const).map(q => {
                  const score = (data.weightedTotals as any)[q] as number | null;
                  return (
                    <td key={q} className={cn("px-4 py-3 text-center tabular-nums", scoreBgDec(score))}>
                      <span className={cn("text-base font-black", scoreColorDec(score))}>{pctDec(score)}</span>
                    </td>
                  );
                })}
                <td className={cn("px-4 py-3 text-center tabular-nums", scoreBgDec(data.ytdTotal))}>
                  <span className={cn("text-base font-black", scoreColorDec(data.ytdTotal))}>{pctDec(data.ytdTotal)}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3 border-t border-border"><Legend_line /></div>
      </div>

      <div className="roblox-card p-5">
        <h2 className="font-black text-base text-foreground mb-4">📊 KPI Performance vs Target</h2>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={data.kpiScores.map(k => ({ name: `KPI ${k.id}`, ytd: k.ytd !== null ? Math.round(k.ytd * 1000) / 10 : 0, target: 90 }))} barGap={4}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
            <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#888" }} />
            <YAxis tick={{ fontSize: 11, fill: "#888" }} tickFormatter={v => `${v}%`} domain={[0, 120]} />
            <Tooltip contentStyle={{ background: "#1a1a2e", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
              formatter={(v: number, name: string) => [`${v}%`, name === "ytd" ? "YTD Score" : "Target"]} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="ytd" name="YTD Score" radius={[4,4,0,0]}>
              {data.kpiScores.map((k, i) => (
                <Cell key={i} fill={k.ytd === null ? "#444" : k.ytd >= 0.90 ? "#10b981" : k.ytd >= 0.70 ? "#f59e0b" : "#ef4444"} />
              ))}
            </Bar>
            <Bar dataKey="target" name="Target (90%)" fill="rgba(255,255,255,0.1)" radius={[4,4,0,0]} />
          </BarChart>
        </ResponsiveContainer>
        <div className="mt-4 grid grid-cols-1 gap-1">
          {data.kpiScores.map(k => (
            <div key={k.id} className="flex items-center gap-3 text-xs">
              <span className="text-muted-foreground w-6 font-black">{k.id}</span>
              <span className="text-foreground flex-1">{k.name}</span>
              <span className="text-muted-foreground">{(k.weight * 100).toFixed(0)}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// DATA ENTRY TAB
// ══════════════════════════════════════════════════════════════════════════════
function DataEntryTab({ year, setup, kpiDefs, onSaved }: { year: number; setup: SetupData; kpiDefs: KpiDef[]; onSaved: () => void }) {
  const [quarter, setQuarter] = useState(1);
  const [entries, setEntries] = useState<Record<number, Record<string, unknown>>>({});
  const [saving, setSaving]   = useState<number | null>(null);
  const [expanded, setExpanded] = useState<number>(1);
  const [savedKpis, setSavedKpis] = useState<Set<number>>(new Set());

  useEffect(() => {
    async function loadEntries() {
      const res = await fetch(`${BASE}api/hr-ops/quarterly?year=${year}`, { credentials: "include" });
      if (!res.ok) return;
      const data: QuarterlyEntry[] = await res.json();
      const map: Record<number, Record<string, unknown>> = {};
      data.filter(e => e.quarter === quarter).forEach(e => { map[e.kpi_id] = e.data; });
      setEntries(map);
    }
    loadEntries();
  }, [year, quarter]);

  function setField(kpiId: number, key: string, value: unknown) {
    setEntries(prev => ({ ...prev, [kpiId]: { ...(prev[kpiId] ?? {}), [key]: value } }));
  }

  async function saveKpi(kpiId: number) {
    setSaving(kpiId);
    try {
      await fetch(`${BASE}api/hr-ops/quarterly`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ year, quarter, kpi_id: kpiId, data: entries[kpiId] ?? {} }),
      });
      setSavedKpis(prev => new Set([...prev, kpiId]));
      setTimeout(() => setSavedKpis(prev => { const s = new Set(prev); s.delete(kpiId); return s; }), 2000);
      onSaved();
    } finally { setSaving(null); }
  }

  const d = (id: number) => entries[id] ?? {};
  const n = (id: number, k: string) => d(id)[k] as number ?? "";
  const f = (id: number, k: string) => d(id)[k] as string ?? "";
  const b = (id: number, k: string) => !!(d(id)[k]);

  function KpiSection({ id, title, children }: { id: number; title: string; children: React.ReactNode }) {
    const isOpen = expanded === id;
    const saved = savedKpis.has(id);
    return (
      <div className="roblox-card overflow-hidden">
        <button className="w-full flex items-center gap-3 px-5 py-4 hover:bg-white/3 transition-colors text-left"
          onClick={() => setExpanded(isOpen ? 0 : id)}>
          <span className="w-7 h-7 rounded-xl bg-primary/20 flex items-center justify-center text-xs font-black text-primary shrink-0">{id}</span>
          <span className="font-black text-foreground flex-1">{title}</span>
          <span className="text-xs font-black text-muted-foreground">{(kpiDefs.find(k => k.id === id)?.weight ?? 0) * 100}%</span>
          {saved && <span className="text-xs font-black text-emerald-400">✓ Saved</span>}
          {isOpen ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
        </button>
        <AnimatePresence>
          {isOpen && (
            <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden border-t border-border">
              <div className="p-5 space-y-4">
                {children}
                <button onClick={() => saveKpi(id)} disabled={saving === id} className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm">
                  <Save size={14} /> {saving === id ? "Saving…" : `Save Q${quarter} Data`}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  function NumInput({ kpiId, field, label, hint }: { kpiId: number; field: string; label: string; hint?: string }) {
    return (
      <div>
        <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">{label}</label>
        {hint && <p className="text-[10px] text-muted-foreground mb-1.5">{hint}</p>}
        <input type="number" min={0} className="rpg-input text-sm" value={n(kpiId, field)}
          onChange={e => setField(kpiId, field, Number(e.target.value))} />
      </div>
    );
  }

  function BoolToggle({ kpiId, field, label }: { kpiId: number; field: string; label: string }) {
    return (
      <div>
        <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">{label}</label>
        <div className="flex gap-2">
          {[true, false].map(v => (
            <button key={String(v)} onClick={() => setField(kpiId, field, v)}
              className={cn("flex-1 py-2 rounded-xl text-xs font-black border transition-all",
                b(kpiId, field) === v ? "bg-primary text-white border-primary" : "border-border text-muted-foreground hover:bg-white/5")}>
              {v ? "Yes" : "No"}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="text-sm font-black text-muted-foreground">Quarter:</span>
        <div className="flex rounded-xl border border-border overflow-hidden">
          {[1,2,3,4].map(q => (
            <button key={q} onClick={() => { setQuarter(q); setSavedKpis(new Set()); }}
              className={cn("px-5 py-2 text-sm font-black transition-colors", q === quarter ? "bg-primary text-white" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
              Q{q}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{{ 1:"Jan–Mar", 2:"Apr–Jun", 3:"Jul–Sep", 4:"Oct–Dec" }[quarter]}</p>
      </div>

      <KpiSection id={1} title="Existing Employee Retention">
        <div className="text-xs text-muted-foreground bg-white/3 rounded-xl p-3 mb-2">
          Cohort: <span className="text-foreground font-bold">{setup.cohort_size} employees</span> (Jan 1 start)
        </div>
        <div className="grid grid-cols-2 gap-3">
          <NumInput kpiId={1} field="voluntary_resignations" label="Voluntary Resignations (Cumulative)" hint="Count from Jan 1 to end of quarter" />
          <NumInput kpiId={1} field="exclusions" label="Exclusions (For Cause / Project Ended)" hint="Not voluntary — don't count against HR" />
        </div>
      </KpiSection>

      <KpiSection id={2} title="New Employee Retention (After Probation)">
        {quarter === 1 ? (
          <p className="text-sm text-muted-foreground italic">Not applicable for Q1 — data starts from Q2.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <NumInput kpiId={2} field="passed_probation" label="New Hires Passed Probation (Cumulative)" hint="2026 new hires who completed probation" />
            <NumInput kpiId={2} field="left_after_probation" label="Left After Passing Probation (Cumulative)" />
          </div>
        )}
      </KpiSection>

      <KpiSection id={3} title="Resignation Notification SLA (2-Hour)">
        <div className="grid grid-cols-2 gap-3">
          <NumInput kpiId={3} field="total_resignations" label="Total Resignations This Quarter" />
          <NumInput kpiId={3} field="notified_within_2h" label="Notified to HRBP Within 2 Hours" />
        </div>
      </KpiSection>

      <KpiSection id={4} title="Leadership Retention">
        <div className="text-xs text-muted-foreground bg-white/3 rounded-xl p-3 mb-2">
          Target: Retain all <span className="text-foreground font-bold">{setup.leadership_count}</span> key leaders
          {setup.leadership_names?.length > 0 && `: ${setup.leadership_names.join(", ")}`}
        </div>
        <NumInput kpiId={4} field="leaders_retained" label={`Leaders Still Employed (Out of ${setup.leadership_count})`} hint="Must retain all leadership positions" />
      </KpiSection>

      <div className="roblox-card overflow-hidden">
        <button className="w-full flex items-center gap-3 px-5 py-4 hover:bg-white/3 transition-colors text-left"
          onClick={() => setExpanded(expanded === 5 ? 0 : 5)}>
          <span className="w-7 h-7 rounded-xl bg-primary/20 flex items-center justify-center text-xs font-black text-primary shrink-0">5</span>
          <span className="font-black text-foreground flex-1">Timesheet Submission to Finance</span>
          <span className="text-xs font-black text-muted-foreground">10%</span>
          <span className="text-xs text-muted-foreground">→ See Client Analysis tab</span>
          {expanded === 5 ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
        </button>
        <AnimatePresence>
          {expanded === 5 && (
            <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden border-t border-border">
              <div className="p-5 text-sm text-muted-foreground">
                Enter monthly timesheet data per client in the <strong className="text-foreground">Client Analysis</strong> tab.
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <KpiSection id={6} title="Employee Engagement Survey (Semi-Annual)">
        {quarter !== 2 && quarter !== 4 ? (
          <p className="text-sm text-muted-foreground italic">Survey is semi-annual. Enter data in Q2 and Q4 only.</p>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">{quarter === 2 ? "H1 Survey (Q2 — collected by end of June)" : "H2 Survey (Q4 — collected by end of December)"}</p>
            <div className="grid grid-cols-2 gap-3">
              <BoolToggle kpiId={6} field="deployed" label="Survey Deployed on Schedule?" />
              <BoolToggle kpiId={6} field="action_plan" label="Action Plan Submitted to MD Within 2 Weeks?" />
              <NumInput kpiId={6} field="employees_surveyed" label="Employees Who Received the Survey" />
              <NumInput kpiId={6} field="responses" label="Completed Responses Received" />
            </div>
          </div>
        )}
      </KpiSection>

      <KpiSection id={7} title="HR Process Documentation & Audit Compliance">
        <div className="grid grid-cols-2 gap-3">
          <NumInput kpiId={7} field="documented_processes" label="Fully Documented HR Processes (out of 9)"
            hint={quarter <= 1 ? "Target: 5 by Q1" : quarter === 2 ? "Target: 9 by Q2" : "Maintain all 9"} />
          {quarter === 4 ? (
            <>
              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Internal Audit Rating (Q4)</label>
                <select className="rpg-input" value={f(7, "audit_rating")} onChange={e => setField(7, "audit_rating", e.target.value)}>
                  <option value="">— Select —</option>
                  <option>Effective</option><option>Satisfactory</option><option>Needs Improvement</option>
                </select>
              </div>
              <NumInput kpiId={7} field="total_findings" label="Critical/High Audit Findings Assigned to HR" />
              <NumInput kpiId={7} field="findings_closed" label="Findings Closed On Time" />
            </>
          ) : (
            <div className="text-xs text-muted-foreground bg-white/3 rounded-xl p-3 flex items-center">
              Audit rating & findings entered in Q4 only.
            </div>
          )}
        </div>
      </KpiSection>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// CLIENT ANALYSIS TAB
// ══════════════════════════════════════════════════════════════════════════════
function ClientAnalysisTab({ year, setup, onSaved }: { year: number; setup: SetupData; onSaved: () => void }) {
  const [timesheetData, setTimesheetData] = useState<TimesheetEntry[]>([]);
  const [editMonth, setEditMonth] = useState(1);
  const [editData, setEditData] = useState<Record<string, { due: number; submitted: number; accurate: number }>>({});
  const [saving, setSaving] = useState(false);
  const clients = setup.clients ?? [];

  const load = useCallback(async () => {
    const res = await fetch(`${BASE}api/hr-ops/timesheet?year=${year}`, { credentials: "include" });
    if (res.ok) setTimesheetData(await res.json());
  }, [year]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const map: Record<string, { due: number; submitted: number; accurate: number }> = {};
    clients.forEach(c => {
      const row = timesheetData.find(t => t.month === editMonth && t.client === c);
      map[c] = { due: row?.timesheets_due ?? 0, submitted: row?.submitted_by_3rd ?? 0, accurate: row?.submitted_without_errors ?? 0 };
    });
    setEditData(map);
  }, [editMonth, timesheetData, clients.join(",")]);

  async function saveMonth() {
    setSaving(true);
    try {
      const entries = clients.map(c => ({
        year, month: editMonth, client: c,
        timesheets_due: editData[c]?.due ?? 0,
        submitted_by_3rd: editData[c]?.submitted ?? 0,
        submitted_without_errors: editData[c]?.accurate ?? 0,
      }));
      await fetch(`${BASE}api/hr-ops/timesheet`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify(entries),
      });
      await load(); onSaved();
    } finally { setSaving(false); }
  }

  function clientRate(client: string, month: number): number | null {
    const row = timesheetData.find(t => t.client === client && t.month === month);
    if (!row || row.timesheets_due === 0) return null;
    return row.submitted_by_3rd / row.timesheets_due;
  }

  const clientSummary = clients.map((client, ci) => {
    const validMonths = MONTHS.map((_, i) => clientRate(client, i + 1)).filter(r => r !== null) as number[];
    const avgRate = validMonths.length > 0 ? validMonths.reduce((a, b) => a + b, 0) / validMonths.length : null;
    const totalDue = timesheetData.filter(t => t.client === client).reduce((s, r) => s + r.timesheets_due, 0);
    const totalSubmitted = timesheetData.filter(t => t.client === client).reduce((s, r) => s + r.submitted_by_3rd, 0);
    return { client, avgRate, totalDue, totalSubmitted, color: CLIENT_COLORS[ci % CLIENT_COLORS.length] };
  });

  if (clients.length === 0) {
    return (
      <div className="roblox-card p-12 text-center text-muted-foreground">
        <p className="font-black text-lg">No clients configured</p>
        <p className="text-sm mt-1">Go to the Setup tab to add client names first.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="roblox-card p-5">
        <h2 className="font-black text-base text-foreground mb-4">📊 On-Time Submission Rate by Client (YTD)</h2>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={clientSummary.map(c => ({ name: c.client, rate: c.avgRate !== null ? Math.round(c.avgRate * 1000) / 10 : 0 }))} barGap={4}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
            <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#888" }} />
            <YAxis tick={{ fontSize: 11, fill: "#888" }} tickFormatter={v => `${v}%`} domain={[0, 110]} />
            <Tooltip contentStyle={{ background: "#1a1a2e", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
              formatter={(v: number) => [`${v}%`, "On-Time Rate"]} />
            <Bar dataKey="rate" name="On-Time Rate" radius={[4,4,0,0]}>
              {clientSummary.map((c, i) => (
                <Cell key={i} fill={c.avgRate === null ? "#444" : c.avgRate >= 0.90 ? "#10b981" : c.avgRate >= 0.70 ? "#f59e0b" : "#ef4444"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {clientSummary.map(c => (
          <div key={c.client} className="roblox-card p-4 text-center">
            <p className="text-2xl font-black" style={{ color: c.color }}>{c.avgRate !== null ? pctDec(c.avgRate) : "—"}</p>
            <p className="text-xs font-black uppercase tracking-wider text-foreground mt-1">{c.client}</p>
            <p className="text-[10px] text-muted-foreground mt-0.5">{c.totalSubmitted}/{c.totalDue} submitted</p>
          </div>
        ))}
      </div>

      <div className="roblox-card p-5">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
          <h2 className="font-black text-base text-foreground">✏️ Monthly Data Entry</h2>
          <select className="rpg-input w-auto text-sm" value={editMonth} onChange={e => setEditMonth(Number(e.target.value))}>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="px-3 py-2 text-left text-[10px] font-black uppercase tracking-wider text-muted-foreground">Client</th>
                <th className="px-3 py-2 text-center text-[10px] font-black uppercase tracking-wider text-muted-foreground">Timesheets Due</th>
                <th className="px-3 py-2 text-center text-[10px] font-black uppercase tracking-wider text-muted-foreground">Submitted by 3rd</th>
                <th className="px-3 py-2 text-center text-[10px] font-black uppercase tracking-wider text-muted-foreground">Submitted w/o Errors</th>
                <th className="px-3 py-2 text-center text-[10px] font-black uppercase tracking-wider text-muted-foreground">On-Time Rate</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((client, ci) => {
                const row = editData[client] ?? { due: 0, submitted: 0, accurate: 0 };
                const rate = row.due > 0 ? row.submitted / row.due : null;
                return (
                  <tr key={client} className="border-b border-border">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: CLIENT_COLORS[ci % CLIENT_COLORS.length] }} />
                        <span className="font-bold text-foreground">{client}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2"><input type="number" min={0} className="rpg-input text-center text-sm w-full" value={row.due}
                      onChange={e => setEditData(p => ({ ...p, [client]: { ...p[client], due: Number(e.target.value) } }))} /></td>
                    <td className="px-3 py-2"><input type="number" min={0} className="rpg-input text-center text-sm w-full" value={row.submitted}
                      onChange={e => setEditData(p => ({ ...p, [client]: { ...p[client], submitted: Number(e.target.value) } }))} /></td>
                    <td className="px-3 py-2"><input type="number" min={0} className="rpg-input text-center text-sm w-full" value={row.accurate}
                      onChange={e => setEditData(p => ({ ...p, [client]: { ...p[client], accurate: Number(e.target.value) } }))} /></td>
                    <td className="px-3 py-2 text-center">
                      <span className={cn("text-sm font-black", scoreColorDec(rate))}>{rate !== null ? pctDec(rate) : "—"}</span>
                    </td>
                  </tr>
                );
              })}
              {clients.length > 1 && (
                <tr className="border-t-2 border-border bg-white/3">
                  <td className="px-3 py-2 text-xs font-black uppercase text-muted-foreground">Total</td>
                  {(["due","submitted","accurate"] as const).map(field => {
                    const total = clients.reduce((s, c) => s + (editData[c]?.[field] ?? 0), 0);
                    return <td key={field} className="px-3 py-2 text-center text-sm font-black text-foreground">{total}</td>;
                  })}
                  <td className="px-3 py-2 text-center">
                    {(() => {
                      const due = clients.reduce((s, c) => s + (editData[c]?.due ?? 0), 0);
                      const sub = clients.reduce((s, c) => s + (editData[c]?.submitted ?? 0), 0);
                      const rate = due > 0 ? sub / due : null;
                      return <span className={cn("text-sm font-black", scoreColorDec(rate))}>{rate !== null ? pctDec(rate) : "—"}</span>;
                    })()}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex justify-end">
          <button onClick={saveMonth} disabled={saving} className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm">
            <Save size={14} /> {saving ? "Saving…" : `Save ${MONTHS[editMonth - 1]} Data`}
          </button>
        </div>
      </div>

      <div className="roblox-card overflow-hidden">
        <div className="px-5 py-3 border-b border-border">
          <h2 className="font-black text-base text-foreground">📅 Full Year — On-Time Rate</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-white/3">
                <th className="px-3 py-2 text-left font-black uppercase tracking-wider text-muted-foreground">Client</th>
                {MONTHS.map(m => <th key={m} className="px-2 py-2 text-center font-black uppercase tracking-wider text-muted-foreground">{m}</th>)}
              </tr>
            </thead>
            <tbody>
              {clients.map((client, ci) => (
                <tr key={client} className="border-b border-border">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full" style={{ background: CLIENT_COLORS[ci % CLIENT_COLORS.length] }} />
                      <span className="font-bold text-foreground">{client}</span>
                    </div>
                  </td>
                  {MONTHS.map((_, mi) => {
                    const row = timesheetData.find(t => t.client === client && t.month === mi + 1);
                    const rate = row && row.timesheets_due > 0 ? row.submitted_by_3rd / row.timesheets_due : null;
                    return (
                      <td key={mi} className={cn("px-2 py-2 text-center font-black tabular-nums", rate === null ? "text-muted-foreground/30" : scoreColorDec(rate))}>
                        {rate !== null ? pctDec(rate, 0) : "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// SETUP TAB
// ══════════════════════════════════════════════════════════════════════════════
function SetupTab({ year, initial, onSaved }: { year: number; initial: SetupData; onSaved: (s: SetupData) => void }) {
  const [form, setForm] = useState<SetupData>({ ...initial });
  const [saving, setSaving] = useState(false);
  const [newClient, setNewClient] = useState("");
  const [newLeader, setNewLeader] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => { setForm({ ...initial }); }, [JSON.stringify(initial)]);

  async function save() {
    setSaving(true);
    try {
      const res = await fetch(`${BASE}api/hr-ops/setup`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ year, ...form }),
      });
      if (res.ok) {
        const data = await res.json();
        onSaved({ cohort_size: data.cohort_size, leadership_count: data.leadership_count, leadership_names: data.leadership_names, clients: data.clients });
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
      }
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5 max-w-xl">
      <div className="roblox-card p-5 space-y-4">
        <h2 className="font-black text-base text-foreground">⚙️ Year Setup — {year}</h2>
        <p className="text-xs text-muted-foreground">Fill once at the start of the year. This data drives KPI calculations.</p>

        <div>
          <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Starting Headcount (Non-Affiliate Client Employees on Jan 1)</label>
          <input type="number" min={0} className="rpg-input text-sm" value={form.cohort_size}
            onChange={e => setForm(f => ({ ...f, cohort_size: Number(e.target.value) }))} />
        </div>
        <div>
          <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Leadership Positions to Retain</label>
          <input type="number" min={1} className="rpg-input text-sm" value={form.leadership_count}
            onChange={e => setForm(f => ({ ...f, leadership_count: Number(e.target.value) }))} />
        </div>

        <div>
          <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Key Leaders</label>
          <div className="space-y-2">
            {(form.leadership_names ?? []).map((name, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="rpg-input flex-1 text-sm py-2">{name}</span>
                <button onClick={() => setForm(f => ({ ...f, leadership_names: f.leadership_names.filter((_, j) => j !== i) }))}
                  className="text-muted-foreground hover:text-red-400 p-1"><X size={14} /></button>
              </div>
            ))}
            <div className="flex gap-2">
              <input className="rpg-input flex-1 text-sm" placeholder="Name · Title" value={newLeader} onChange={e => setNewLeader(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && newLeader.trim()) { setForm(f => ({ ...f, leadership_names: [...(f.leadership_names ?? []), newLeader.trim()] })); setNewLeader(""); } }} />
              <button onClick={() => { if (newLeader.trim()) { setForm(f => ({ ...f, leadership_names: [...(f.leadership_names ?? []), newLeader.trim()] })); setNewLeader(""); } }}
                className="roblox-btn roblox-btn-ghost p-2"><Plus size={16} /></button>
            </div>
          </div>
        </div>

        <div>
          <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Clients (for Timesheet Tracking)</label>
          <div className="space-y-2">
            {(form.clients ?? []).map((c, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="rpg-input flex-1 text-sm py-2">{c}</span>
                <button onClick={() => setForm(f => ({ ...f, clients: f.clients.filter((_, j) => j !== i) }))}
                  className="text-muted-foreground hover:text-red-400 p-1"><X size={14} /></button>
              </div>
            ))}
            <div className="flex gap-2">
              <input className="rpg-input flex-1 text-sm" placeholder="Client name (e.g. ELM)" value={newClient} onChange={e => setNewClient(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && newClient.trim()) { setForm(f => ({ ...f, clients: [...(f.clients ?? []), newClient.trim()] })); setNewClient(""); } }} />
              <button onClick={() => { if (newClient.trim()) { setForm(f => ({ ...f, clients: [...(f.clients ?? []), newClient.trim()] })); setNewClient(""); } }}
                className="roblox-btn roblox-btn-ghost p-2"><Plus size={16} /></button>
            </div>
          </div>
        </div>

        <button onClick={save} disabled={saving} className="roblox-btn roblox-btn-blue flex items-center gap-2">
          <Save size={14} /> {saving ? "Saving…" : saved ? "✓ Saved!" : "Save Setup"}
        </button>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN PAGE
// ══════════════════════════════════════════════════════════════════════════════
type TopTab = "all-depts" | "hr-ops" | "hr-entry" | "hr-clients" | "hr-setup";

export function ScorecardPage() {
  const { user } = useAuth();
  const isManager = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";
  const nowYear = new Date().getFullYear();
  const [year, setYear] = useState(nowYear);
  const [tab, setTab] = useState<TopTab>("all-depts");

  // All-depts data
  const [allDeptsData, setAllDeptsData] = useState<AllDeptsData | null>(null);
  const [allDeptsLoading, setAllDeptsLoading] = useState(false);
  const [allDeptsError, setAllDeptsError] = useState<string | null>(null);

  // HR ops data
  const [hrData, setHrData] = useState<HRScorecardData | null>(null);
  const [hrLoading, setHrLoading] = useState(false);

  const loadAllDepts = useCallback(async () => {
    setAllDeptsLoading(true); setAllDeptsError(null);
    try {
      const res = await fetch(`${BASE}api/war-room/scorecard?year=${year}`, { credentials: "include" });
      if (res.ok) setAllDeptsData(await res.json());
      else setAllDeptsError("Failed to load scorecard data.");
    } catch { setAllDeptsError("Network error."); }
    finally { setAllDeptsLoading(false); }
  }, [year]);

  const loadHr = useCallback(async () => {
    setHrLoading(true);
    try {
      const res = await fetch(`${BASE}api/hr-ops/scorecard?year=${year}`, { credentials: "include" });
      if (res.ok) setHrData(await res.json());
    } finally { setHrLoading(false); }
  }, [year]);

  useEffect(() => { loadAllDepts(); }, [loadAllDepts]);
  useEffect(() => {
    if (isManager && (tab === "hr-ops" || tab === "hr-entry" || tab === "hr-clients" || tab === "hr-setup")) {
      loadHr();
    }
  }, [tab, loadHr, isManager]);

  const TOP_TABS = [
    { id: "all-depts" as TopTab, label: "🏆 All Departments",    icon: <BarChart2 size={14} />, managerOnly: false },
    { id: "hr-ops"   as TopTab, label: "📈 HR Ops Scorecard",    icon: <Table size={14} />,     managerOnly: true },
    { id: "hr-entry" as TopTab, label: "✏️ Data Entry",          icon: <Edit3 size={14} />,     managerOnly: true },
    { id: "hr-clients"as TopTab,label: "📊 Client Analysis",     icon: <BarChart2 size={14} />, managerOnly: true },
    { id: "hr-setup" as TopTab, label: "⚙️ HR Setup",            icon: <Settings size={14} />,  managerOnly: true },
  ];

  const visibleTabs = TOP_TABS.filter(t => !t.managerOnly || isManager);

  const YEARS = [nowYear - 1, nowYear, nowYear + 1];

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl text-foreground">📊 Scorecard Hub</h1>
          <p className="text-muted-foreground text-sm mt-1">
            All-departments guild performance · HR Operations KPIs
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select value={year} onChange={e => setYear(Number(e.target.value))} className="rpg-input text-sm">
            {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button onClick={() => { if (tab === "all-depts") loadAllDepts(); else loadHr(); }}
            className="roblox-btn roblox-btn-ghost p-2.5" title="Refresh">
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* Top-level tab bar */}
      <div className="flex flex-wrap gap-1 rounded-2xl border border-border bg-white/2 p-1">
        {visibleTabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={cn("flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-black transition-all",
              tab === t.id
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* ── All Departments tab ── */}
      {tab === "all-depts" && (
        allDeptsLoading ? (
          <div className="roblox-card p-16 flex flex-col items-center justify-center gap-4">
            <div className="text-5xl animate-bounce">📊</div>
            <p className="font-black text-muted-foreground">Calculating scores…</p>
          </div>
        ) : allDeptsError ? (
          <div className="roblox-card p-10 text-center text-muted-foreground">{allDeptsError}</div>
        ) : allDeptsData ? (
          <div className="space-y-5">
            <AllDeptsSummary guilds={allDeptsData.guilds} />
            <div className="roblox-card p-4 flex items-center gap-3 text-xs text-muted-foreground">
              <span className="font-black text-foreground">Legend:</span>
              <span>Scores are % of target achieved per quarter. Expand any guild row to see individual KPI breakdowns.</span>
            </div>
            <div className="space-y-4">
              {allDeptsData.guilds.map((guild, i) => (
                <motion.div key={guild.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
                  <GuildCard guild={guild} />
                </motion.div>
              ))}
            </div>
          </div>
        ) : null
      )}

      {/* ── HR Ops tabs — require manager ── */}
      {(tab === "hr-ops" || tab === "hr-entry" || tab === "hr-clients" || tab === "hr-setup") && !isManager && (
        <div className="roblox-card p-12 text-center text-muted-foreground">
          <div className="text-5xl mb-3">🔒</div>
          <p className="font-black">Manager access required</p>
        </div>
      )}

      {tab === "hr-ops" && isManager && (
        hrLoading ? (
          <div className="flex justify-center py-20"><div className="text-4xl animate-bounce">📈</div></div>
        ) : hrData ? (
          <HROpsScorecard data={hrData} year={year} />
        ) : null
      )}

      {tab === "hr-entry" && isManager && (
        hrLoading ? (
          <div className="flex justify-center py-20"><div className="text-4xl animate-bounce">✏️</div></div>
        ) : hrData ? (
          <DataEntryTab year={year} setup={hrData.setup} kpiDefs={hrData.kpiDefs} onSaved={loadHr} />
        ) : null
      )}

      {tab === "hr-clients" && isManager && (
        hrData ? (
          <ClientAnalysisTab year={year} setup={hrData.setup} onSaved={loadHr} />
        ) : hrLoading ? (
          <div className="flex justify-center py-20"><div className="text-4xl animate-bounce">📊</div></div>
        ) : null
      )}

      {tab === "hr-setup" && isManager && (
        hrData ? (
          <SetupTab year={year} initial={hrData.setup} onSaved={newSetup => {
            setHrData(prev => prev ? { ...prev, setup: newSetup } : prev);
            loadHr();
          }} />
        ) : hrLoading ? (
          <div className="flex justify-center py-20"><div className="text-4xl animate-bounce">⚙️</div></div>
        ) : null
      )}
    </div>
  );
}
