import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth-context";
import {
  Loader2, Clock, Users, TrendingUp, AlertTriangle, CheckCircle,
  Target, Building2, BarChart3, Eye, Briefcase,
} from "lucide-react";
import { cn } from "@/lib/utils";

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
  jobTypeSlas: JobTypeSla[];
  activeSlaBreaches: SlaBreachItem[];
  teamPerformance: TeamMember[];
  clientHub: ClientItem[];
  sourcingRoi: SourcingItem[];
  criticalWatchlist: WatchlistItem[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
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

// ─── Sub-components ───────────────────────────────────────────────────────────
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

// ─── Tab: Master Page Overview ────────────────────────────────────────────────
function OverviewTab({ data }: { data: SnapshotData }) {
  const k = data.strategicKpis;
  return (
    <div className="space-y-6">
      {/* Top KPI metrics */}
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

      {/* SLA by Job Type */}
      <div>
        <h2 className="font-black text-sm text-foreground mb-3">Performance & SLAs by Job Type</h2>
        <div className="grid sm:grid-cols-3 gap-4">
          {Object.entries(data.jobTypeSummary).map(([key, summary]) => (
            <JobTypeCard key={key} typeKey={key} summary={summary} />
          ))}
        </div>
      </div>

      {/* Active SLA Breaches */}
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
                <th className="text-left px-4 py-2.5 text-muted-foreground font-bold">Job Title</th>
                <th className="text-left px-3 py-2.5 text-muted-foreground font-bold">Company</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Days Open</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Avg Sourcing (d)</th>
              </tr></thead>
              <tbody>
                {data.activeSlaBreaches.map((b, i) => (
                  <tr key={b.jobId} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                    <td className="px-4 py-3 font-bold text-foreground">{b.title}</td>
                    <td className="px-3 py-3 text-muted-foreground">{b.company}</td>
                    <td className="px-3 py-3 text-center">
                      <span className="font-black text-red-400">{b.daysOpen}d</span>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <span className="font-black text-orange-400">{b.avgSourcing}d</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* All Jobs SLA summary */}
      <div>
        <h2 className="font-black text-sm text-foreground mb-3">All Active Jobs — SLA Status</h2>
        <div className="roblox-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-border bg-white/[0.02]">
                <th className="text-left px-4 py-2.5 text-muted-foreground font-bold">Job Title</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Type</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Days Open</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Avg / SLA</th>
                <th className="text-center px-3 py-2.5 text-muted-foreground font-bold">Status</th>
              </tr></thead>
              <tbody>
                {data.jobTypeSlas.map((job, i) => {
                  const s = statusColor(job.status);
                  const typeLabel = job.type === "pilot_client" ? "Pilot" : job.type === "new" ? "New" : "Replace";
                  const typeColor = job.type === "pilot_client" ? "#6366f1" : job.type === "new" ? "#10b981" : "#f59e0b";
                  return (
                    <tr key={job.jobId} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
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
                          style={{ color: s.color, background: s.bg }}>{s.label}</span>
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
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-black text-sm text-foreground">Team Performance Leaderboard</h2>
          <p className="text-[10px] text-muted-foreground mt-0.5">Evaluated on Speed, Execution, and SLA Compliance</p>
        </div>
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
                        ? <span className="font-black px-2 py-1 rounded-lg"
                            style={{ background: "#f59e0b20", color: "#f59e0b" }}>
                            {m.daysBlocked} Days
                          </span>
                        : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-3 text-center">
                      <span className="font-black text-foreground">{m.jobCount} →</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Team summary cards */}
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
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-black text-sm text-foreground">Client-Specific Health & Alignment</h2>
          <p className="text-[10px] text-muted-foreground mt-0.5">Grouped by Company</p>
        </div>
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
                        ? <span className="font-black" style={{ color: c.avgReviewDays >= 10 ? "#fb923c" : "#4ade80" }}>
                            {c.avgReviewDays} Days
                          </span>
                        : <span className="text-muted-foreground/40">—</span>}
                    </td>
                    <td className="px-3 py-3 text-center">
                      <span className="font-black" style={{ color: c.stalledJobs > 0 ? "#fb923c" : "#4ade80" }}>
                        {c.stalledJobs}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center font-black" style={{ color: HRBP_COLOR }}>{c.jobCount}</td>
                    <td className="px-3 py-3 text-center">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded"
                        style={{ color: st.color, background: st.bg }}>{st.label}</span>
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

      {/* Channel cards */}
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
                <div className="roblox-card px-2 py-1.5">
                  <div className="text-muted-foreground">Interviewed</div>
                  <div className="font-black text-foreground">{s.reachedInterview}</div>
                </div>
                <div className="roblox-card px-2 py-1.5">
                  <div className="text-muted-foreground">Hired</div>
                  <div className="font-black" style={{ color }}>{s.hires}</div>
                </div>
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

      {/* Table */}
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
                      {(s.selectionPct * 100).toFixed(2)}%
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
                const s = statusColor(job.health);
                return (
                  <tr key={job.jobId} className={cn("border-b border-border/50", i % 2 === 0 ? "" : "bg-white/[0.015]")}>
                    <td className="px-4 py-3">
                      <div className="font-bold text-foreground">{job.title}</div>
                      <div className="text-muted-foreground mt-0.5">{job.company}</div>
                    </td>
                    <td className="px-3 py-3 text-center font-black text-red-400">{job.daysOpen}d</td>
                    <td className="px-3 py-3 text-center">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded"
                        style={{ color: s.color, background: s.bg }}>{s.label}</span>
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

export function HRBPDashboardPage() {
  const { user } = useAuth();
  const canView = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";
  const [tab, setTab] = useState<DashTab>("overview");

  const { data: snap, isLoading } = useQuery<{ data: SnapshotData | null; reportDate: string | null }>({
    queryKey: ["hrbp-snapshot"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/hrbp-ops/snapshot`, { credentials: "include" });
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
    { id: "overview",  label: "Master Overview",    emoji: "📊" },
    { id: "team",      label: "Team Scorecards",    emoji: "👥" },
    { id: "clients",   label: "Client Hub",         emoji: "🏢" },
    { id: "sourcing",  label: "Sourcing ROI",        emoji: "🎯" },
    { id: "watchlist", label: "Critical Watchlist", emoji: "🚨" },
  ];

  const snapData = snap?.data ?? null;

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            <span style={{ color: HRBP_COLOR }}>HRBP</span> Dashboard
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Strategic portfolio overview, sourcing performance & team health
            {snap?.reportDate && <span className="ml-2 text-muted-foreground/50">· as of {snap.reportDate}</span>}
          </p>
        </div>
        {snapData && (
          <div className="flex items-center gap-3 flex-wrap">
            <div className="roblox-card px-3 py-2 flex items-center gap-2 text-xs">
              <Briefcase className="w-3.5 h-3.5" style={{ color: HRBP_COLOR }} />
              <span className="font-bold text-muted-foreground">Active Jobs</span>
              <span className="font-black text-foreground">
                {(snapData.jobTypeSummary.pilot_client?.activeCount ?? 0) +
                 (snapData.jobTypeSummary.new?.activeCount ?? 0) +
                 (snapData.jobTypeSummary.replacement?.activeCount ?? 0)}
              </span>
            </div>
            <div className="roblox-card px-3 py-2 flex items-center gap-2 text-xs">
              <Users className="w-3.5 h-3.5" style={{ color: HRBP_COLOR }} />
              <span className="font-bold text-muted-foreground">Total Hires</span>
              <span className="font-black text-foreground">{snapData.strategicKpis.totalHires}</span>
            </div>
            <div className="roblox-card px-3 py-2 flex items-center gap-2 text-xs">
              <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
              <span className="font-bold text-muted-foreground">SLA Breaches</span>
              <span className="font-black text-red-400">{snapData.activeSlaBreaches.length}</span>
            </div>
          </div>
        )}
      </div>

      {/* Overall stats banner */}
      {snapData && (
        <div className="roblox-card px-6 py-4"
          style={{ borderColor: `${HRBP_COLOR}44`, background: `linear-gradient(135deg, ${HRBP_COLOR}08, transparent)` }}>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
            {[
              { label: "Total Applicants", val: snapData.strategicKpis.totalApplicants.toLocaleString(), icon: <Users className="w-4 h-4" />, color: HRBP_COLOR },
              { label: "Total Hires",      val: String(snapData.strategicKpis.totalHires),               icon: <CheckCircle className="w-4 h-4" />, color: "#4ade80" },
              { label: "Offer Acceptance", val: `${snapData.strategicKpis.offerAcceptanceRate}%`,        icon: <Target className="w-4 h-4" />,      color: "#10b981" },
              { label: "Avg Time to Fill", val: `${snapData.strategicKpis.avgTimeToFill}d`,              icon: <Clock className="w-4 h-4" />,       color: "#f59e0b" },
              { label: "Active Clients",   val: String(snapData.clientHub.length),                       icon: <Building2 className="w-4 h-4" />,   color: "#60a5fa" },
              { label: "SLA Breaches",     val: String(snapData.activeSlaBreaches.length),               icon: <AlertTriangle className="w-4 h-4" />, color: "#f87171" },
            ].map(({ label, val, icon, color }) => (
              <div key={label} className="flex flex-col items-center gap-1 text-center">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center border"
                  style={{ background: `${color}18`, borderColor: `${color}33`, color }}>{icon}</div>
                <div className="text-lg font-black text-foreground">{val}</div>
                <div className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider leading-tight">{label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab strip */}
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

      {/* Tab content */}
      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin w-8 h-8" style={{ color: HRBP_COLOR }} /></div>
      ) : !snapData ? (
        <div className="roblox-card px-6 py-12 text-center border-dashed" style={{ borderColor: `${HRBP_COLOR}44` }}>
          <BarChart3 className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
          <p className="font-black text-muted-foreground">No HRBP data available yet.</p>
          <p className="text-xs text-muted-foreground/60 mt-1">Import a snapshot to see the dashboard.</p>
        </div>
      ) : (
        <>
          {tab === "overview"  && <OverviewTab  data={snapData} />}
          {tab === "team"      && <TeamTab      data={snapData} />}
          {tab === "clients"   && <ClientHubTab data={snapData} />}
          {tab === "sourcing"  && <SourcingRoiTab data={snapData} />}
          {tab === "watchlist" && <WatchlistTab data={snapData} />}
        </>
      )}
    </div>
  );
}
