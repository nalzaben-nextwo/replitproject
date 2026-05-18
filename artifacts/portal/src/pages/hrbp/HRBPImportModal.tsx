import React, { useCallback, useRef, useState } from "react";
import { Upload, X, CheckCircle, AlertCircle, FileSpreadsheet, Loader2, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import readXlsxFile, { readSheetNames } from "read-excel-file";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");
const HRBP_COLOR = "#6366f1";

function n(v: string): number | null {
  const x = parseFloat(v);
  return isNaN(x) ? null : x;
}
function s(v: number | null | undefined): string {
  return v != null ? String(v) : "";
}

interface StrategicKpis {
  avgTimeToSource: number; avgTimeToFill: number; avgTimeToHire: number;
  offerAcceptanceRate: number; avgCvAcceptance: number;
  totalHires: number; totalApplicants: number;
  aiCostPerHireJod: number; aiCostTotalJod: number;
  totalReachedClientReview: number; totalReachedInterview: number;
}
interface JobTypeSummaryItem { activeCount: number; targetDays: number; avgActualDays: number; }
interface JobTypeSla { jobId: number; title: string; type: string; daysOpen: number; sourcingAvg: number | null; sourcingSla: number; status: string; }
interface SlaBreachItem { jobId: number; title: string; company: string; daysOpen: number; avgSourcing: number; }
interface TeamMember { recruiter: string; slaHitPct: number; avgTts: number; execDelayJobs: number; daysBlocked: number; jobCount: number; }
interface ClientItem { client: string; avgReviewDays: number | null; stalledJobs: number; jobCount: number; }
interface SourcingItem { source: string; candidates: number; reachedInterview: number; hires: number; selectionPct: number; }
interface WatchlistItem { jobId: number; title: string; company: string; daysOpen: number; health: string; }
interface SnapshotData {
  reportDate: string; strategicKpis: StrategicKpis;
  jobTypeSummary: Record<string, JobTypeSummaryItem>;
  jobTypeSlas: JobTypeSla[]; activeSlaBreaches: SlaBreachItem[];
  teamPerformance: TeamMember[]; clientHub: ClientItem[];
  sourcingRoi: SourcingItem[]; criticalWatchlist: WatchlistItem[];
}

interface StrategicForm {
  avgTimeToSource: string; avgTimeToFill: string; avgTimeToHire: string;
  offerAcceptanceRate: string; avgCvAcceptance: string;
  totalHires: string; totalApplicants: string;
  aiCostPerHireJod: string; aiCostTotalJod: string;
  totalReachedClientReview: string; totalReachedInterview: string;
}
interface JobTypeForm { activeCount: string; targetDays: string; avgActualDays: string; }
interface TeamRow { _id: string; recruiter: string; slaHitPct: string; avgTts: string; execDelayJobs: string; daysBlocked: string; jobCount: string; }
interface ClientRow { _id: string; client: string; avgReviewDays: string; stalledJobs: string; jobCount: string; }
interface SourcingRow { _id: string; source: string; candidates: string; reachedInterview: string; hires: string; selectionPct: string; }
interface WatchlistRow { _id: string; jobId: string; title: string; company: string; daysOpen: string; health: string; }

function uid() { return Math.random().toString(36).slice(2); }

function initStrategic(k?: StrategicKpis): StrategicForm {
  return {
    avgTimeToSource: s(k?.avgTimeToSource), avgTimeToFill: s(k?.avgTimeToFill), avgTimeToHire: s(k?.avgTimeToHire),
    offerAcceptanceRate: s(k?.offerAcceptanceRate), avgCvAcceptance: s(k?.avgCvAcceptance),
    totalHires: s(k?.totalHires), totalApplicants: s(k?.totalApplicants),
    aiCostPerHireJod: s(k?.aiCostPerHireJod), aiCostTotalJod: s(k?.aiCostTotalJod),
    totalReachedClientReview: s(k?.totalReachedClientReview), totalReachedInterview: s(k?.totalReachedInterview),
  };
}
function initJobType(item?: JobTypeSummaryItem): JobTypeForm {
  return { activeCount: s(item?.activeCount), targetDays: s(item?.targetDays), avgActualDays: s(item?.avgActualDays) };
}
function initTeam(arr?: TeamMember[]): TeamRow[] {
  return (arr ?? []).map(m => ({ _id: uid(), recruiter: m.recruiter, slaHitPct: s(m.slaHitPct), avgTts: s(m.avgTts), execDelayJobs: s(m.execDelayJobs), daysBlocked: s(m.daysBlocked), jobCount: s(m.jobCount) }));
}
function initClients(arr?: ClientItem[]): ClientRow[] {
  return (arr ?? []).map(c => ({ _id: uid(), client: c.client, avgReviewDays: s(c.avgReviewDays), stalledJobs: s(c.stalledJobs), jobCount: s(c.jobCount) }));
}
function initSourcing(arr?: SourcingItem[]): SourcingRow[] {
  return (arr ?? []).map(r => ({ _id: uid(), source: r.source, candidates: s(r.candidates), reachedInterview: s(r.reachedInterview), hires: s(r.hires), selectionPct: s(r.selectionPct) }));
}
function initWatchlist(arr?: WatchlistItem[]): WatchlistRow[] {
  return (arr ?? []).map(w => ({ _id: uid(), jobId: s(w.jobId), title: w.title, company: w.company, daysOpen: s(w.daysOpen), health: w.health }));
}

function NInput({ label, value, onChange, hint, pct }: { label: string; value: string; onChange: (v: string) => void; hint?: string; pct?: boolean }) {
  return (
    <div>
      <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">{label}</label>
      <input type="number" min={0} step="any" className="rpg-input text-sm w-full"
        value={value} placeholder={hint ?? (pct ? "0–100" : "0")}
        onChange={e => onChange(e.target.value)} />
    </div>
  );
}

function SInput({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div>
      <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">{label}</label>
      <input type="text" className="rpg-input text-sm w-full" value={value} placeholder={placeholder ?? ""} onChange={e => onChange(e.target.value)} />
    </div>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-3 pt-1">
      <div className="h-px flex-1 bg-border" />
      <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground px-1">{title}</span>
      <div className="h-px flex-1 bg-border" />
    </div>
  );
}

interface Props {
  snapshot: SnapshotData | null;
  reportDate: string | null;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  onClose: () => void;
  onSaved: () => void;
}

export function HRBPImportModal({ snapshot, reportDate: initialDate, year, quarter, onClose, onSaved }: Props) {
  const [dragging, setDragging] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [fileName, setFileName] = useState("");
  const [parseOk, setParseOk] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [reportDate, setReportDate] = useState(initialDate ?? new Date().toISOString().slice(0, 10));
  const [strategic, setStrategic] = useState<StrategicForm>(() => initStrategic(snapshot?.strategicKpis));
  const [jobTypeForm, setJobTypeForm] = useState({
    pilot_client: initJobType(snapshot?.jobTypeSummary?.pilot_client),
    new: initJobType(snapshot?.jobTypeSummary?.new),
    replacement: initJobType(snapshot?.jobTypeSummary?.replacement),
  });
  const [team, setTeam] = useState<TeamRow[]>(() => initTeam(snapshot?.teamPerformance));
  const [clients, setClients] = useState<ClientRow[]>(() => initClients(snapshot?.clientHub));
  const [sourcing, setSourcing] = useState<SourcingRow[]>(() => initSourcing(snapshot?.sourcingRoi));
  const [watchlist, setWatchlist] = useState<WatchlistRow[]>(() => initWatchlist(snapshot?.criticalWatchlist));

  const [jobTypeSlas] = useState<JobTypeSla[]>(snapshot?.jobTypeSlas ?? []);

  function applySnapshot(data: SnapshotData) {
    setStrategic(initStrategic(data.strategicKpis));
    setJobTypeForm({
      pilot_client: initJobType(data.jobTypeSummary?.pilot_client),
      new: initJobType(data.jobTypeSummary?.new),
      replacement: initJobType(data.jobTypeSummary?.replacement),
    });
    setTeam(initTeam(data.teamPerformance));
    setClients(initClients(data.clientHub));
    setSourcing(initSourcing(data.sourcingRoi));
    setWatchlist(initWatchlist(data.criticalWatchlist));
  }

  const handleFile = useCallback(async (file: File) => {
    setParseError(null); setParseOk(null); setSaveError(null); setSaved(false);
    setFileName(file.name); setAnalysing(true);
    try {
      if (file.name.endsWith(".json")) {
        const text = await file.text();
        const parsed = JSON.parse(text) as SnapshotData;
        applySnapshot(parsed);
        if (parsed.reportDate) setReportDate(parsed.reportDate);
        setParseOk("JSON snapshot loaded — review and adjust below");
        return;
      }
      const sheetNames = await readSheetNames(file);
      interface SheetData { [key: string]: unknown[][] }
      const sheetData: SheetData = {};
      for (const name of sheetNames) {
        const rows = await readXlsxFile(file, { sheet: name });
        sheetData[name] = rows.map(row => row.map(cell => (cell === null ? "" : cell)));
      }
      const found = sheetNames.join(", ");
      setParseOk(`Found sheets: ${found} — use JSON export for full snapshot import`);
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : "Failed to read file");
    } finally {
      setAnalysing(false);
    }
  }, []);

  function onDrop(e: React.DragEvent) {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  function buildSnapshot(): SnapshotData {
    const k = strategic;
    const strategicKpis: StrategicKpis = {
      avgTimeToSource:        n(k.avgTimeToSource) ?? 0,
      avgTimeToFill:          n(k.avgTimeToFill) ?? 0,
      avgTimeToHire:          n(k.avgTimeToHire) ?? 0,
      offerAcceptanceRate:    n(k.offerAcceptanceRate) ?? 0,
      avgCvAcceptance:        n(k.avgCvAcceptance) ?? 0,
      totalHires:             n(k.totalHires) ?? 0,
      totalApplicants:        n(k.totalApplicants) ?? 0,
      aiCostPerHireJod:       n(k.aiCostPerHireJod) ?? 0,
      aiCostTotalJod:         n(k.aiCostTotalJod) ?? 0,
      totalReachedClientReview: n(k.totalReachedClientReview) ?? 0,
      totalReachedInterview:  n(k.totalReachedInterview) ?? 0,
    };
    const makeJT = (f: JobTypeForm): JobTypeSummaryItem => ({
      activeCount: n(f.activeCount) ?? 0,
      targetDays: n(f.targetDays) ?? 0,
      avgActualDays: n(f.avgActualDays) ?? 0,
    });
    const teamPerformance: TeamMember[] = team
      .filter(r => r.recruiter.trim())
      .map(r => ({
        recruiter: r.recruiter.trim(),
        slaHitPct: n(r.slaHitPct) ?? 0,
        avgTts: n(r.avgTts) ?? 0,
        execDelayJobs: n(r.execDelayJobs) ?? 0,
        daysBlocked: n(r.daysBlocked) ?? 0,
        jobCount: n(r.jobCount) ?? 0,
      }));
    const clientHub: ClientItem[] = clients
      .filter(c => c.client.trim())
      .map(c => ({
        client: c.client.trim(),
        avgReviewDays: c.avgReviewDays === "" ? null : (n(c.avgReviewDays)),
        stalledJobs: n(c.stalledJobs) ?? 0,
        jobCount: n(c.jobCount) ?? 0,
      }));
    const sourcingRoi: SourcingItem[] = sourcing
      .filter(r => r.source.trim())
      .map(r => ({
        source: r.source.trim(),
        candidates: n(r.candidates) ?? 0,
        reachedInterview: n(r.reachedInterview) ?? 0,
        hires: n(r.hires) ?? 0,
        selectionPct: n(r.selectionPct) ?? 0,
      }));
    const criticalWatchlist: WatchlistItem[] = watchlist
      .filter(w => w.title.trim())
      .map(w => ({
        jobId: n(w.jobId) ?? 0,
        title: w.title.trim(),
        company: w.company.trim(),
        daysOpen: n(w.daysOpen) ?? 0,
        health: w.health || "red",
      }));

    const activeSlaBreaches: SlaBreachItem[] = snapshot?.activeSlaBreaches ?? [];

    return {
      reportDate,
      strategicKpis,
      jobTypeSummary: {
        pilot_client: makeJT(jobTypeForm.pilot_client),
        new: makeJT(jobTypeForm.new),
        replacement: makeJT(jobTypeForm.replacement),
      },
      jobTypeSlas,
      activeSlaBreaches,
      teamPerformance,
      clientHub,
      sourcingRoi,
      criticalWatchlist,
    };
  }

  async function save() {
    setSaving(true); setSaveError(null);
    try {
      const data = buildSnapshot();
      const res = await fetch(`${API}/api/hrbp-ops/snapshot`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data, reportDate, year, quarter }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setSaveError((d as { message?: string }).message ?? "Failed to save");
        return;
      }
      setSaved(true);
      setTimeout(() => onSaved(), 1200);
    } finally {
      setSaving(false);
    }
  }

  const JT_LABELS: Record<string, string> = { pilot_client: "Pilot Client", new: "New Role", replacement: "Replacement Role" };
  const JT_COLORS: Record<string, string> = { pilot_client: "#6366f1", new: "#10b981", replacement: "#f59e0b" };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">

        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-lg text-foreground">Edit HRBP Data</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Update snapshot, import file, or add/edit records</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-white/[0.06]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">Report Date</label>
            <input type="date" className="rpg-input text-sm w-full sm:w-52" value={reportDate}
              onChange={e => setReportDate(e.target.value)} />
          </div>

          <SectionHeader title="Import from File" />
          <div
            className={cn(
              "border-2 border-dashed rounded-xl px-6 py-5 text-center cursor-pointer transition-all",
              dragging ? "border-primary bg-primary/10" : "border-border hover:border-primary/50 hover:bg-white/[0.03]"
            )}
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onClick={() => fileRef.current?.click()}
          >
            {analysing ? (
              <div className="flex flex-col items-center gap-2"><Loader2 className="w-7 h-7 text-primary animate-spin" /><p className="text-sm font-bold">Reading {fileName}…</p></div>
            ) : fileName && !parseError ? (
              <div className="flex flex-col items-center gap-1"><FileSpreadsheet className="w-6 h-6 text-emerald-400" /><p className="text-sm font-bold">{fileName}</p><p className="text-xs text-muted-foreground">Click to replace</p></div>
            ) : (
              <div className="flex flex-col items-center gap-1.5">
                <FileSpreadsheet className="w-7 h-7 text-muted-foreground/40" />
                <p className="text-sm font-bold text-foreground">Drop a .json snapshot or .xlsx file here</p>
                <p className="text-xs text-muted-foreground">JSON snapshot auto-fills all fields below · XLSX shows sheet names</p>
              </div>
            )}
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.json" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }} />
          </div>
          {parseError && (
            <div className="flex items-start gap-2 text-destructive bg-destructive/10 border border-destructive/30 rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" /><p className="text-sm">{parseError}</p>
            </div>
          )}
          {parseOk && !parseError && (
            <div className="flex items-center gap-2 text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3">
              <CheckCircle className="w-4 h-4 flex-shrink-0" /><p className="text-sm font-black">{parseOk}</p>
            </div>
          )}

          <SectionHeader title="Strategic KPIs" />
          <div className="roblox-card p-4 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <NInput label="Avg Time to Source (days)" value={strategic.avgTimeToSource} onChange={v => setStrategic(f => ({ ...f, avgTimeToSource: v }))} hint="e.g. 17" />
              <NInput label="Avg Time to Fill (days)"   value={strategic.avgTimeToFill}   onChange={v => setStrategic(f => ({ ...f, avgTimeToFill: v }))} hint="e.g. 27" />
              <NInput label="Avg Time to Hire (days)"   value={strategic.avgTimeToHire}   onChange={v => setStrategic(f => ({ ...f, avgTimeToHire: v }))} hint="e.g. 30" />
              <NInput label="Offer Acceptance Rate (%)" value={strategic.offerAcceptanceRate} onChange={v => setStrategic(f => ({ ...f, offerAcceptanceRate: v }))} pct />
              <NInput label="Avg CV Acceptance Rate (%" value={strategic.avgCvAcceptance} onChange={v => setStrategic(f => ({ ...f, avgCvAcceptance: v }))} pct />
              <NInput label="Total Hires"               value={strategic.totalHires}       onChange={v => setStrategic(f => ({ ...f, totalHires: v }))} hint="e.g. 42" />
              <NInput label="Total Applicants"          value={strategic.totalApplicants}   onChange={v => setStrategic(f => ({ ...f, totalApplicants: v }))} hint="e.g. 820" />
              <NInput label="AI Cost per Hire (JOD)"    value={strategic.aiCostPerHireJod} onChange={v => setStrategic(f => ({ ...f, aiCostPerHireJod: v }))} hint="e.g. 120" />
              <NInput label="AI Total Cost (JOD)"       value={strategic.aiCostTotalJod}   onChange={v => setStrategic(f => ({ ...f, aiCostTotalJod: v }))} hint="e.g. 5040" />
              <NInput label="Reached Client Review"     value={strategic.totalReachedClientReview} onChange={v => setStrategic(f => ({ ...f, totalReachedClientReview: v }))} />
              <NInput label="Reached Interview"         value={strategic.totalReachedInterview}     onChange={v => setStrategic(f => ({ ...f, totalReachedInterview: v }))} />
            </div>
          </div>

          <SectionHeader title="Job Type Summary" />
          <div className="space-y-3">
            {(["pilot_client", "new", "replacement"] as const).map(type => (
              <div key={type} className="roblox-card p-4 space-y-3" style={{ borderColor: `${JT_COLORS[type]}33` }}>
                <p className="text-[10px] font-black uppercase tracking-wider" style={{ color: JT_COLORS[type] }}>{JT_LABELS[type]}</p>
                <div className="grid grid-cols-3 gap-3">
                  <NInput label="Active Jobs"       value={jobTypeForm[type].activeCount}   onChange={v => setJobTypeForm(f => ({ ...f, [type]: { ...f[type], activeCount: v } }))} />
                  <NInput label="Target Days (SLA)" value={jobTypeForm[type].targetDays}    onChange={v => setJobTypeForm(f => ({ ...f, [type]: { ...f[type], targetDays: v } }))} />
                  <NInput label="Actual Avg Days"   value={jobTypeForm[type].avgActualDays} onChange={v => setJobTypeForm(f => ({ ...f, [type]: { ...f[type], avgActualDays: v } }))} />
                </div>
              </div>
            ))}
          </div>

          <SectionHeader title="Team Performance" />
          <div className="space-y-2">
            {team.map((row, i) => (
              <div key={row._id} className="roblox-card p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider" style={{ color: HRBP_COLOR }}>Recruiter {i + 1}</span>
                  <button onClick={() => setTeam(t => t.filter(r => r._id !== row._id))} className="text-muted-foreground/40 hover:text-destructive transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <SInput label="Name"   value={row.recruiter}    onChange={v => setTeam(t => t.map(r => r._id === row._id ? { ...r, recruiter: v } : r))} placeholder="e.g. Ahmad S." />
                  <NInput label="SLA Hit %" value={row.slaHitPct}  onChange={v => setTeam(t => t.map(r => r._id === row._id ? { ...r, slaHitPct: v } : r))} pct />
                  <NInput label="Avg TTS (d)" value={row.avgTts}   onChange={v => setTeam(t => t.map(r => r._id === row._id ? { ...r, avgTts: v } : r))} />
                  <NInput label="Exec Delays" value={row.execDelayJobs} onChange={v => setTeam(t => t.map(r => r._id === row._id ? { ...r, execDelayJobs: v } : r))} />
                  <NInput label="Days Blocked" value={row.daysBlocked} onChange={v => setTeam(t => t.map(r => r._id === row._id ? { ...r, daysBlocked: v } : r))} />
                  <NInput label="Active Jobs"  value={row.jobCount}    onChange={v => setTeam(t => t.map(r => r._id === row._id ? { ...r, jobCount: v } : r))} />
                </div>
              </div>
            ))}
            <button onClick={() => setTeam(t => [...t, { _id: uid(), recruiter: "", slaHitPct: "", avgTts: "", execDelayJobs: "", daysBlocked: "", jobCount: "" }])}
              className="w-full py-2.5 rounded-xl border-2 border-dashed border-border text-xs font-black text-muted-foreground hover:border-primary/40 hover:text-foreground transition-all flex items-center justify-center gap-2">
              <Plus className="w-3.5 h-3.5" /> Add Recruiter
            </button>
          </div>

          <SectionHeader title="Client Hub" />
          <div className="space-y-2">
            {clients.map((row, i) => (
              <div key={row._id} className="roblox-card p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-sky-400">Client {i + 1}</span>
                  <button onClick={() => setClients(c => c.filter(r => r._id !== row._id))} className="text-muted-foreground/40 hover:text-destructive transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <SInput label="Company Name" value={row.client}     onChange={v => setClients(c => c.map(r => r._id === row._id ? { ...r, client: v } : r))} />
                  <NInput label="Avg Review (d)" value={row.avgReviewDays} onChange={v => setClients(c => c.map(r => r._id === row._id ? { ...r, avgReviewDays: v } : r))} />
                  <NInput label="Stalled Jobs"   value={row.stalledJobs}   onChange={v => setClients(c => c.map(r => r._id === row._id ? { ...r, stalledJobs: v } : r))} />
                  <NInput label="Total Jobs"     value={row.jobCount}      onChange={v => setClients(c => c.map(r => r._id === row._id ? { ...r, jobCount: v } : r))} />
                </div>
              </div>
            ))}
            <button onClick={() => setClients(c => [...c, { _id: uid(), client: "", avgReviewDays: "", stalledJobs: "", jobCount: "" }])}
              className="w-full py-2.5 rounded-xl border-2 border-dashed border-border text-xs font-black text-muted-foreground hover:border-sky-400/40 hover:text-foreground transition-all flex items-center justify-center gap-2">
              <Plus className="w-3.5 h-3.5" /> Add Client
            </button>
          </div>

          <SectionHeader title="Sourcing ROI Channels" />
          <div className="space-y-2">
            {sourcing.map((row, i) => (
              <div key={row._id} className="roblox-card p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-pink-400">Channel {i + 1}</span>
                  <button onClick={() => setSourcing(c => c.filter(r => r._id !== row._id))} className="text-muted-foreground/40 hover:text-destructive transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <SInput label="Source Name"      value={row.source}           onChange={v => setSourcing(c => c.map(r => r._id === row._id ? { ...r, source: v } : r))} />
                  <NInput label="Candidates"       value={row.candidates}       onChange={v => setSourcing(c => c.map(r => r._id === row._id ? { ...r, candidates: v } : r))} />
                  <NInput label="Reached Interview" value={row.reachedInterview} onChange={v => setSourcing(c => c.map(r => r._id === row._id ? { ...r, reachedInterview: v } : r))} />
                  <NInput label="Hires"            value={row.hires}            onChange={v => setSourcing(c => c.map(r => r._id === row._id ? { ...r, hires: v } : r))} />
                  <NInput label="Selection % (0–1)" value={row.selectionPct}    onChange={v => setSourcing(c => c.map(r => r._id === row._id ? { ...r, selectionPct: v } : r))} hint="e.g. 0.05" />
                </div>
              </div>
            ))}
            <button onClick={() => setSourcing(c => [...c, { _id: uid(), source: "", candidates: "", reachedInterview: "", hires: "", selectionPct: "" }])}
              className="w-full py-2.5 rounded-xl border-2 border-dashed border-border text-xs font-black text-muted-foreground hover:border-pink-400/40 hover:text-foreground transition-all flex items-center justify-center gap-2">
              <Plus className="w-3.5 h-3.5" /> Add Sourcing Channel
            </button>
          </div>

          <SectionHeader title="Critical Jobs Watchlist" />
          <div className="space-y-2">
            {watchlist.map((row, i) => (
              <div key={row._id} className="roblox-card p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-red-400">Job {i + 1}</span>
                  <button onClick={() => setWatchlist(w => w.filter(r => r._id !== row._id))} className="text-muted-foreground/40 hover:text-destructive transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <SInput label="Job Title"   value={row.title}   onChange={v => setWatchlist(w => w.map(r => r._id === row._id ? { ...r, title: v } : r))} />
                  <SInput label="Company"     value={row.company} onChange={v => setWatchlist(w => w.map(r => r._id === row._id ? { ...r, company: v } : r))} />
                  <NInput label="Days Open"   value={row.daysOpen} onChange={v => setWatchlist(w => w.map(r => r._id === row._id ? { ...r, daysOpen: v } : r))} />
                  <NInput label="Job ID"      value={row.jobId}   onChange={v => setWatchlist(w => w.map(r => r._id === row._id ? { ...r, jobId: v } : r))} />
                  <div>
                    <label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">Health Status</label>
                    <select className="rpg-input text-sm w-full" value={row.health} onChange={e => setWatchlist(w => w.map(r => r._id === row._id ? { ...r, health: e.target.value } : r))}>
                      <option value="red">Breaching</option>
                      <option value="orange">At Risk</option>
                      <option value="green">On Target</option>
                    </select>
                  </div>
                </div>
              </div>
            ))}
            <button onClick={() => setWatchlist(w => [...w, { _id: uid(), jobId: "", title: "", company: "", daysOpen: "", health: "red" }])}
              className="w-full py-2.5 rounded-xl border-2 border-dashed border-border text-xs font-black text-muted-foreground hover:border-red-400/40 hover:text-foreground transition-all flex items-center justify-center gap-2">
              <Plus className="w-3.5 h-3.5" /> Add Job to Watchlist
            </button>
          </div>

          {saveError && (
            <div className="flex items-start gap-2 text-destructive bg-destructive/10 border border-destructive/30 rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" /><p className="text-sm">{saveError}</p>
            </div>
          )}
          {saved && (
            <div className="flex items-center gap-2 text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3">
              <CheckCircle className="w-4 h-4" /><p className="text-sm font-black">Snapshot saved — dashboard will refresh.</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border flex-shrink-0">
          <button onClick={onClose} className="roblox-btn text-sm">{saved ? "Close" : "Cancel"}</button>
          {!saved && (
            <button onClick={save} disabled={saving || analysing}
              className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: HRBP_COLOR, borderColor: HRBP_COLOR }}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {saving ? "Saving…" : "Save Snapshot"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
