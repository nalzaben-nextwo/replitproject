import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Pencil, Trash2, ChevronDown, ChevronRight, X, CheckCircle2, Circle } from "lucide-react";
import { cn } from "@/lib/utils";

interface KpiTask {
  id: number;
  title: string;
  kpiId: number;
  assignedUserId: number;
  assignedUserName: string | null;
  progressPercentage: number;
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
  const colors = {
    blue: "bg-primary",
    green: "bg-emerald-500",
    amber: "bg-amber-500",
  };
  return (
    <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
      <div
        className={cn("h-full rounded-full transition-all duration-700", colors[color])}
        style={{ width: `${Math.min(100, pct)}%` }}
      />
    </div>
  );
}

function TaskRow({
  task, isManager, onUpdateProgress, onEdit, onDelete,
}: {
  task: KpiTask;
  isManager: boolean;
  onUpdateProgress: (id: number, pct: number) => void;
  onEdit?: (task: KpiTask) => void;
  onDelete?: (id: number) => void;
}) {
  const [localPct, setLocalPct] = useState(task.progressPercentage);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function save() {
    if (localPct === task.progressPercentage) return;
    setSaving(true);
    await onUpdateProgress(task.id, localPct);
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  const pctColor = localPct >= 100 ? "green" : localPct >= 50 ? "blue" : "amber";

  return (
    <motion.div
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      className="roblox-card p-4 flex flex-col gap-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {localPct >= 100
            ? <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
            : <Circle size={16} className="text-muted-foreground shrink-0" />
          }
          <span className="font-bold text-sm text-foreground truncate">{task.title}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isManager && onEdit && (
            <button onClick={() => onEdit(task)} className="p-1.5 rounded-lg hover:bg-white/5 text-muted-foreground hover:text-primary transition-colors">
              <Pencil size={13} />
            </button>
          )}
          {isManager && onDelete && (
            <button onClick={() => onDelete(task.id)} className="p-1.5 rounded-lg hover:bg-white/5 text-muted-foreground hover:text-destructive transition-colors">
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>

      {task.assignedUserName && (
        <div className="flex items-center gap-1.5">
          <div className="w-5 h-5 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center text-[9px] font-black text-primary">
            {task.assignedUserName[0].toUpperCase()}
          </div>
          <span className="text-xs text-muted-foreground">{task.assignedUserName}</span>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-muted-foreground">Progress</span>
          <span className={cn("text-xs font-black tabular-nums",
            localPct >= 100 ? "text-emerald-400" : localPct >= 50 ? "text-primary" : "text-amber-400"
          )}>
            {localPct}%
          </span>
        </div>
        <ProgressBar pct={localPct} color={pctColor} />
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={localPct}
          onChange={e => setLocalPct(Number(e.target.value))}
          className="w-full accent-primary h-1.5 cursor-pointer"
        />
        {localPct !== task.progressPercentage && (
          <button
            onClick={save}
            disabled={saving}
            className="roblox-btn roblox-btn-green w-full text-xs py-1.5"
          >
            {saving ? "Saving…" : saved ? "✅ Saved!" : "💾 Save Progress"}
          </button>
        )}
        {saved && localPct === task.progressPercentage && (
          <p className="text-center text-xs text-emerald-400 font-bold">✅ Saved!</p>
        )}
      </div>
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

      if (userRes && userRes.ok) {
        setDeptUsers(await userRes.json());
      }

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

  async function handleUpdateProgress(taskId: number, pct: number) {
    await fetch(`${import.meta.env.BASE_URL}api/kpi-tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ progressPercentage: pct }),
    });
    await load();
  }

  function openCreateTask(kpiId?: number) {
    setEditTask(null);
    setTaskForm({ title: "", kpiId: kpiId ?? "", assignedUserId: "", progressPercentage: 0 });
    setFormError("");
    setShowTaskModal(true);
  }

  function openEditTask(task: KpiTask) {
    setEditTask(task);
    setTaskForm({
      title: task.title,
      kpiId: task.kpiId,
      assignedUserId: task.assignedUserId,
      progressPercentage: task.progressPercentage,
    });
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
    const res = await fetch(`${import.meta.env.BASE_URL}api/kpi-tasks/${taskId}`, {
      method: "DELETE", credentials: "include",
    });
    if (res.ok) {
      showToast("Task deleted", true);
      await load();
    } else {
      showToast("Failed to delete", false);
    }
  }

  function toggleKpi(kpiId: number) {
    setExpandedKpis(prev => {
      const next = new Set(prev);
      next.has(kpiId) ? next.delete(kpiId) : next.add(kpiId);
      return next;
    });
  }

  const employees = deptUsers.filter(u => u.role === "EMPLOYEE");

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <div className="text-4xl animate-bounce">📋</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground">📋 KPI Tasks</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {isManager ? "Manage KPI tasks and track employee progress" : "Your assigned tasks — update your progress below"}
          </p>
        </div>
        {isManager && (
          <button
            onClick={() => openCreateTask()}
            className="roblox-btn roblox-btn-blue flex items-center gap-2"
          >
            <Plus size={16} /> New Task
          </button>
        )}
      </div>

      {/* ── MANAGER VIEW ── */}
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
            return (
              <motion.div key={kpi.id} className="roblox-card overflow-hidden">
                {/* KPI header row */}
                <button
                  onClick={() => toggleKpi(kpi.id)}
                  className="w-full flex items-center gap-4 p-5 hover:bg-white/[0.02] transition-colors text-left"
                >
                  <div className="flex-shrink-0 text-muted-foreground">
                    {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-2 flex-wrap">
                      <span className="font-black text-foreground text-base">{kpi.title}</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-primary/15 text-primary font-bold border border-primary/20">
                        KPI
                      </span>
                      <span className="text-xs text-muted-foreground font-bold">
                        {kpi.tasks.length} task{kpi.tasks.length !== 1 ? "s" : ""}
                      </span>
                    </div>
                    <ProgressBar pct={kpi.avgProgress} color={progColor} />
                  </div>
                  <div className={cn(
                    "text-2xl font-black tabular-nums shrink-0",
                    kpi.avgProgress >= 100 ? "text-emerald-400" : kpi.avgProgress >= 50 ? "text-primary" : "text-amber-400"
                  )}>
                    {kpi.avgProgress}%
                  </div>
                </button>

                {/* Task list */}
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
                          <p className="text-muted-foreground text-sm text-center py-4">
                            No tasks yet — add the first one below.
                          </p>
                        ) : (
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {kpi.tasks.map(task => (
                              <TaskRow
                                key={task.id}
                                task={task}
                                isManager
                                onUpdateProgress={handleUpdateProgress}
                                onEdit={openEditTask}
                                onDelete={handleDeleteTask}
                              />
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

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {tasks.map(task => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    isManager={false}
                    onUpdateProgress={handleUpdateProgress}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── CREATE / EDIT TASK MODAL ── */}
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
                {/* Title */}
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Task Title *</label>
                  <input
                    className="rpg-input"
                    placeholder="e.g. Complete Q3 Sales Report"
                    value={taskForm.title}
                    onChange={e => setTaskForm(f => ({ ...f, title: e.target.value }))}
                  />
                </div>

                {/* KPI selector */}
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Link to KPI *</label>
                  <select
                    className="rpg-input"
                    value={taskForm.kpiId}
                    onChange={e => setTaskForm(f => ({ ...f, kpiId: Number(e.target.value) || "" }))}
                  >
                    <option value="">— Select KPI —</option>
                    {kpis.map(k => (
                      <option key={k.id} value={k.id}>{k.title}</option>
                    ))}
                  </select>
                </div>

                {/* Employee selector */}
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Assign to Employee *</label>
                  <select
                    className="rpg-input"
                    value={taskForm.assignedUserId}
                    onChange={e => setTaskForm(f => ({ ...f, assignedUserId: Number(e.target.value) || "" }))}
                  >
                    <option value="">— Select Employee —</option>
                    {deptUsers.map(u => (
                      <option key={u.id} value={u.id}>{u.username} ({u.role})</option>
                    ))}
                  </select>
                </div>

                {/* Progress */}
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

                <button
                  onClick={handleSubmitTask}
                  disabled={submitting}
                  className="roblox-btn roblox-btn-blue w-full"
                >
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
