import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Pencil, Trash2, ChevronDown, ChevronRight, X, CheckCircle2, Circle, ThumbsUp, ThumbsDown, MessageSquare, Clock, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface KpiTask {
  id: number;
  title: string;
  kpiId: number;
  assignedUserId: number;
  assignedUserName: string | null;
  progressPercentage: number;
  status: "pending" | "submitted" | "approved" | "rejected";
  managerComment: string | null;
  resolution: string | null;
  createdAt: string;
}

interface Kpi {
  id: number;
  title: string;
  departmentId: number;
  targetValue: number;
  currentValue: number;
  tasks: KpiTask[];
  avgProgress: number;
}

interface DeptUser {
  id: number;
  username: string;
  role: string;
}

function ProgressBar({ pct, color = "blue" }: { pct: number; color?: "blue" | "green" | "amber" }) {
  const colors = { blue: "bg-primary", green: "bg-emerald-500", amber: "bg-amber-500" };
  return (
    <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
      <div className={cn("h-full rounded-full transition-all duration-700", colors[color])} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

function StatusBadge({ status }: { status: KpiTask["status"] }) {
  const map = {
    pending:   { label: "In Progress",    className: "bg-blue-500/15 text-blue-400 border-blue-500/25",    icon: <Circle size={11} /> },
    submitted: { label: "Awaiting Review",className: "bg-amber-500/15 text-amber-400 border-amber-500/25", icon: <Clock size={11} /> },
    approved:  { label: "Approved",        className: "bg-emerald-500/15 text-emerald-400 border-emerald-500/25", icon: <CheckCircle2 size={11} /> },
    rejected:  { label: "Needs Revision", className: "bg-red-500/15 text-red-400 border-red-500/25",       icon: <AlertCircle size={11} /> },
  };
  const s = map[status] ?? map.pending;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full border", s.className)}>
      {s.icon} {s.label}
    </span>
  );
}

function EmployeeTaskCard({
  task, onUpdateProgress,
}: {
  task: KpiTask;
  onUpdateProgress: (id: number, pct: number, resolution?: string) => Promise<void>;
}) {
  const [localPct, setLocalPct] = useState(task.progressPercentage);
  const [resolution, setResolution] = useState(task.resolution ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => { setLocalPct(task.progressPercentage); }, [task.progressPercentage]);
  useEffect(() => { setResolution(task.resolution ?? ""); }, [task.resolution]);

  async function save() {
    setSaving(true);
    await onUpdateProgress(task.id, localPct, resolution);
    setSaving(false);
  }

  const isLocked = task.status === "approved" || task.status === "submitted";
  const pctColor = localPct >= 100 ? "green" : localPct >= 50 ? "blue" : "amber";

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "roblox-card p-4 flex flex-col gap-3",
        task.status === "approved" && "border-emerald-500/30",
        task.status === "rejected" && "border-red-500/30",
        task.status === "submitted" && "border-amber-500/30",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-bold text-sm text-foreground leading-tight">{task.title}</span>
        <StatusBadge status={task.status} />
      </div>

      {/* Manager comment (for rejected tasks) */}
      {task.status === "rejected" && task.managerComment && (
        <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">
          <MessageSquare size={13} className="text-red-400 mt-0.5 shrink-0" />
          <div>
            <p className="text-[10px] font-black text-red-400 uppercase tracking-wider mb-0.5">Manager's Feedback</p>
            <p className="text-xs text-red-300">{task.managerComment}</p>
          </div>
        </div>
      )}
      {task.status === "approved" && task.managerComment && (
        <div className="flex items-start gap-2 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
          <MessageSquare size={13} className="text-emerald-400 mt-0.5 shrink-0" />
          <div>
            <p className="text-[10px] font-black text-emerald-400 uppercase tracking-wider mb-0.5">Manager's Note</p>
            <p className="text-xs text-emerald-300">{task.managerComment}</p>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex justify-between">
          <span className="text-xs font-bold text-muted-foreground">Progress</span>
          <span className={cn("text-xs font-black tabular-nums",
            localPct >= 100 ? "text-emerald-400" : localPct >= 50 ? "text-primary" : "text-amber-400"
          )}>{localPct}%</span>
        </div>
        <ProgressBar pct={localPct} color={pctColor} />

        {!isLocked && (
          <>
            <input
              type="range" min={0} max={100} step={5}
              value={localPct}
              onChange={e => setLocalPct(Number(e.target.value))}
              className="w-full accent-primary h-1.5 cursor-pointer"
            />
            {/* Resolution — shown when task reaches 100% */}
            {localPct >= 100 && (
              <div className="space-y-1.5 pt-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground block">
                  📝 Resolution — what did you do to complete this?
                </label>
                <textarea
                  rows={3}
                  className="rpg-input w-full text-xs resize-none"
                  placeholder="Describe what you did, what you achieved, and any notes…"
                  value={resolution}
                  onChange={e => setResolution(e.target.value)}
                />
              </div>
            )}
            {(localPct !== task.progressPercentage || (localPct >= 100 && resolution !== (task.resolution ?? ""))) && (
              <button
                onClick={save}
                disabled={saving}
                className="roblox-btn roblox-btn-blue w-full text-xs py-2"
              >
                {saving ? "Saving…" : localPct >= 100 ? "🎯 Submit for Review" : "💾 Save Progress"}
              </button>
            )}
          </>
        )}

        {/* Show written resolution when submitted or approved */}
        {(task.status === "submitted" || task.status === "approved") && task.resolution && (
          <div className="bg-white/[0.04] border border-border rounded-xl px-3 py-2">
            <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">📝 Your Resolution</p>
            <p className="text-xs text-foreground/80 whitespace-pre-wrap">{task.resolution}</p>
          </div>
        )}

        {task.status === "submitted" && (
          <p className="text-center text-xs text-amber-400 font-bold py-1">⏳ Waiting for manager approval…</p>
        )}
        {task.status === "approved" && (
          <p className="text-center text-xs text-emerald-400 font-bold py-1">🏆 Task Approved!</p>
        )}
      </div>
    </motion.div>
  );
}

// ── Manager Review Card (shown in "Pending Reviews" section) ──────────────────
function ReviewCard({
  task, onReview,
}: {
  task: KpiTask;
  onReview: (id: number, action: "approve" | "reject", comment: string, progressPercentage?: number) => Promise<void>;
}) {
  const [mode, setMode] = useState<"idle" | "sendback">("idle");
  const [comment, setComment] = useState("");
  const [returnPct, setReturnPct] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  async function handleApprove() {
    setSubmitting(true);
    await onReview(task.id, "approve", comment);
    setSubmitting(false);
  }

  async function handleSendBack() {
    setSubmitting(true);
    await onReview(task.id, "reject", comment, returnPct);
    setSubmitting(false);
    setMode("idle");
  }

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      className="roblox-card p-4 border-amber-500/30 space-y-3"
    >
      {/* Task info */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-black text-sm text-foreground truncate">{task.title}</p>
          <div className="flex items-center gap-1.5 mt-1">
            <div className="w-4 h-4 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center text-[8px] font-black text-primary">
              {task.assignedUserName?.[0]?.toUpperCase() ?? "?"}
            </div>
            <span className="text-xs text-muted-foreground">{task.assignedUserName}</span>
          </div>
        </div>
        <span className="text-xs font-black text-amber-400 bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded-full shrink-0 flex items-center gap-1">
          <Clock size={10} /> Pending Review
        </span>
      </div>

      <ProgressBar pct={task.progressPercentage} color="green" />
      <p className="text-right text-xs font-black text-emerald-400">{task.progressPercentage}%</p>

      {/* Employee's resolution (read-only for manager) */}
      {task.resolution && (
        <div className="bg-primary/5 border border-primary/15 rounded-xl px-3 py-2">
          <p className="text-[10px] font-black uppercase tracking-wider text-primary mb-1 flex items-center gap-1">
            <MessageSquare size={10} /> Employee's Resolution
          </p>
          <p className="text-xs text-foreground/80 whitespace-pre-wrap">{task.resolution}</p>
        </div>
      )}

      {/* Optional approve note (always visible) */}
      {mode === "idle" && (
        <textarea
          className="rpg-input w-full text-xs resize-none"
          rows={2}
          placeholder="Leave a note (optional)…"
          value={comment}
          onChange={e => setComment(e.target.value)}
        />
      )}

      {/* Action buttons */}
      {mode === "idle" && (
        <div className="flex gap-2">
          <button
            onClick={handleApprove}
            disabled={submitting}
            className="roblox-btn roblox-btn-green flex-1 flex items-center justify-center gap-1.5 text-sm py-2"
          >
            <ThumbsUp size={14} /> {submitting ? "Saving…" : "Approve ✅"}
          </button>
          <button
            onClick={() => { setMode("sendback"); setComment(""); setReturnPct(0); }}
            className="roblox-btn roblox-btn-ghost flex-1 flex items-center justify-center gap-1.5 text-sm py-2 text-red-400 border-red-500/30 hover:bg-red-500/10"
          >
            <ThumbsDown size={14} /> Send Back
          </button>
        </div>
      )}

      {/* Send-back panel */}
      {mode === "sendback" && (
        <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
          {/* Comment */}
          <textarea
            className="rpg-input w-full text-xs resize-none"
            rows={3}
            placeholder="Tell the employee what needs to be changed…"
            value={comment}
            onChange={e => setComment(e.target.value)}
          />

          {/* Manager sets return percentage */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                Set Progress to Return At
              </label>
              <span className="text-xs font-black text-amber-400 tabular-nums">{returnPct}%</span>
            </div>
            <ProgressBar pct={returnPct} color="amber" />
            <input
              type="range" min={0} max={95} step={5}
              value={returnPct}
              onChange={e => setReturnPct(Number(e.target.value))}
              className="w-full accent-primary cursor-pointer"
            />
            <p className="text-[10px] text-muted-foreground">Employee will restart from this percentage</p>
          </div>

          <div className="flex gap-2">
            <button
              onClick={handleSendBack}
              disabled={submitting}
              className="roblox-btn roblox-btn-red flex-1 text-sm py-2"
            >
              {submitting ? "Sending…" : "↩️ Send Back"}
            </button>
            <button
              onClick={() => { setMode("idle"); setComment(""); setReturnPct(0); }}
              className="roblox-btn roblox-btn-ghost px-4 py-2 text-sm"
            >
              Cancel
            </button>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}

// ── Manager task row in the KPI accordion ────────────────────────────────────
function ManagerTaskRow({
  task, onEdit, onDelete,
}: {
  task: KpiTask;
  onEdit: (task: KpiTask) => void;
  onDelete: (id: number) => void;
}) {
  const pctColor = task.progressPercentage >= 100 ? "green" : task.progressPercentage >= 50 ? "blue" : "amber";
  return (
    <motion.div
      initial={{ opacity: 0, x: -6 }}
      animate={{ opacity: 1, x: 0 }}
      className={cn(
        "roblox-card p-3 flex flex-col gap-2",
        task.status === "approved" && "border-emerald-500/30",
        task.status === "submitted" && "border-amber-500/30",
      )}
    >
      <div className="flex items-start justify-between gap-1">
        <p className="font-bold text-xs text-foreground leading-tight">{task.title}</p>
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={() => onEdit(task)} className="p-1 rounded hover:bg-white/5 text-muted-foreground hover:text-primary transition-colors">
            <Pencil size={12} />
          </button>
          <button onClick={() => onDelete(task.id)} className="p-1 rounded hover:bg-white/5 text-muted-foreground hover:text-destructive transition-colors">
            <Trash2 size={12} />
          </button>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <div className="w-4 h-4 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center text-[8px] font-black text-primary shrink-0">
          {task.assignedUserName?.[0]?.toUpperCase() ?? "?"}
        </div>
        <span className="text-[11px] text-muted-foreground truncate">{task.assignedUserName}</span>
        <StatusBadge status={task.status} />
      </div>
      <ProgressBar pct={task.progressPercentage} color={pctColor} />
      <span className={cn("text-[11px] font-black tabular-nums self-end",
        task.progressPercentage >= 100 ? "text-emerald-400" : "text-muted-foreground"
      )}>{task.progressPercentage}%</span>
    </motion.div>
  );
}

interface TaskFormData {
  title: string;
  kpiId: number | "";
  assignedUserId: number | "";
  progressPercentage: number;
}

export function KpiTasksPage() {
  const { user } = useAuth();
  const isManager = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";
  const isEmployee = user?.role === "EMPLOYEE";

  const [kpis, setKpis] = useState<Kpi[]>([]);
  const [tasks, setTasks] = useState<KpiTask[]>([]);
  const [deptUsers, setDeptUsers] = useState<DeptUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedKpis, setExpandedKpis] = useState<Set<number>>(new Set());

  const [showTaskModal, setShowTaskModal] = useState(false);
  const [editTask, setEditTask] = useState<KpiTask | null>(null);
  const [taskForm, setTaskForm] = useState<TaskFormData>({ title: "", kpiId: "", assignedUserId: "", progressPercentage: 0 });
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 3000);
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [objRes, taskRes, userRes] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}api/objectives?type=KPI`, { credentials: "include" }),
        fetch(`${import.meta.env.BASE_URL}api/kpi-tasks`, { credentials: "include" }),
        isManager ? fetch(`${import.meta.env.BASE_URL}api/users`, { credentials: "include" }) : Promise.resolve(null),
      ]);

      const rawKpis = objRes.ok ? await objRes.json() : [];
      const rawTasks: KpiTask[] = taskRes.ok ? await taskRes.json() : [];

      if (userRes?.ok) setDeptUsers(await userRes.json());

      const grouped: Kpi[] = rawKpis.map((k: { id: number; title: string; departmentId: number; targetValue: number; currentValue: number }) => {
        const kpiTasks = rawTasks.filter(t => t.kpiId === k.id);
        const avgProgress = kpiTasks.length > 0
          ? Math.round(kpiTasks.reduce((s, t) => s + t.progressPercentage, 0) / kpiTasks.length)
          : 0;
        return { ...k, tasks: kpiTasks, avgProgress };
      });

      setKpis(grouped);
      setTasks(rawTasks);
    } finally {
      setLoading(false);
    }
  }, [isManager]);

  useEffect(() => { load(); }, [load]);

  async function handleUpdateProgress(taskId: number, pct: number, resolution?: string) {
    await fetch(`${import.meta.env.BASE_URL}api/kpi-tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ progressPercentage: pct, resolution }),
    });
    await load();
  }

  async function handleReview(taskId: number, action: "approve" | "reject", comment: string, progressPercentage?: number) {
    const res = await fetch(`${import.meta.env.BASE_URL}api/kpi-tasks/${taskId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ action, comment, progressPercentage }),
    });
    if (res.ok) {
      showToast(action === "approve" ? "✅ Task approved!" : "↩️ Task sent back for revision", true);
      await load();
    } else {
      showToast("Failed to submit review", false);
    }
  }

  function openCreateTask(kpiId?: number) {
    setEditTask(null);
    setTaskForm({ title: "", kpiId: kpiId ?? "", assignedUserId: "", progressPercentage: 0 });
    setFormError("");
    setShowTaskModal(true);
  }

  function openEditTask(task: KpiTask) {
    setEditTask(task);
    setTaskForm({ title: task.title, kpiId: task.kpiId, assignedUserId: task.assignedUserId, progressPercentage: task.progressPercentage });
    setFormError("");
    setShowTaskModal(true);
  }

  async function handleSubmitTask() {
    setFormError("");
    if (!taskForm.title.trim()) return setFormError("Title is required");
    if (!taskForm.kpiId) return setFormError("Select a KPI");
    if (!taskForm.assignedUserId) return setFormError("Select an employee");

    setSubmitting(true);
    try {
      const url = editTask
        ? `${import.meta.env.BASE_URL}api/kpi-tasks/${editTask.id}`
        : `${import.meta.env.BASE_URL}api/kpi-tasks`;
      const res = await fetch(url, {
        method: editTask ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: taskForm.title.trim(),
          kpiId: Number(taskForm.kpiId),
          assignedUserId: Number(taskForm.assignedUserId),
          progressPercentage: taskForm.progressPercentage,
        }),
      });
      const data = await res.json();
      if (!res.ok) return setFormError(data.message ?? "Failed");
      setShowTaskModal(false);
      showToast(editTask ? "Task updated!" : "Task created!", true);
      await load();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteTask(taskId: number) {
    if (!confirm("Delete this task?")) return;
    const res = await fetch(`${import.meta.env.BASE_URL}api/kpi-tasks/${taskId}`, { method: "DELETE", credentials: "include" });
    if (res.ok) { showToast("Task deleted", true); await load(); }
    else showToast("Failed to delete", false);
  }

  function toggleKpi(kpiId: number) {
    setExpandedKpis(prev => { const n = new Set(prev); n.has(kpiId) ? n.delete(kpiId) : n.add(kpiId); return n; });
  }

  const pendingReviews = tasks.filter(t => t.status === "submitted");

  if (loading) {
    return <div className="flex justify-center py-24"><div className="text-4xl animate-bounce">📋</div></div>;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground flex items-center gap-3">
            📋 KPI Tasks
            {isManager && pendingReviews.length > 0 && (
              <span className="text-base font-black bg-amber-500 text-black px-2.5 py-0.5 rounded-full animate-pulse">
                {pendingReviews.length} pending
              </span>
            )}
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {isManager ? "Manage tasks and review employee submissions" : "Your assigned tasks — update your progress and submit for review"}
          </p>
        </div>
        {isManager && (
          <button onClick={() => openCreateTask()} className="roblox-btn roblox-btn-blue flex items-center gap-2">
            <Plus size={16} /> New Task
          </button>
        )}
      </div>

      {/* ── MANAGER: Pending Reviews Queue ── */}
      {isManager && pendingReviews.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-amber-500/20" />
            <span className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <Clock size={13} /> {pendingReviews.length} Awaiting Review
            </span>
            <div className="h-px flex-1 bg-amber-500/20" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pendingReviews.map(task => (
              <ReviewCard key={task.id} task={task} onReview={handleReview} />
            ))}
          </div>
        </div>
      )}

      {/* ── MANAGER VIEW: KPI Accordion ── */}
      {isManager && (
        <div className="space-y-4">
          {kpis.length === 0 ? (
            <div className="roblox-card p-10 text-center text-muted-foreground">
              <div className="text-5xl mb-3">🎯</div>
              <p className="font-bold">No KPIs found</p>
              <p className="text-sm mt-1">Create KPI objectives in Boss Fights first.</p>
            </div>
          ) : kpis.map(kpi => {
            const expanded = expandedKpis.has(kpi.id);
            const progColor = kpi.avgProgress >= 100 ? "green" : kpi.avgProgress >= 50 ? "blue" : "amber";
            const pendingInKpi = kpi.tasks.filter(t => t.status === "submitted").length;
            return (
              <motion.div key={kpi.id} className="roblox-card overflow-hidden">
                <button
                  onClick={() => toggleKpi(kpi.id)}
                  className="w-full flex items-center gap-4 p-5 hover:bg-white/[0.02] transition-colors text-left"
                >
                  <div className="flex-shrink-0 text-muted-foreground">
                    {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-2 flex-wrap">
                      <span className="font-black text-foreground text-base">{kpi.title}</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-primary/15 text-primary font-bold border border-primary/20">KPI</span>
                      <span className="text-xs text-muted-foreground font-bold">{kpi.tasks.length} task{kpi.tasks.length !== 1 ? "s" : ""}</span>
                      {pendingInKpi > 0 && (
                        <span className="text-xs font-black bg-amber-500/20 text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded-full">
                          {pendingInKpi} to review
                        </span>
                      )}
                    </div>
                    <ProgressBar pct={kpi.avgProgress} color={progColor} />
                  </div>
                  <div className={cn("text-2xl font-black tabular-nums shrink-0",
                    kpi.avgProgress >= 100 ? "text-emerald-400" : kpi.avgProgress >= 50 ? "text-primary" : "text-amber-400"
                  )}>{kpi.avgProgress}%</div>
                </button>

                <AnimatePresence>
                  {expanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className="border-t border-border px-5 pb-5 pt-4 space-y-3">
                        {kpi.tasks.length === 0 ? (
                          <p className="text-muted-foreground text-sm text-center py-4">No tasks yet.</p>
                        ) : (
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {kpi.tasks.map(task => (
                              <ManagerTaskRow key={task.id} task={task} onEdit={openEditTask} onDelete={handleDeleteTask} />
                            ))}
                          </div>
                        )}
                        <button
                          onClick={() => openCreateTask(kpi.id)}
                          className="roblox-btn roblox-btn-ghost w-full flex items-center justify-center gap-2 text-sm border-dashed border-2 border-border hover:border-primary/40"
                        >
                          <Plus size={14} /> Add Task to this KPI
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* ── EMPLOYEE VIEW ── */}
      {isEmployee && (
        <div className="space-y-4">
          {tasks.length === 0 ? (
            <div className="roblox-card p-10 text-center text-muted-foreground">
              <div className="text-5xl mb-3">✅</div>
              <p className="font-bold">No tasks assigned yet</p>
              <p className="text-sm mt-1">Your manager will assign tasks to you soon.</p>
            </div>
          ) : (
            <>
              {/* Overall progress bar */}
              <div className="roblox-card p-4 flex items-center gap-4">
                <div className="flex-1">
                  <div className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1">Overall Progress</div>
                  <ProgressBar
                    pct={Math.round(tasks.reduce((s, t) => s + t.progressPercentage, 0) / tasks.length)}
                    color="blue"
                  />
                </div>
                <div className="text-3xl font-black text-primary tabular-nums">
                  {Math.round(tasks.reduce((s, t) => s + t.progressPercentage, 0) / tasks.length)}%
                </div>
              </div>

              {/* Rejected tasks first (need attention) */}
              {tasks.filter(t => t.status === "rejected").length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-black uppercase tracking-wider text-red-400 flex items-center gap-1.5">
                    <AlertCircle size={12} /> Needs Your Attention
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {tasks.filter(t => t.status === "rejected").map(task => (
                      <EmployeeTaskCard key={task.id} task={task} onUpdateProgress={handleUpdateProgress} />
                    ))}
                  </div>
                </div>
              )}

              {/* Pending tasks */}
              {tasks.filter(t => t.status === "pending").length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {tasks.filter(t => t.status === "pending").map(task => (
                    <EmployeeTaskCard key={task.id} task={task} onUpdateProgress={handleUpdateProgress} />
                  ))}
                </div>
              )}

              {/* Submitted / awaiting review */}
              {tasks.filter(t => t.status === "submitted").length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                    <Clock size={12} /> Awaiting Manager Review
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {tasks.filter(t => t.status === "submitted").map(task => (
                      <EmployeeTaskCard key={task.id} task={task} onUpdateProgress={handleUpdateProgress} />
                    ))}
                  </div>
                </div>
              )}

              {/* Approved tasks */}
              {tasks.filter(t => t.status === "approved").length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 size={12} /> Completed & Approved
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {tasks.filter(t => t.status === "approved").map(task => (
                      <EmployeeTaskCard key={task.id} task={task} onUpdateProgress={handleUpdateProgress} />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── CREATE / EDIT MODAL ── */}
      <AnimatePresence>
        {showTaskModal && (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          >
            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => setShowTaskModal(false)} />
            <motion.div
              className="roblox-card w-full max-w-md z-10 overflow-hidden"
              initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }}
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-border">
                <h2 className="font-display text-lg font-black text-foreground">
                  {editTask ? "✏️ Edit Task" : "➕ New Task"}
                </h2>
                <button onClick={() => setShowTaskModal(false)} className="text-muted-foreground hover:text-foreground transition-colors">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Task Title *</label>
                  <input
                    className="rpg-input"
                    placeholder="e.g. Complete Q3 Sales Report"
                    value={taskForm.title}
                    onChange={e => setTaskForm(f => ({ ...f, title: e.target.value }))}
                  />
                </div>

                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Link to KPI *</label>
                  <select
                    className="rpg-input"
                    value={taskForm.kpiId}
                    onChange={e => setTaskForm(f => ({ ...f, kpiId: Number(e.target.value) || "" }))}
                  >
                    <option value="">— Select KPI —</option>
                    {kpis.map(k => <option key={k.id} value={k.id}>{k.title}</option>)}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Assign to Employee *</label>
                  <select
                    className="rpg-input"
                    value={taskForm.assignedUserId}
                    onChange={e => setTaskForm(f => ({ ...f, assignedUserId: Number(e.target.value) || "" }))}
                  >
                    <option value="">— Select Employee —</option>
                    {deptUsers.map(u => <option key={u.id} value={u.id}>{u.username} ({u.role})</option>)}
                  </select>
                </div>

                <div>
                  <div className="flex justify-between mb-1.5">
                    <label className="text-xs font-black uppercase tracking-wider text-muted-foreground">Starting Progress</label>
                    <span className="text-xs font-black text-primary">{taskForm.progressPercentage}%</span>
                  </div>
                  <input
                    type="range" min={0} max={100} step={5}
                    value={taskForm.progressPercentage}
                    onChange={e => setTaskForm(f => ({ ...f, progressPercentage: Number(e.target.value) }))}
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>

                {formError && <p className="text-destructive text-sm font-bold">{formError}</p>}

                <button onClick={handleSubmitTask} disabled={submitting} className="roblox-btn roblox-btn-blue w-full">
                  {submitting ? "Saving…" : editTask ? "💾 Save Changes" : "✅ Create Task"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }}
            className={`fixed bottom-6 left-1/2 -translate-x-1/2 px-6 py-3 rounded-2xl font-bold text-sm shadow-xl z-50 ${
              toast.ok ? "bg-emerald-600 text-white" : "bg-destructive text-white"
            }`}
          >
            {toast.msg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
