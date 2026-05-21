import React, { useState, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth-context";
import {
  Loader2, Clock, Users, TrendingUp, AlertTriangle, CheckCircle,
  Target, Building2, BarChart3, Briefcase, Info,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { HRBPImportModal } from "./HRBPImportModal";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");
const HRBP_COLOR = "#6366f1";

// ─── Types ────────────────────────────────────────────────────────────────────
interface StrategicKpis {
  avgTimeToSource: number; avgTimeToFill: number; avgTimeToHire: number;
  offerAcceptanceRate: number; avgCvAcceptance: number;
  totalHires: number; totalApplicants: number;
  aiCostPerHireJod: number; aiCostTotalJod: number;
  totalReachedClientReview: number; totalReachedInterview: number;
}
interface JobTypeSummaryItem { activeCount: number; targetDays: number; avgActualDays: number; }
interface JobTypeSla {
  jobId: number; title: string; type: string;
  daysOpen: number; sourcingAvg: number | null; sourcingSla: number; status: string;
}
interface SlaBreachItem { jobId: number; title: string; company: string; daysOpen: number; avgSourcing: number; }
interface TeamMember { recruiter: string; slaHitPct: number; avgTts: number; execDelayJobs: number; daysBlocked: number; jobCount: number; }
interface ClientItem { client: string; avgReviewDays: number | null; stalledJobs: number; jobCount: number; }
interface SourcingItem { source: string; candidates: number; reachedInterview: number; hires: number; selectionPct: number; }
interface WatchlistItem { jobId: number; title: string; company: string; daysOpen: number; health: string; }
interface SnapshotData {
  reportDate: string;
  strategicKpis: StrategicKpis;
  jobTypeSummary: Record<string, JobTypeSummaryItem>;
  jobTypeSlas: JobTypeSla[]; activeSlaBreaches: SlaBreachItem[];
  teamPerformance: TeamMember[]; clientHub: ClientItem[];
  sourcingRoi: SourcingItem[]; criticalWatchlist: WatchlistItem[];
}

// ─── HRBP KPI Definitions ─────────────────────────────────────────────────────
interface HrbpKpiDef {
  id: number; code: string; emoji: string; color: string;
  desc: string; target: string; weight: number; freq: string;
  formula: string; formulaPlain: string;
  getScore: (k: StrategicKpis) => number | null;
  getRaw:   (k: StrategicKpis) => string;
}

const HRBP_KPIS: HrbpKpiDef[] = [
  {
    id: 1, code: "HRBP1", emoji: "⏱️", color: "#6366f1",
    desc: "Avg Time to Source", target: "≤5 days", weight: 0.25, freq: "Per Batch",
    formula: "∑ (Date → Client Review − Job Start) ÷ Total Batches",
    formulaPlain: "Average days from job activation (or previous batch rejection) until candidates are sent to the client for review. Lower is faster.",
    getScore: k => k.avgTimeToSource > 0 ? parseFloat((Math.min(5 / k.avgTimeToSource, 1.0) * 100).toFixed(2)) : null,
    getRaw:   k => `${k.avgTimeToSource}d avg`,
  },
  {
    id: 2, code: "HRBP2", emoji: "📅", color: "#10b981",
    desc: "Avg Time to Fill", target: "≤30 days", weight: 0.20, freq: "Per Hire",
    formula: "∑ (Offer Accepted Date − Job Activated Date) ÷ Total Hires",
    formulaPlain: "Average calendar days from when a job opens until an offer is accepted. Measures end-to-end hiring speed.",
    getScore: k => k.avgTimeToFill > 0 ? parseFloat((Math.min(30 / k.avgTimeToFill, 1.0) * 100).toFixed(2)) : null,
    getRaw:   k => `${k.avgTimeToFill}d avg`,
  },
  {
    id: 3, code: "HRBP3", emoji: "📋", color: "#f59e0b",
    desc: "CV Acceptance Rate", target: "≥70%", weight: 0.15, freq: "Per Batch",
    formula: "Avg [ (Candidates at 'Interview Scheduled') ÷ (Batch Size) × 100 ]",
    formulaPlain: "Average share of submitted candidates who advance to interview stage per batch. Measures CV quality and client alignment.",
    getScore: k => parseFloat((Math.min(k.avgCvAcceptance / 70, 1.0) * 100).toFixed(2)),
    getRaw:   k => `${k.avgCvAcceptance}%`,
  },
  {
    id: 4, code: "HRBP4", emoji: "🤝", color: "#8b5cf6",
    desc: "Offer Acceptance Rate", target: "≥85%", weight: 0.20, freq: "Monthly",
    formula: "Total Offers Accepted ÷ Total Valid Offers Sent × 100",
    formulaPlain: "Percentage of job offers that candidates accept. Reflects compensation competitiveness, candidate fit, and recruiter prep quality.",
    getScore: k => parseFloat((Math.min(k.offerAcceptanceRate / 85, 1.0) * 100).toFixed(2)),
    getRaw:   k => `${k.offerAcceptanceRate}%`,
  },
  {
    id: 5, code: "HRBP5", emoji: "💰", color: "#0ea5e9",
    desc: "AI Cost per Hire", target: "≤150 JOD/hire", weight: 0.20, freq: "Cumulative",
    formula: "[∑ OpenAI Spend (USD) × 0.71 JOD/USD] ÷ Candidates Accepted",
    formulaPlain: "Total AI screening costs converted to JOD, divided by accepted hires. Measures the cost efficiency of AI-assisted sourcing.",
    getScore: k => k.aiCostPerHireJod > 0 ? parseFloat((Math.min(150 / k.aiCostPerHireJod, 1.0) * 100).toFixed(2)) : null,
    getRaw:   k => `${k.aiCostPerHireJod} JOD`,
  },
];

function computeWeightedTotal(k: StrategicKpis): number | null {
  let total = 0, totalWeight = 0;
  for (const kpi of HRBP_KPIS) {
    const score = kpi.getScore(k);
    if (score !== null) { total += score * kpi.weight; totalWeight += kpi.weight; }
  }
  return totalWeight > 0 ? total / totalWeight : null;
}

// ─── Shared helpers ───────────────────────────────────────────────────────────
function healthTier(pct: number | null): { label: string; color: string; bg: string } {
  if (pct === null) return { label: "No Data", color: "#94a3b8", bg: "#94a3b815" };
  if (pct >= 95)    return { label: "On Target", color: "#4ade80", bg: "#4ade8015" };
  if (pct >= 80)    return { label: "Healthy",   color: "#60a5fa", bg: "#60a5fa15" };
  if (pct >= 60)    return { label: "At Risk",   color: "#fb923c", bg: "#fb923c15" };
  return                   { label: "Critical",  color: "#f87171", bg: "#f8717115" };
}

function statusColor(status: string) {
  if (status === "red")    return { color: "#f87171", bg: "#f8717115", label: "Breaching" };
  if (status === "orange") return { color: "#fb923c", bg: "#fb923c15", label: "At Risk" };
  return                          { color: "#4ade80", bg: "#4ade8015", label: "On Target" };
}

function clientStatus(item: ClientItem): { label: string; color: string; bg: string } {
  if (item.avgReviewDays !== null && item.avgReviewDays >= 15)
    return { label: "Client Delay Risk", color: "#fb923c", bg: "#fb923c15" };
  if (item.stalledJobs >= 2)
    return { label: "Intervention", color: "#f59e0b", bg: "#f59e0b15" };
  return { label: "Healthy", color: "#4ade80", bg: "#4ade8015" };
}

function slaHitColor(pct: number) {
  if (pct >= 90) return "#4ade80";
  if (pct >= 70) return "#fb923c";
  return "#f87171";
}

// ─── ScoreGauge ───────────────────────────────────────────────────────────────
function ScoreGauge({ pct, color, size = 64 }: { pct: number | null; color: string; size?: number }) {
  const radius   = (size - 12) / 2;
  const circ     = 2 * Math.PI * radius;
  const progress = pct !== null ? Math.min(pct, 100) / 100 : 0;
  const dash     = progress * circ;
  return (
    <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={8} />
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none"
        stroke={pct !== null ? color : "#94a3b8"} strokeWidth={8}
        strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
        style={{ transition: "stroke-dasharray 0.8s ease", filter: pct !== null ? `drop-shadow(0 0 6px ${color}88)` : "none" }} />
    </svg>
  );
}

// ─── Formula tooltip ──────────────────────────────────────────────────────────
function FormulaTooltip({ formula, formulaPlain }: { formula: string; formulaPlain: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={e => { e.stopPropagation(); setOpen(v => !v); }}
        className="text-muted-foreground/40 hover:text-muted-foreground transition-colors p-0.5 rounded"
        title="View formula">
        <Info size={11} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-6 z-50 w-64 rounded-xl border border-border bg-card shadow-xl p-3 space-y-2">
            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Formula</p>
            <p className="font-mono text-[11px] text-foreground leading-relaxed">{formula}</p>
            <p className="text-[10px] text-muted-foreground leading-relaxed border-t border-border pt-2">{formulaPlain}</p>
          </div>
        </>
      )}
    </div>
  );
}

// ─── KPI Card (gauge-style, matching HR/AM) ────────────────────────────────
function KpiCard({ kpiDef, kpis }: { kpiDef: HrbpKpiDef; kpis: StrategicKpis }) {
  const pct  = kpiDef.getScore(kpis);
  const tier = healthTier(pct);
  return (
    <div className="roblox-card p-4 flex flex-col gap-3 hover:border-primary/30 transition-all duration-200 group">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-1">
            <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded border"
              style={{ color: kpiDef.color, borderColor: `${kpiDef.color}44`, background: `${kpiDef.color}12` }}>
              {kpiDef.code}
            </span>
            <span className="text-[10px] font-black px-1.5 py-0.5 rounded"
              style={{ color: tier.color, background: tier.bg }}>
              {tier.label}
            </span>
            <FormulaTooltip formula={kpiDef.formula} formulaPlain={kpiDef.formulaPlain} />
          </div>
          <p className="text-xs font-bold text-foreground leading-snug">{kpiDef.desc}</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">Weight: {(kpiDef.weight * 100).toFixed(0)}%</p>
        </div>
        <div className="relative flex-shrink-0">
          <ScoreGauge pct={pct} color={kpiDef.color} size={64} />
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-xs font-black" style={{ color: pct !== null ? kpiDef.color : "#94a3b8" }}>
              {pct !== null ? `${Math.min(Math.round(pct), 100)}%` : "N/A"}
            </span>
          </div>
        </div>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-muted-foreground font-bold">Target</span>
          <span className="text-foreground font-bold">{kpiDef.target}</span>
        </div>
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-muted-foreground font-bold">Actual</span>
          <span className="font-bold" style={{ color: pct !== null ? kpiDef.color : "#94a3b8" }}>{kpiDef.getRaw(kpis)}</span>
        </div>
      </div>
      {pct !== null && (
        <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
          <div className="h-full rounded-full transition-all duration-700"
            style={{ width: `${Math.min(pct, 100)}%`, background: kpiDef.color, boxShadow: `0 0 8px ${kpiDef.color}66` }} />
        </div>
      )}
    </div>
  );
}

// ─── SummaryBadge ─────────────────────────────────────────────────────────────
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

// ─── MetricCard (flat) ────────────────────────────────────────────────────────
function MetricCard({ label, value, sub, icon, iconColor }: {
  label: string; value: string; sub?: string; icon: React.ReactNode; iconColor: string;
}) {
  return (
    <div className="roblox-card px-4 py-3 flex items-start gap-3">
      <div className="w-9 h-9 rounded-xl flex items-center justify-center border flex-shrink-0 mt-0.5"
        style={{ background: `${iconColor}18`, borderColor: `${iconColor}33`, color: iconColor }}>
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider leading-tight">{label}</div>
        <div className="text-2xl font-black text-foreground mt-0.5">{value}</div>
        {sub && <div className="text-[10px] text-muted-foreground mt-0.5">{sub}</div>}
      </div>
    </div>
  );
}

// ─── JobTypeCard ──────────────────────────────────────────────────────────────
function JobTypeCard({ typeKey, summary }: { typeKey: string; summary: JobTypeSummaryItem }) {
  const labels: Record<string, string> = { pilot_client: "Pilot Client", new: "New Role", replacement: "Replacement Role" };
  const colors: Record<string, string> = { pilot_client: "#6366f1", new: "#10b981", replacement: "#f59e0b" };
  const label = labels[typeKey] ?? typeKey;
  const color = colors[typeKey] ?? HRBP_COLOR;
  const onTarget = summary.avgActualDays <= summary.targetDays;
  return (
    <div className="roblox-card p-4 space-y-3" style={{ borderColor: `${color}33` }}>
      <div className="flex items-center justify-between">
        <span className="font-black text-sm" style={{ color }}>{label}</span>
        <span className="text-[10px] font-black px-2 py-0.5 rounded-full border"
          style={{ color, borderColor: `${color}44`, background: `${color}12` }}>
          {summary.activeCount} Active
        </span>
      </div>
      <div className="space-y-2 text-xs">
        <div className="flex justify-between items-center">
          <span className="text-muted-foreground font-bold">Sourcing Target</span>
          <span className="font-black text-foreground">{summary.targetDays} Days</span>
        </div>
        <div className="flex justify-between items-center">
          <span className="text-muted-foreground font-bold">Actual Avg TTS</span>
          <span className="font-black" style={{ color: onTarget ? "#4ade80" : "#fb923c" }}>
            {summary.avgActualDays} Days
          </span>
        </div>
      </div>
      <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
        <div className="h-full rounded-full transition-all duration-700"
          style={{
            width: `${Math.min((summary.avgActualDays / summary.targetDays) * 100, 120)}%`,
            background: onTarget ? "#4ade80" : "#fb923c",
            boxShadow: `0 0 6px ${onTarget ? "#4ade80" : "#fb923c"}66`,
          }} />
      </div>
    </div>
  );
}

const STATUS_ORDER: Record<string, number> = { red: 0, orange: 1, green: 2 };

// ─── Tab: Master Page Overview ────────────────────────────────────────────────
function OverviewTab({ data }: { data: SnapshotData }) {
  const k = data.strategicKpis;
  const [jobFilter, setJobFilter] = useState<string>("all");
  const [jobSearch, setJobSearch] = useState("");

  const sortedJobs = useMemo(
    () => [...data.jobTypeSlas].sort(
      (a, b) => (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3)
    ),
    [data.jobTypeSlas],
  );

  const filteredJobs = useMemo(() => {
    const q = jobSearch.toLowerCase();
    return sortedJobs.filter(job => {
      const byStatus =
        jobFilter === "all"    ? true :
        jobFilter === "red"    ? job.status === "red" :
        jobFilter === "orange" ? job.status === "orange" :
        jobFilter === "green"  ? job.status === "green" :
        job.type === jobFilter;
      const bySearch = !q || job.title.toLowerCase().includes(q);
      return byStatus && bySearch;
    });
  }, [sortedJobs, jobFilter, jobSearch]);

  const filterBtns: { key: string; label: string; color: string }[] = [
    { key: "all",         label: "All",         color: "#94a3b8" },
    { key: "red",         label: "🔴 Breached", color: "#f87171" },
    { key: "orange",      label: "🟠 At Risk",  color: "#fb923c" },
    { key: "green",       label: "🟢 On Track", color: "#4ade80" },
    { key: "pilot_client",label: "Pilot",       color: "#6366f1" },
    { key: "new",         label: "New",         color: "#10b981" },
    { key: "replacement", label: "Replace",     color: "#f59e0b" },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <MetricCard label="Avg Time to Source" value={`${k.avgTimeToSource}d`}
          icon={<Clock className="w-4 h-4" />} iconColor="#6366f1" />
        <MetricCard label="Avg Time to Fill" value={`${k.avgTimeToFill}d`}
          icon={<Clock className="w-4 h-4" />} iconColor="#8b5cf6" />
        <MetricCard label="Avg CV Acceptance" value={`${k.avgCvAcceptance}%`}
          icon={<CheckCircle className="w-4 h-4" />} iconColor="#10b981" />
        <MetricCard label="Offer Acceptance Rate" value={`${k.offerAcceptanceRate}%`}
          icon={<CheckCircle className="w-4 h-4" />} iconColor="#4ade80" />
        <MetricCard label="Total AI Cost / Hire" value={`${k.aiCostPerHireJod} JOD`}
          sub={`Total: ${k.aiCostTotalJod} JOD · ${k.totalHires} hires`}
          icon={<TrendingUp className="w-4 h-4" />} iconColor="#f59e0b" />
      </div>

      <div>
        <h2 className="font-black text-sm text-foreground mb-3">Performance & SLAs by Job Type</h2>
        <div className="grid sm:grid-cols-3 gap-4">
          {Object.entries(data.jobTypeSummary).map(([key, summary]) => (
            <JobTypeCard key={key} typeKey={key} summary={summary} />
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="font-black text-sm text-red-400 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> Actionable SLA Breaches
            </h2>
            <p className="text-[10px] text-muted-foreground mt-0.5">Jobs actively failing their sourcing SLA target.</p>
          </div>
          <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-red-500/15 text-red-400 border border-red-500/30">
            {data.activeSlaBreaches.length} Jobs Bleeding Time
          </span>
        </div>
        <div className="roblox-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-border bg-white/[0.02]">
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Job ID</th>
                <th className="text-left px-4 py-2.5 text-muted-foreground font-bold">Job Title</th>
                <th className="text-left px-3 py-2.5 text-muted-foreground font-bold">Company</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Days Open</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Avg Sourcing (d)</th>
              </tr></thead>
              <tbody>
                {data.activeSlaBreaches.map((b, i) => (
                  <tr key={b.jobId} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                    <td className="px-3 py-3 text-center">
                      <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded bg-red-500/15 text-red-400">#{b.jobId}</span>
                    </td>
                    <td className="px-4 py-3 font-bold text-foreground">{b.title}</td>
                    <td className="px-3 py-3 text-muted-foreground">{b.company}</td>
                    <td className="px-3 py-3 text-center"><span className="font-black text-red-400">{b.daysOpen}d</span></td>
                    <td className="px-3 py-3 text-center"><span className="font-black text-orange-400">{b.avgSourcing}d</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
          <h2 className="font-black text-sm text-foreground">All Active Jobs — SLA Status</h2>
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Search job title…"
              value={jobSearch}
              onChange={e => setJobSearch(e.target.value)}
              className="rpg-input text-xs py-1.5 px-3 h-8 w-44"
            />
            <span className="text-[10px] text-muted-foreground font-bold">{filteredJobs.length} shown</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {filterBtns.map(btn => (
            <button
              key={btn.key}
              onClick={() => setJobFilter(btn.key)}
              className={cn(
                "text-[11px] font-black px-3 py-1 rounded-full border transition-all",
                jobFilter === btn.key
                  ? "text-white border-transparent"
                  : "text-muted-foreground border-border hover:border-primary/40 bg-transparent"
              )}
              style={jobFilter === btn.key ? { background: btn.color, borderColor: btn.color } : {}}
            >
              {btn.label}
            </button>
          ))}
        </div>
        <div className="roblox-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-border bg-white/[0.02]">
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">ID</th>
                <th className="text-left px-4 py-2.5 text-muted-foreground font-bold">Job Title</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Type</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Days Open</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Avg / SLA</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Status</th>
              </tr></thead>
              <tbody>
                {filteredJobs.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground font-bold">No jobs match the current filter.</td></tr>
                ) : filteredJobs.map((job, i) => {
                  const sc = statusColor(job.status);
                  const typeLabel = job.type === "pilot_client" ? "Pilot" : job.type === "new" ? "New" : "Replace";
                  const typeColor = job.type === "pilot_client" ? "#6366f1" : job.type === "new" ? "#10b981" : "#f59e0b";
                  return (
                    <tr key={job.jobId} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                      <td className="px-3 py-2.5 text-center">
                        <span className="font-mono text-[10px] font-black text-muted-foreground">#{job.jobId}</span>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-foreground">{job.title}</td>
                      <td className="px-3 py-2.5 text-center">
                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded border"
                          style={{ color: typeColor, borderColor: `${typeColor}44`, background: `${typeColor}12` }}>
                          {typeLabel}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center text-muted-foreground">{job.daysOpen}d</td>
                      <td className="px-3 py-2.5 text-center">
                        {job.sourcingAvg !== null
                          ? <span>{job.sourcingAvg}d / {job.sourcingSla}d</span>
                          : <span className="text-muted-foreground/40">— / {job.sourcingSla}d</span>}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded"
                          style={{ color: sc.color, background: sc.bg }}>{sc.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Tab: Team Scorecards ─────────────────────────────────────────────────────
function TeamTab({ data }: { data: SnapshotData }) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-black text-sm text-foreground">Team Performance Leaderboard</h2>
        <p className="text-[10px] text-muted-foreground mt-0.5">Evaluated on Speed, Execution, and SLA Compliance</p>
      </div>
      <div className="roblox-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-border bg-white/[0.02]">
              <th className="text-left px-4 py-3 text-muted-foreground font-bold">Recruiter</th>
              <th className="text-center px-3 py-3 font-bold" style={{ color: HRBP_COLOR }}>SLA Hit Rate</th>
              <th className="text-center px-3 py-3 text-muted-foreground font-bold">Avg TTS (Per Batch)</th>
              <th className="text-center px-3 py-3 font-bold text-orange-400">Execution Delay</th>
              <th className="text-center px-3 py-3 font-bold text-orange-400">Days Blocked by Client</th>
              <th className="text-center px-3 py-3 text-muted-foreground font-bold">Active Jobs</th>
            </tr></thead>
            <tbody>
              {data.teamPerformance.map((m, i) => {
                const hitColor = slaHitColor(m.slaHitPct);
                return (
                  <tr key={m.recruiter} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                    <td className="px-4 py-3 font-black text-foreground">{m.recruiter}</td>
                    <td className="px-3 py-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <span className="font-black text-sm" style={{ color: hitColor }}>{m.slaHitPct}%</span>
                        {m.slaHitPct >= 90
                          ? <CheckCircle className="w-3.5 h-3.5" style={{ color: hitColor }} />
                          : <AlertTriangle className="w-3.5 h-3.5" style={{ color: hitColor }} />}
                      </div>
                      <div className="mt-1 h-1 rounded-full bg-white/10 overflow-hidden max-w-[60px] mx-auto">
                        <div className="h-full rounded-full" style={{ width: `${m.slaHitPct}%`, background: hitColor }} />
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center font-bold text-foreground">{m.avgTts} Days</td>
                    <td className="px-3 py-3 text-center">
                      {m.execDelayJobs > 0
                        ? <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-orange-500/15 text-orange-400 font-black border border-orange-500/30">
                            <AlertTriangle className="w-3 h-3" /> {m.execDelayJobs} Job &gt; 2× SLA
                          </span>
                        : <span className="text-muted-foreground">0 Jobs</span>}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {m.daysBlocked > 0
                        ? <span className="font-black px-2 py-1 rounded-lg" style={{ background: "#f59e0b20", color: "#f59e0b" }}>{m.daysBlocked} Days</span>
                        : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-3 text-center"><span className="font-black text-foreground">{m.jobCount}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {data.teamPerformance.map(m => {
          const hitColor = slaHitColor(m.slaHitPct);
          return (
            <div key={m.recruiter} className="roblox-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-black border"
                    style={{ background: `${HRBP_COLOR}20`, borderColor: `${HRBP_COLOR}44`, color: HRBP_COLOR }}>
                    {m.recruiter[0]}
                  </div>
                  <span className="font-black text-sm text-foreground">{m.recruiter}</span>
                </div>
                <span className="text-lg font-black" style={{ color: hitColor }}>{m.slaHitPct}%</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <div><span className="text-muted-foreground">Avg TTS</span><div className="font-black text-foreground">{m.avgTts}d</div></div>
                <div><span className="text-muted-foreground">Active Jobs</span><div className="font-black text-foreground">{m.jobCount}</div></div>
                <div><span className="text-muted-foreground">Exec Delays</span><div className="font-black" style={{ color: m.execDelayJobs > 0 ? "#fb923c" : "#4ade80" }}>{m.execDelayJobs}</div></div>
                <div><span className="text-muted-foreground">Days Blocked</span><div className="font-black" style={{ color: m.daysBlocked > 0 ? "#f59e0b" : "#4ade80" }}>{m.daysBlocked || "—"}</div></div>
              </div>
              <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${m.slaHitPct}%`, background: hitColor, boxShadow: `0 0 6px ${hitColor}66` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Tab: Client Hub ──────────────────────────────────────────────────────────
function ClientHubTab({ data }: { data: SnapshotData }) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-black text-sm text-foreground">Client-Specific Health & Alignment</h2>
        <p className="text-[10px] text-muted-foreground mt-0.5">Grouped by Company</p>
      </div>
      <div className="roblox-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-border bg-white/[0.02]">
              <th className="text-left px-4 py-2.5 text-muted-foreground font-bold">Client Company</th>
              <th className="text-center px-3 py-2.5 font-bold text-orange-400">Avg Client Review Time</th>
              <th className="text-center px-3 py-2.5 font-bold text-orange-400">Stalled Jobs (&gt;7d)</th>
              <th className="text-center px-3 py-2.5 font-bold" style={{ color: HRBP_COLOR }}>Total Jobs</th>
              <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Status</th>
            </tr></thead>
            <tbody>
              {data.clientHub.map((c, i) => {
                const st = clientStatus(c);
                return (
                  <tr key={c.client} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-3.5 h-3.5 text-muted-foreground/50 shrink-0" />
                        <span className="font-bold text-foreground">{c.client}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center">
                      {c.avgReviewDays !== null
                        ? <span className="font-black" style={{ color: c.avgReviewDays >= 10 ? "#fb923c" : "#4ade80" }}>{c.avgReviewDays} Days</span>
                        : <span className="text-muted-foreground/40">—</span>}
                    </td>
                    <td className="px-3 py-3 text-center">
                      <span className="font-black" style={{ color: c.stalledJobs > 0 ? "#fb923c" : "#4ade80" }}>{c.stalledJobs}</span>
                    </td>
                    <td className="px-3 py-3 text-center font-black" style={{ color: HRBP_COLOR }}>{c.jobCount}</td>
                    <td className="px-3 py-3 text-center">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded" style={{ color: st.color, background: st.bg }}>{st.label}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Tab: Sourcing ROI ────────────────────────────────────────────────────────
function SourcingRoiTab({ data }: { data: SnapshotData }) {
  const maxCandidates = Math.max(...data.sourcingRoi.map(s => s.candidates));
  const colors = ["#6366f1", "#10b981", "#f59e0b", "#ec4899"];
  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-black text-sm text-foreground">Sourcing Channel Performance</h2>
        <p className="text-[10px] text-muted-foreground mt-0.5">Candidates → Interview → Hire funnel by source</p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {data.sourcingRoi.map((s, i) => {
          const color = colors[i] ?? HRBP_COLOR;
          const hirePct = s.candidates > 0 ? ((s.hires / s.candidates) * 100).toFixed(2) : "0";
          return (
            <div key={s.source} className="roblox-card p-4 space-y-3" style={{ borderColor: `${color}33` }}>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
                <span className="font-black text-sm text-foreground">{s.source}</span>
              </div>
              <div className="text-3xl font-black" style={{ color }}>{s.candidates.toLocaleString()}</div>
              <div className="text-[10px] text-muted-foreground">Candidates</div>
              <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                <div className="roblox-card px-2 py-1.5"><div className="text-muted-foreground">Interviewed</div><div className="font-black text-foreground">{s.reachedInterview}</div></div>
                <div className="roblox-card px-2 py-1.5"><div className="text-muted-foreground">Hired</div><div className="font-black" style={{ color }}>{s.hires}</div></div>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10px]">
                  <span className="text-muted-foreground">Selection Rate</span>
                  <span className="font-black" style={{ color }}>{hirePct}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-700"
                    style={{ width: `${Math.min(s.candidates / maxCandidates * 100, 100)}%`, background: color, boxShadow: `0 0 6px ${color}66` }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="roblox-card overflow-hidden">
        <div className="px-5 py-3 border-b border-border bg-white/[0.02]">
          <span className="font-black text-sm text-foreground">Sourcing Funnel Summary</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-border">
              <th className="text-left px-4 py-2.5 text-muted-foreground font-bold">Source</th>
              <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Candidates</th>
              <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Reached Interview</th>
              <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Hires</th>
              <th className="text-center px-3 py-2.5 font-bold" style={{ color: HRBP_COLOR }}>Selection %</th>
            </tr></thead>
            <tbody>
              {data.sourcingRoi.map((s, i) => {
                const color = colors[i] ?? HRBP_COLOR;
                return (
                  <tr key={s.source} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
                        <span className="font-bold text-foreground">{s.source}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold text-foreground">{s.candidates.toLocaleString()}</td>
                    <td className="px-3 py-2.5 text-center text-muted-foreground">{s.reachedInterview}</td>
                    <td className="px-3 py-2.5 text-center font-black" style={{ color }}>{s.hires}</td>
                    <td className="px-3 py-2.5 text-center font-black" style={{ color }}>
                      {(s.selectionPct < 0.1 ? (s.selectionPct * 100).toFixed(2) : s.selectionPct.toFixed(2))}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Tab: Critical Jobs Watchlist ─────────────────────────────────────────────
function WatchlistTab({ data }: { data: SnapshotData }) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-black text-sm text-red-400 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> Critical Jobs Watchlist
        </h2>
        <p className="text-[10px] text-muted-foreground mt-0.5">
          Live list of individual requisitions failing SLAs or experiencing severe stage delays.
        </p>
      </div>
      <div className="roblox-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-border bg-white/[0.02]">
              <th className="text-left px-4 py-2.5 text-muted-foreground font-bold">Job Title & Client</th>
              <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Days Open</th>
              <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Health</th>
            </tr></thead>
            <tbody>
              {data.criticalWatchlist.map((job, i) => {
                const sc = statusColor(job.health);
                return (
                  <tr key={job.jobId} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                    <td className="px-4 py-3">
                      <div className="font-bold text-foreground">{job.title}</div>
                      <div className="text-muted-foreground mt-0.5">{job.company}</div>
                    </td>
                    <td className="px-3 py-3 text-center font-black text-red-400">{job.daysOpen}d</td>
                    <td className="px-3 py-3 text-center">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded" style={{ color: sc.color, background: sc.bg }}>{sc.label}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
type DashTab = "overview" | "team" | "clients" | "sourcing" | "watchlist";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = [CURRENT_YEAR - 1, CURRENT_YEAR, CURRENT_YEAR + 1];

export function HRBPDashboardPage() {
  const { user } = useAuth();
  const deptName  = ((user as unknown as { departmentName?: string | null })?.departmentName ?? "").toLowerCase();
  const canView   = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER" || deptName.includes("hrbp");
  const canUpload = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";
  const [tab, setTab] = useState<DashTab>("overview");
  const [showImport, setShowImport] = useState(false);
  const [year, setYear]       = useState(CURRENT_YEAR);
  const [quarter, setQuarter] = useState<1 | 2 | 3 | 4>(() => Math.ceil((new Date().getMonth() + 1) / 3) as 1 | 2 | 3 | 4);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);
  const queryClient = useQueryClient();

  async function doClearHrbp() {
    setClearBusy(true);
    try {
      const res = await fetch(`${API}/api/hrbp-ops/snapshot`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ year, quarter }),
      });
      if (!res.ok) throw new Error((await res.json()).message ?? "Failed");
      await queryClient.invalidateQueries({ queryKey: ["hrbp-snapshot"] });
      setConfirmClear(false);
    } catch (err) {
      alert(`Failed to clear: ${(err as Error).message}`);
    } finally {
      setClearBusy(false);
    }
  }

  const { data: snap, isLoading } = useQuery<{ data: SnapshotData | null; reportDate: string | null; year: number | null; quarter: number | null }>({
    queryKey: ["hrbp-snapshot", year, quarter],
    queryFn: async () => {
      const res = await fetch(`${API}/api/hrbp-ops/snapshot?year=${year}&quarter=${quarter}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch HRBP snapshot");
      return res.json();
    },
    enabled: canView,
  });

  if (!canView) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            <span style={{ color: HRBP_COLOR }}>HRBP</span> Dashboard
          </h1>
        </div>
        <div className="roblox-card py-20 text-center">
          <div className="text-4xl mb-3">🔒</div>
          <p className="font-black text-muted-foreground">HRBP data is visible to managers and administrators.</p>
        </div>
      </div>
    );
  }

  const dashTabs: { id: DashTab; label: string; emoji: string }[] = [
    { id: "overview",  label: "Master Overview",   emoji: "📊" },
    { id: "team",      label: "Team Scorecards",   emoji: "👥" },
    { id: "clients",   label: "Client Hub",        emoji: "🏢" },
    { id: "sourcing",  label: "Sourcing ROI",      emoji: "🎯" },
    { id: "watchlist", label: "Critical Watchlist",emoji: "🚨" },
  ];

  const snapData   = snap?.data ?? null;
  const kpis       = snapData?.strategicKpis ?? null;
  const totalScore = kpis ? computeWeightedTotal(kpis) : null;
  const overallTier= healthTier(totalScore);
  const kpisWithData = kpis ? HRBP_KPIS.filter(k => k.getScore(kpis) !== null).length : 0;
  const totalActiveJobs = snapData
    ? (snapData.jobTypeSummary.pilot_client?.activeCount ?? 0)
    + (snapData.jobTypeSummary.new?.activeCount ?? 0)
    + (snapData.jobTypeSummary.replacement?.activeCount ?? 0)
    : 0;

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            <span style={{ color: HRBP_COLOR }}>HRBP</span> Dashboard
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Recruitment KPIs, sourcing performance & team health
            {snap?.reportDate && <span className="ml-2 text-muted-foreground/50">· as of {snap.reportDate}</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Year selector */}
          <select
            value={year}
            onChange={e => setYear(Number(e.target.value))}
            className="rpg-input text-sm py-1.5 px-3 h-9"
          >
            {YEAR_OPTIONS.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          {/* Quarter buttons */}
          {([1, 2, 3, 4] as const).map(q => (
            <button
              key={q}
              onClick={() => setQuarter(q)}
              className={cn(
                "text-sm font-black px-4 py-1.5 rounded-xl border transition-all h-9",
                quarter === q
                  ? "text-white border-transparent"
                  : "text-muted-foreground border-border hover:border-primary/50 hover:text-foreground bg-transparent"
              )}
              style={quarter === q ? { background: HRBP_COLOR, borderColor: HRBP_COLOR } : {}}
            >
              Q{q}
            </button>
          ))}
          {canUpload && (
            <button
              onClick={() => setShowImport(true)}
              className="roblox-btn roblox-btn-blue text-sm py-1.5 px-4 flex items-center gap-2 h-9"
              style={{ background: HRBP_COLOR, borderColor: HRBP_COLOR }}>
              ✏️ Edit / Import
            </button>
          )}
          {canUpload && !confirmClear && (
            <button
              onClick={() => setConfirmClear(true)}
              title={`Clear Q${quarter} ${year} data`}
              className="h-9 px-3 rounded-xl border border-border text-muted-foreground hover:border-destructive/50 hover:text-destructive transition-all bg-transparent flex items-center gap-1.5 text-sm font-bold">
              🗑️ Clear Q{quarter}
            </button>
          )}
          {canUpload && confirmClear && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-destructive/40 bg-destructive/8 h-9">
              <span className="text-xs font-bold text-destructive">Delete all Q{quarter} {year} data?</span>
              <button onClick={doClearHrbp} disabled={clearBusy}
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
                Overall HRBP Score
              </div>
              <div className="flex items-baseline gap-3">
                <span className="text-5xl font-black" style={{ color: overallTier.color }}>
                  {totalScore !== null ? `${Math.round(totalScore)}%` : "—"}
                </span>
                <span className="text-lg font-black px-3 py-1 rounded-full"
                  style={{ color: overallTier.color, background: overallTier.bg }}>
                  {overallTier.label}
                </span>
              </div>
              <div className="mt-3 h-3 rounded-full bg-white/5 overflow-hidden border border-white/10 max-w-sm">
                <div className="h-full rounded-full transition-all duration-700"
                  style={{
                    width: `${totalScore !== null ? Math.min(totalScore, 150) / 1.5 : 0}%`,
                    background: `linear-gradient(90deg, ${overallTier.color}88, ${overallTier.color})`,
                    boxShadow: `0 0 10px ${overallTier.color}55`,
                  }} />
              </div>
            </div>
            <div className="flex gap-4 flex-wrap text-center">
              {[
                { label: "KPIs Scored",   val: `${kpisWithData}/${HRBP_KPIS.length}`, icon: <CheckCircle className="w-4 h-4" />, color: "#4ade80" },
                { label: "Active Jobs",   val: String(totalActiveJobs),                icon: <Briefcase className="w-4 h-4" />,   color: HRBP_COLOR },
                { label: "Total Hires",   val: kpis ? String(kpis.totalHires) : "—",  icon: <Users className="w-4 h-4" />,       color: "#60a5fa"  },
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

      {/* Summary badges */}
      {snapData && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryBadge label="Total Applicants" value={snapData.strategicKpis.totalApplicants.toLocaleString()} icon={<Users className="w-4 h-4" />} color="#6366f1" />
          <SummaryBadge label="Offer Acceptance" value={`${snapData.strategicKpis.offerAcceptanceRate}%`} icon={<Target className="w-4 h-4" />} color="#10b981" />
          <SummaryBadge label="Avg Time to Fill" value={`${snapData.strategicKpis.avgTimeToFill}d`} icon={<Clock className="w-4 h-4" />} color="#f59e0b" />
          <SummaryBadge label="SLA Breaches" value={String(snapData.activeSlaBreaches.length)} icon={<AlertTriangle className="w-4 h-4" />} color="#f87171" />
        </div>
      )}

      {/* No-data banner */}
      {!isLoading && !snapData && (
        <div className="roblox-card px-6 py-5 border-dashed" style={{ borderColor: `${HRBP_COLOR}55`, background: `${HRBP_COLOR}08` }}>
          <div className="flex items-start gap-4">
            <div className="text-2xl flex-shrink-0">📂</div>
            <div>
              <p className="font-black text-sm text-foreground">No HRBP data for {year} Q{quarter}</p>
              <p className="text-xs text-muted-foreground mt-1">
                {canUpload
                  ? "Import a recruitment snapshot for this quarter to see the full dashboard with KPI gauges."
                  : "No recruitment snapshot has been imported for this quarter yet."}
              </p>
              {canUpload && (
                <button onClick={() => setShowImport(true)} className="roblox-btn roblox-btn-blue text-xs py-1.5 px-3 mt-3"
                  style={{ background: HRBP_COLOR, border: `1px solid ${HRBP_COLOR}` }}>
                  Import Snapshot →
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* KPI gauge grid */}
      {!isLoading && kpis && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-black text-sm text-foreground">HRBP KPI Scorecard</h2>
            <button onClick={() => setShowImport(true)} className="text-xs font-bold hover:underline" style={{ color: HRBP_COLOR }}>
              Enter Data →
            </button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {HRBP_KPIS.map(kpiDef => <KpiCard key={kpiDef.id} kpiDef={kpiDef} kpis={kpis} />)}
          </div>
        </div>
      )}

      {/* KPI framework table */}
      {!isLoading && kpis && (
        <div className="roblox-card overflow-hidden">
          <div className="px-5 py-3 border-b border-border bg-white/[0.02] flex items-center justify-between">
            <span className="font-black text-sm text-foreground">HRBP KPI Framework — Weights & Targets</span>
            <button onClick={() => setShowImport(true)} className="text-xs font-bold hover:underline" style={{ color: HRBP_COLOR }}>
              Edit Data →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-border">
                <th className="text-left px-4 py-2.5 text-muted-foreground font-bold">Code</th>
                <th className="text-left px-3 py-2.5 text-muted-foreground font-bold">KPI Name</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Weight</th>
                <th className="text-left px-3 py-2.5 text-muted-foreground font-bold">Target</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Score</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Tier</th>
              </tr></thead>
              <tbody>
                {HRBP_KPIS.map((kpiDef, i) => {
                  const score = kpiDef.getScore(kpis);
                  const tier  = healthTier(score);
                  return (
                    <tr key={kpiDef.code} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                      <td className="px-4 py-2.5"><span className="font-black font-mono" style={{ color: kpiDef.color }}>{kpiDef.code}</span></td>
                      <td className="px-3 py-2.5 text-foreground font-medium">{kpiDef.desc}</td>
                      <td className="px-3 py-2.5 text-center font-black" style={{ color: kpiDef.color }}>{(kpiDef.weight * 100).toFixed(0)}%</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{kpiDef.target}</td>
                      <td className="px-3 py-2.5 text-center font-black" style={{ color: score !== null ? kpiDef.color : "#94a3b8" }}>
                        {score !== null ? `${score}%` : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded" style={{ color: tier.color, background: tier.bg }}>{tier.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab strip */}
      {snapData && (
        <div className="flex flex-wrap gap-1 p-1 bg-card border border-border rounded-2xl w-fit">
          {dashTabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)} className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all",
              tab === t.id
                ? "text-white border border-transparent"
                : "text-muted-foreground hover:text-foreground hover:bg-white/[0.04]"
            )} style={tab === t.id ? { background: HRBP_COLOR, borderColor: HRBP_COLOR } : {}}>
              <span>{t.emoji}</span>{t.label}
            </button>
          ))}
        </div>
      )}

      {/* Tab content */}
      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin w-8 h-8" style={{ color: HRBP_COLOR }} /></div>
      ) : snapData ? (
        <>
          {tab === "overview"  && <OverviewTab    data={snapData} />}
          {tab === "team"      && <TeamTab        data={snapData} />}
          {tab === "clients"   && <ClientHubTab   data={snapData} />}
          {tab === "sourcing"  && <SourcingRoiTab data={snapData} />}
          {tab === "watchlist" && <WatchlistTab   data={snapData} />}
        </>
      ) : null}

      {showImport && (
        <HRBPImportModal
          snapshot={snapData}
          reportDate={snap?.reportDate ?? null}
          year={year}
          quarter={quarter}
          onClose={() => setShowImport(false)}
          onSaved={() => {
            setShowImport(false);
            queryClient.invalidateQueries({ queryKey: ["hrbp-snapshot", year, quarter] });
          }}
        />
      )}
    </div>
  );
}
