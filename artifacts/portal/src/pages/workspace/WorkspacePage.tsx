import React, { useState, useCallback, useEffect } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus, X, ThumbsUp, ThumbsDown, Clock, CheckCircle2,
  AlertCircle, ChevronDown, ChevronRight, Target, ListChecks,
  Users, BarChart3, MessageSquare, Upload,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Task {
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

interface Objective {
  id: number;
  title: string;
  type: "KPI" | "OKR";
  departmentId: number;
  targetValue: number;
  currentValue: number;
}

interface Employee {
  id: number;
  username: string;
  email: string;
  role: string;
  departmentId: number | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function pct(current: number, target: number) {
  return target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
}

function Bar({ value, max = 100, color = "blue" }: { value: number; max?: number; color?: "blue" | "green" | "amber" | "violet" }) {
  const p = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const c = { blue: "bg-primary", green: "bg-emerald-500", amber: "bg-amber-500", violet: "bg-violet-500" }[color];
  return (
    <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
      <div className={cn("h-full rounded-full transition-all duration-700", c)} style={{ width: `${p}%` }} />
    </div>
  );
}

function StatusPill({ status }: { status: Task["status"] }) {
  const m = {
    pending:   { label: "In Progress",     cls: "bg-blue-500/15 text-blue-400 border-blue-500/20" },
    submitted: { label: "Awaiting Review", cls: "bg-amber-500/15 text-amber-400 border-amber-500/20" },
    approved:  { label: "Approved",        cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/20" },
    rejected:  { label: "Needs Revision",  cls: "bg-red-500/15 text-red-400 border-red-500/20" },
  };
  const s = m[status] ?? m.pending;
  return <span className={cn("text-[10px] font-black px-2 py-0.5 rounded-full border", s.cls)}>{s.label}</span>;
}

// ─── ReviewPanel (inline inside employee card) ────────────────────────────────

function ReviewPanel({ task, onReview }: {
  task: Task;
  onReview: (id: number, action: "approve" | "reject", comment: string, pct?: number) => Promise<void>;
}) {
  const [mode, setMode] = useState<"idle" | "sendback">("idle");
  const [comment, setComment] = useState("");
  const [returnPct, setReturnPct] = useState(0);
  const [busy, setBusy] = useState(false);

  async function approve() {
    setBusy(true);
    await onReview(task.id, "approve", comment);
    setBusy(false);
  }

  async function sendBack() {
    setBusy(true);
    await onReview(task.id, "reject", comment, returnPct);
    setBusy(false);
    setMode("idle");
  }

  return (
    <div className="mt-2 space-y-2 border-t border-amber-500/20 pt-2">
      {mode === "idle" && (
        <>
          <textarea
            rows={2}
            className="rpg-input w-full text-xs resize-none"
            placeholder="Leave a note (optional)…"
            value={comment}
            onChange={e => setComment(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              onClick={approve}
              disabled={busy}
              className="roblox-btn roblox-btn-green flex-1 text-xs py-1.5 flex items-center justify-center gap-1"
            >
              <ThumbsUp size={12} /> Approve
            </button>
            <button
              onClick={() => { setMode("sendback"); setComment(""); }}
              className="roblox-btn roblox-btn-ghost flex-1 text-xs py-1.5 flex items-center justify-center gap-1 text-red-400 border-red-500/30 hover:bg-red-500/10"
            >
              <ThumbsDown size={12} /> Send Back
            </button>
          </div>
        </>
      )}

      {mode === "sendback" && (
        <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-2">
          <textarea
            rows={2}
            className="rpg-input w-full text-xs resize-none"
            placeholder="What needs to change?"
            value={comment}
            onChange={e => setComment(e.target.value)}
          />
          <div className="space-y-1">
            <div className="flex justify-between text-[10px] font-black">
              <span className="text-muted-foreground uppercase tracking-wide">Return at</span>
              <span className="text-amber-400">{returnPct}%</span>
            </div>
            <input
              type="range" min={0} max={95} step={5}
              value={returnPct}
              onChange={e => setReturnPct(Number(e.target.value))}
              className="w-full accent-primary cursor-pointer"
            />
          </div>
          <div className="flex gap-2">
            <button onClick={sendBack} disabled={busy} className="roblox-btn roblox-btn-red flex-1 text-xs py-1.5">
              {busy ? "…" : "↩️ Send Back"}
            </button>
            <button onClick={() => { setMode("idle"); setComment(""); }} className="roblox-btn roblox-btn-ghost text-xs py-1.5 px-3">
              Cancel
            </button>
          </div>
        </motion.div>
      )}
    </div>
  );
}

// ─── Employee Card ─────────────────────────────────────────────────────────────

function EmployeeCard({ employee, tasks, objectives, onAddTask, onAssignKPI, onReview }: {
  employee: Employee;
  tasks: Task[];
  objectives: Objective[];
  onAddTask: (employeeId: number, employeeName: string) => void;
  onAssignKPI: (employeeId: number, employeeName: string, departmentId: number | null) => void;
  onReview: (id: number, action: "approve" | "reject", comment: string, pct?: number) => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);

  const submitted = tasks.filter(t => t.status === "submitted");
  const approved  = tasks.filter(t => t.status === "approved");
  const inProg    = tasks.filter(t => t.status === "pending" || t.status === "rejected");
  const avgProg   = tasks.length > 0
    ? Math.round(tasks.reduce((s, t) => s + t.progressPercentage, 0) / tasks.length)
    : 0;

  const empObjectives = objectives.filter(o => o.departmentId === employee.departmentId);

  const initial = employee.username[0]?.toUpperCase() ?? "?";
  const colors = ["bg-blue-600", "bg-violet-600", "bg-emerald-600", "bg-amber-600", "bg-pink-600"];
  const avatarColor = colors[employee.id % colors.length];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "roblox-card overflow-hidden",
        submitted.length > 0 && "border-amber-500/30",
      )}
    >
      {/* Card header */}
      <div className="p-4 flex items-start gap-3">
        {/* Avatar */}
        <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center text-white font-black text-lg shrink-0", avatarColor)}>
          {initial}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-black text-sm text-foreground">{employee.username}</span>
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider bg-white/5 border border-border px-1.5 py-0.5 rounded-full">
              {employee.role}
            </span>
            {submitted.length > 0 && (
              <span className="text-[10px] font-black bg-amber-500 text-black px-2 py-0.5 rounded-full animate-pulse">
                {submitted.length} to review
              </span>
            )}
          </div>

          {/* Overall progress */}
          <div className="mt-2 space-y-1">
            <div className="flex justify-between text-[10px] font-bold">
              <span className="text-muted-foreground">Overall Task Progress</span>
              <span className={cn("tabular-nums", avgProg >= 100 ? "text-emerald-400" : avgProg >= 50 ? "text-primary" : "text-amber-400")}>
                {avgProg}%
              </span>
            </div>
            <Bar value={avgProg} color={avgProg >= 100 ? "green" : avgProg >= 50 ? "blue" : "amber"} />
          </div>

          {/* Stats pills */}
          <div className="flex gap-2 mt-2 flex-wrap">
            <span className="text-[10px] text-muted-foreground flex items-center gap-1">
              <ListChecks size={11} /> {tasks.length} tasks
            </span>
            {submitted.length > 0 && <span className="text-[10px] text-amber-400 flex items-center gap-1"><Clock size={11} /> {submitted.length} pending</span>}
            {approved.length > 0  && <span className="text-[10px] text-emerald-400 flex items-center gap-1"><CheckCircle2 size={11} /> {approved.length} done</span>}
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            onClick={() => onAddTask(employee.id, employee.username)}
            className="roblox-btn roblox-btn-blue text-xs py-1.5 px-3 flex items-center gap-1"
          >
            <Plus size={12} /> Add Task
          </button>
          <button
            onClick={() => onAssignKPI(employee.id, employee.username, employee.departmentId)}
            className="roblox-btn roblox-btn-ghost text-xs py-1.5 px-3 flex items-center gap-1 text-violet-400 border-violet-500/30 hover:bg-violet-500/10"
          >
            <Upload size={12} /> Assign KPI
          </button>
          <button
            onClick={() => setExpanded(e => !e)}
            className="p-2 rounded-xl hover:bg-white/5 text-muted-foreground transition-colors"
          >
            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
        </div>
      </div>

      {/* Expanded detail */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="border-t border-border px-4 pb-4 pt-3 space-y-4">

              {/* Objectives (KPI / OKR) */}
              {empObjectives.length > 0 && (
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                    <Target size={11} /> KPIs & OKRs
                  </p>
                  <div className="space-y-2">
                    {empObjectives.map(obj => {
                      const p = pct(obj.currentValue, obj.targetValue);
                      return (
                        <div key={obj.id} className="flex items-center gap-3">
                          <span className="text-[10px] font-bold text-muted-foreground w-8 shrink-0">
                            {obj.type}
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-foreground truncate">{obj.title}</p>
                            <Bar value={p} color={p >= 100 ? "green" : p >= 50 ? "blue" : "amber"} />
                          </div>
                          <span className={cn("text-xs font-black tabular-nums shrink-0",
                            p >= 100 ? "text-emerald-400" : p >= 50 ? "text-primary" : "text-amber-400"
                          )}>{p}%</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tasks needing review */}
              {submitted.length > 0 && (
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-amber-400 mb-2 flex items-center gap-1.5">
                    <Clock size={11} /> Awaiting Review
                  </p>
                  <div className="space-y-2">
                    {submitted.map(task => (
                      <div key={task.id} className="bg-amber-500/5 border border-amber-500/20 rounded-xl px-3 py-2">
                        <p className="text-xs font-black text-foreground">{task.title}</p>
                        <ReviewPanel task={task} onReview={onReview} />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* In-progress tasks */}
              {inProg.length > 0 && (
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                    <BarChart3 size={11} /> In Progress
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {inProg.map(task => (
                      <div key={task.id} className="bg-white/[0.03] border border-border rounded-xl px-3 py-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-foreground truncate">{task.title}</p>
                          <StatusPill status={task.status} />
                        </div>
                        <Bar value={task.progressPercentage} color={task.progressPercentage >= 50 ? "blue" : "amber"} />
                        {task.status === "rejected" && task.managerComment && (
                          <p className="text-[10px] text-red-400 flex items-start gap-1">
                            <MessageSquare size={10} className="mt-0.5 shrink-0" />
                            {task.managerComment}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Approved tasks */}
              {approved.length > 0 && (
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-emerald-400 mb-2 flex items-center gap-1.5">
                    <CheckCircle2 size={11} /> Completed
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {approved.map(task => (
                      <span key={task.id} className="text-[11px] bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-bold px-2.5 py-1 rounded-lg">
                        ✅ {task.title}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {tasks.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-2">No tasks assigned yet.</p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ─── Add Task Modal ───────────────────────────────────────────────────────────

function AddTaskModal({ kpis, employees, defaultEmployeeId, onClose, onCreated }: {
  kpis: Objective[];
  employees: Employee[];
  defaultEmployeeId: number | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState("");
  const [kpiId, setKpiId] = useState<number | "">("");
  const [assignedUserId, setAssignedUserId] = useState<number | "">(defaultEmployeeId ?? "");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError("");
    if (!title.trim()) return setError("Title is required");
    if (!kpiId) return setError("Select a KPI");
    if (!assignedUserId) return setError("Select an employee");

    setBusy(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/kpi-tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ title: title.trim(), kpiId: Number(kpiId), assignedUserId: Number(assignedUserId), progressPercentage: progress }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed");
      onCreated();
    } finally {
      setBusy(false);
    }
  }

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
    >
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        className="roblox-card w-full max-w-md z-10 overflow-hidden"
        initial={{ scale: 0.9, y: 16 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 16 }}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="font-black text-lg text-foreground">➕ Add Task</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={20} /></button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Task Title *</label>
            <input
              className="rpg-input"
              placeholder="e.g. Finish Q3 forecast"
              value={title}
              onChange={e => setTitle(e.target.value)}
              autoFocus
            />
          </div>

          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Assign to *</label>
            <select className="rpg-input" value={assignedUserId} onChange={e => setAssignedUserId(Number(e.target.value) || "")}>
              <option value="">— Select Employee —</option>
              {employees.map(u => <option key={u.id} value={u.id}>{u.username}</option>)}
            </select>
          </div>

          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Link to KPI *</label>
            <select className="rpg-input" value={kpiId} onChange={e => setKpiId(Number(e.target.value) || "")}>
              <option value="">— Select KPI —</option>
              {kpis.map(k => <option key={k.id} value={k.id}>{k.title}</option>)}
            </select>
          </div>

          <div>
            <div className="flex justify-between mb-1.5">
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground">Starting Progress</label>
              <span className="text-xs font-black text-primary">{progress}%</span>
            </div>
            <input
              type="range" min={0} max={100} step={5}
              value={progress}
              onChange={e => setProgress(Number(e.target.value))}
              className="w-full accent-primary cursor-pointer"
            />
          </div>

          {error && <p className="text-destructive text-sm font-bold">{error}</p>}

          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full">
            {busy ? "Creating…" : "✅ Create Task"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Assign KPI Modal ─────────────────────────────────────────────────────────

function AssignKPIModal({ employeeId, employeeName, defaultDeptId, departments, onClose, onCreated }: {
  employeeId: number;
  employeeName: string;
  defaultDeptId: number | null;
  departments: { id: number; name: string }[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle]       = useState("");
  const [type, setType]         = useState<"KPI" | "OKR">("KPI");
  const [targetValue, setTarget] = useState(100);
  const [deptId, setDeptId]     = useState<number | "">(defaultDeptId ?? "");
  const [error, setError]       = useState("");
  const [busy, setBusy]         = useState(false);

  async function submit() {
    setError("");
    if (!title.trim())  return setError("Title is required");
    if (!deptId)        return setError("Select a department");
    if (targetValue < 1) return setError("Target must be at least 1");
    setBusy(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/objectives`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: title.trim(),
          type,
          targetValue: Number(targetValue),
          currentValue: 0,
          departmentId: Number(deptId),
          assignedUserId: employeeId,
        }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed to create KPI");
      onCreated();
    } finally {
      setBusy(false);
    }
  }

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
    >
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        className="roblox-card w-full max-w-md z-10 overflow-hidden"
        initial={{ scale: 0.9, y: 16 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 16 }}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="font-black text-lg text-foreground flex items-center gap-2">
            <Upload size={18} className="text-violet-400" />
            Assign KPI to {employeeName}
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={20} /></button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">KPI / OKR Title *</label>
            <input
              className="rpg-input"
              placeholder="e.g. Increase client satisfaction to 90%"
              value={title}
              onChange={e => setTitle(e.target.value)}
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Type *</label>
              <select className="rpg-input" value={type} onChange={e => setType(e.target.value as "KPI" | "OKR")}>
                <option value="KPI">📊 KPI</option>
                <option value="OKR">🎯 OKR</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Target Value *</label>
              <input
                type="number"
                className="rpg-input"
                min={1}
                value={targetValue}
                onChange={e => setTarget(Number(e.target.value))}
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Department *</label>
            <select className="rpg-input" value={deptId} onChange={e => setDeptId(Number(e.target.value) || "")}>
              <option value="">— Select Department —</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>

          <div className="roblox-card bg-violet-500/5 border-violet-500/20 p-3 text-xs text-muted-foreground">
            This KPI will be created and directly assigned to <span className="text-violet-400 font-black">{employeeName}</span>.
            It will appear as a boss fight on their dashboard.
          </div>

          {error && <p className="text-destructive text-sm font-bold">{error}</p>}

          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
            <Upload size={15} />
            {busy ? "Assigning…" : "🎯 Assign KPI"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export function WorkspacePage() {
  const { user } = useAuth();
  const isManager = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";

  const [employees, setEmployees]   = useState<Employee[]>([]);
  const [tasks, setTasks]           = useState<Task[]>([]);
  const [objectives, setObjectives] = useState<Objective[]>([]);
  const [departments, setDepartments] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading]       = useState(true);

  const [addForEmployee, setAddForEmployee]     = useState<{ id: number; name: string } | null>(null);
  const [assignKPIForEmployee, setAssignKPIForEmployee] = useState<{ id: number; name: string; deptId: number | null } | null>(null);
  const [search, setSearch]       = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "pending" | "submitted" | "approved">("all");

  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(null), 3000); }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, tRes, oRes, dRes] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}api/users`, { credentials: "include" }),
        fetch(`${import.meta.env.BASE_URL}api/kpi-tasks`, { credentials: "include" }),
        fetch(`${import.meta.env.BASE_URL}api/objectives`, { credentials: "include" }),
        fetch(`${import.meta.env.BASE_URL}api/departments`, { credentials: "include" }),
      ]);
      setEmployees(uRes.ok ? (await uRes.json()).filter((u: Employee) => u.role === "EMPLOYEE") : []);
      setTasks(tRes.ok ? await tRes.json() : []);
      setObjectives(oRes.ok ? await oRes.json() : []);
      setDepartments(dRes.ok ? await dRes.json() : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleReview(taskId: number, action: "approve" | "reject", comment: string, returnPct?: number) {
    const res = await fetch(`${import.meta.env.BASE_URL}api/kpi-tasks/${taskId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ action, comment, progressPercentage: returnPct }),
    });
    if (res.ok) {
      showToast(action === "approve" ? "✅ Task approved!" : "↩️ Sent back for revision");
      await load();
    }
  }

  if (!isManager) {
    return (
      <div className="roblox-card p-12 text-center text-muted-foreground">
        <div className="text-5xl mb-3">🔒</div>
        <p className="font-black">Manager access required</p>
      </div>
    );
  }

  // Stats
  const totalTasks    = tasks.length;
  const pendingReview = tasks.filter(t => t.status === "submitted").length;
  const done          = tasks.filter(t => t.status === "approved").length;
  const avgProgress   = tasks.length > 0
    ? Math.round(tasks.reduce((s, t) => s + t.progressPercentage, 0) / tasks.length)
    : 0;

  // Filter employees
  const kpis = objectives.filter(o => o.type === "KPI");
  let visibleEmployees = employees;
  if (search.trim()) {
    const q = search.toLowerCase();
    visibleEmployees = visibleEmployees.filter(e => e.username.toLowerCase().includes(q));
  }
  if (filterStatus !== "all") {
    const statusMap: Record<string, Task["status"]> = { pending: "pending", submitted: "submitted", approved: "approved" };
    const s = statusMap[filterStatus];
    visibleEmployees = visibleEmployees.filter(e =>
      tasks.filter(t => t.assignedUserId === e.id).some(t => t.status === s)
    );
  }

  if (loading) {
    return <div className="flex justify-center py-24"><div className="text-5xl animate-bounce">🏢</div></div>;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground flex items-center gap-3">
            🏢 Workspace
            {pendingReview > 0 && (
              <span className="text-base font-black bg-amber-500 text-black px-2.5 py-0.5 rounded-full animate-pulse">
                {pendingReview} to review
              </span>
            )}
          </h1>
          <p className="text-muted-foreground text-sm mt-1">Review employee KPIs, OKRs, and tasks from one place</p>
        </div>
        <button
          onClick={() => setAddForEmployee({ id: 0, name: "" })}
          className="roblox-btn roblox-btn-blue flex items-center gap-2"
        >
          <Plus size={16} /> New Task
        </button>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { icon: <Users size={18} />, label: "Employees", value: employees.length, color: "text-primary" },
          { icon: <Clock size={18} />, label: "Pending Review", value: pendingReview, color: "text-amber-400" },
          { icon: <CheckCircle2 size={18} />, label: "Approved Tasks", value: done, color: "text-emerald-400" },
          { icon: <BarChart3 size={18} />, label: "Avg Progress", value: `${avgProgress}%`, color: "text-violet-400" },
        ].map(stat => (
          <div key={stat.label} className="roblox-card p-4 flex items-center gap-3">
            <div className={cn("shrink-0", stat.color)}>{stat.icon}</div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">{stat.label}</p>
              <p className={cn("text-2xl font-black tabular-nums", stat.color)}>{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <input
          className="rpg-input flex-1 min-w-[160px] max-w-xs text-sm py-2"
          placeholder="🔍 Search employees…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <div className="flex gap-1.5">
          {(["all", "pending", "submitted", "approved"] as const).map(f => (
            <button
              key={f}
              onClick={() => setFilterStatus(f)}
              className={cn(
                "text-xs font-black px-3 py-1.5 rounded-xl border transition-colors",
                filterStatus === f
                  ? "bg-primary text-primary-foreground border-primary"
                  : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
              )}
            >
              {f === "all" ? "All" : f === "pending" ? "In Progress" : f === "submitted" ? "⏳ Review" : "✅ Done"}
            </button>
          ))}
        </div>
      </div>

      {/* Employee Cards */}
      {visibleEmployees.length === 0 ? (
        <div className="roblox-card p-12 text-center text-muted-foreground">
          <div className="text-5xl mb-3">👥</div>
          <p className="font-black">No employees found</p>
          <p className="text-sm mt-1">Try adjusting your filters</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleEmployees.map(emp => (
            <EmployeeCard
              key={emp.id}
              employee={emp}
              tasks={tasks.filter(t => t.assignedUserId === emp.id)}
              objectives={objectives.filter(o => o.departmentId === emp.departmentId)}
              onAddTask={(id, name) => setAddForEmployee({ id, name })}
              onAssignKPI={(id, name, deptId) => setAssignKPIForEmployee({ id, name, deptId })}
              onReview={handleReview}
            />
          ))}
        </div>
      )}

      {/* Add Task Modal */}
      <AnimatePresence>
        {addForEmployee !== null && (
          <AddTaskModal
            kpis={kpis}
            employees={employees}
            defaultEmployeeId={addForEmployee.id || null}
            onClose={() => setAddForEmployee(null)}
            onCreated={async () => {
              setAddForEmployee(null);
              showToast("✅ Task created!");
              await load();
            }}
          />
        )}
      </AnimatePresence>

      {/* Assign KPI Modal */}
      <AnimatePresence>
        {assignKPIForEmployee !== null && (
          <AssignKPIModal
            employeeId={assignKPIForEmployee.id}
            employeeName={assignKPIForEmployee.name}
            defaultDeptId={assignKPIForEmployee.deptId}
            departments={departments}
            onClose={() => setAssignKPIForEmployee(null)}
            onCreated={async () => {
              setAssignKPIForEmployee(null);
              showToast("🎯 KPI assigned successfully!");
              await load();
            }}
          />
        )}
      </AnimatePresence>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 px-6 py-3 rounded-2xl font-bold text-sm shadow-xl z-50 bg-emerald-600 text-white"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
