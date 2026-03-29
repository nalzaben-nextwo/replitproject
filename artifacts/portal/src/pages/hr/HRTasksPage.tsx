import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import { ClipboardList, CheckSquare, Hourglass, Clock, UserPlus, UserMinus, Filter } from "lucide-react";
import { cn } from "@/lib/utils";

interface HRTask {
  id: number;
  task_type: "NEW_HIRE" | "RESIGNATION";
  employee_name: string;
  department_name: string | null;
  client_name: string | null;
  event_date: string | null;
  status: "PENDING" | "IN_PROGRESS" | "DONE";
  notes: string | null;
  created_by_name: string | null;
  created_at: string;
}

interface Department { id: number; name: string; }

const STATUS_STYLES: Record<string, string> = {
  PENDING: "bg-amber-500/10 text-amber-400 border-amber-500/25",
  IN_PROGRESS: "bg-blue-500/10 text-blue-400 border-blue-500/25",
  DONE: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25",
};

function timeAgo(dateStr: string) {
  const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function HRTasksPage() {
  const { user } = useAuth();
  const isManager = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";

  const [tasks, setTasks] = useState<HRTask[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING" | "IN_PROGRESS" | "DONE">("ALL");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "NEW_HIRE" | "RESIGNATION">("ALL");
  const [deptFilter, setDeptFilter] = useState<number | "">("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingNotes, setEditingNotes] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(null), 3000); }

  const loadTasks = useCallback(async () => {
    setLoading(true);
    const base = import.meta.env.BASE_URL;
    const params = new URLSearchParams();
    if (deptFilter) params.set("departmentId", String(deptFilter));
    try {
      const [tRes, dRes] = await Promise.all([
        fetch(`${base}api/hr/tasks?${params}`, { credentials: "include" }),
        fetch(`${base}api/departments`, { credentials: "include" }),
      ]);
      if (tRes.ok) setTasks(await tRes.json());
      if (dRes.ok) setDepartments(await dRes.json());
    } finally { setLoading(false); }
  }, [deptFilter]);

  useEffect(() => { loadTasks(); }, [loadTasks]);

  async function updateTask(id: number, status: string, notes?: string) {
    const base = import.meta.env.BASE_URL;
    const body: Record<string, string> = { status };
    if (notes !== undefined) body["notes"] = notes;
    const res = await fetch(`${base}api/hr/tasks/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      credentials: "include", body: JSON.stringify(body),
    });
    if (res.ok) {
      setTasks(prev => prev.map(t => t.id === id ? { ...t, status: status as HRTask["status"], notes: notes ?? t.notes } : t));
      setEditingId(null);
      showToast("✅ Task updated");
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

  const filtered = tasks.filter(t => {
    if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
    if (typeFilter !== "ALL" && t.task_type !== typeFilter) return false;
    return true;
  });

  const pendingCount = tasks.filter(t => t.status === "PENDING").length;
  const inProgressCount = tasks.filter(t => t.status === "IN_PROGRESS").length;
  const doneCount = tasks.filter(t => t.status === "DONE").length;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground">✅ HR Tasks</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Track new hire onboarding and resignation offboarding actions
          </p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-3 gap-4">
        <button onClick={() => setStatusFilter(s => s === "PENDING" ? "ALL" : "PENDING")}
          className={cn("roblox-card p-4 text-center cursor-pointer transition-all", statusFilter === "PENDING" && "border-amber-500/40")}>
          <Clock size={20} className="text-amber-400 mx-auto mb-1" />
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1">Pending</p>
          <p className="text-3xl font-black text-amber-400">{pendingCount}</p>
        </button>
        <button onClick={() => setStatusFilter(s => s === "IN_PROGRESS" ? "ALL" : "IN_PROGRESS")}
          className={cn("roblox-card p-4 text-center cursor-pointer transition-all", statusFilter === "IN_PROGRESS" && "border-blue-500/40")}>
          <Hourglass size={20} className="text-blue-400 mx-auto mb-1" />
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1">In Progress</p>
          <p className="text-3xl font-black text-blue-400">{inProgressCount}</p>
        </button>
        <button onClick={() => setStatusFilter(s => s === "DONE" ? "ALL" : "DONE")}
          className={cn("roblox-card p-4 text-center cursor-pointer transition-all", statusFilter === "DONE" && "border-emerald-500/40")}>
          <CheckSquare size={20} className="text-emerald-400 mx-auto mb-1" />
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1">Done</p>
          <p className="text-3xl font-black text-emerald-400">{doneCount}</p>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <Filter size={14} className="text-muted-foreground" />
        <select className="rpg-input w-auto text-sm" value={typeFilter} onChange={e => setTypeFilter(e.target.value as any)}>
          <option value="ALL">All Types</option>
          <option value="NEW_HIRE">🟢 New Hires</option>
          <option value="RESIGNATION">🔴 Resignations</option>
        </select>
        <select className="rpg-input w-auto text-sm" value={statusFilter} onChange={e => setStatusFilter(e.target.value as any)}>
          <option value="ALL">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="DONE">Done</option>
        </select>
        <select className="rpg-input w-auto text-sm" value={deptFilter} onChange={e => setDeptFilter(Number(e.target.value) || "")}>
          <option value="">All Departments</option>
          {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {(statusFilter !== "ALL" || typeFilter !== "ALL" || deptFilter !== "") && (
          <button onClick={() => { setStatusFilter("ALL"); setTypeFilter("ALL"); setDeptFilter(""); }}
            className="text-xs text-muted-foreground hover:text-foreground underline">
            Clear filters
          </button>
        )}
        <span className="ml-auto text-xs text-muted-foreground font-bold">{filtered.length} task{filtered.length !== 1 ? "s" : ""}</span>
      </div>

      {/* Task List */}
      {loading ? (
        <div className="flex justify-center py-20">
          <div className="text-4xl animate-bounce">📋</div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="roblox-card p-12 text-center text-muted-foreground">
          <p className="text-4xl mb-3">{tasks.length === 0 ? "📝" : "🔍"}</p>
          <p className="font-black text-lg">{tasks.length === 0 ? "No HR tasks yet" : "No tasks match your filter"}</p>
          <p className="text-sm mt-2">
            {tasks.length === 0
              ? "Register a new hire or resignation in the Dept Analytics page to create tasks automatically."
              : "Try adjusting the filters above."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <AnimatePresence mode="popLayout">
            {filtered.map(task => (
              <motion.div key={task.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="roblox-card p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0",
                    task.task_type === "NEW_HIRE" ? "bg-emerald-600" : "bg-red-600")}>
                    {task.task_type === "NEW_HIRE" ? <UserPlus size={18} /> : <UserMinus size={18} />}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-black text-foreground">{task.employee_name}</p>
                      <span className={cn("text-[10px] px-2 py-0.5 rounded border font-bold", STATUS_STYLES[task.status])}>
                        {task.status.replace("_", " ")}
                      </span>
                      <span className={cn("text-[10px] px-2 py-0.5 rounded border font-bold",
                        task.task_type === "NEW_HIRE"
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                          : "bg-red-500/10 text-red-400 border-red-500/25")}>
                        {task.task_type === "NEW_HIRE" ? "New Hire" : "Resignation"}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
                      {task.department_name && <span className="text-xs text-muted-foreground">🏢 {task.department_name}</span>}
                      {task.client_name && <span className="text-xs text-muted-foreground">👔 {task.client_name}</span>}
                      {task.event_date && <span className="text-xs text-muted-foreground">📅 {task.event_date}</span>}
                      <span className="text-xs text-muted-foreground">⏰ {timeAgo(task.created_at)}</span>
                    </div>
                    {task.notes && (
                      <p className="text-xs text-muted-foreground mt-1.5 italic bg-white/[0.02] border border-white/[0.04] rounded-lg px-2 py-1">
                        "{task.notes}"
                      </p>
                    )}
                  </div>

                  <div className="flex gap-1.5 shrink-0 flex-wrap justify-end">
                    {task.status === "PENDING" && (
                      <button onClick={() => updateTask(task.id, "IN_PROGRESS")}
                        className="text-xs px-3 py-1 rounded-lg border border-blue-500/30 text-blue-400 hover:bg-blue-500/10 font-bold transition-colors">
                        Start
                      </button>
                    )}
                    {task.status === "IN_PROGRESS" && (
                      <button onClick={() => updateTask(task.id, "DONE")}
                        className="text-xs px-3 py-1 rounded-lg border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10 font-bold transition-colors">
                        ✓ Done
                      </button>
                    )}
                    {task.status === "PENDING" && (
                      <button onClick={() => updateTask(task.id, "DONE")}
                        className="text-xs px-3 py-1 rounded-lg border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10 font-bold transition-colors">
                        ✓ Done
                      </button>
                    )}
                    {task.status === "DONE" && (
                      <button onClick={() => updateTask(task.id, "PENDING")}
                        className="text-xs px-3 py-1 rounded-lg border border-amber-500/30 text-amber-400 hover:bg-amber-500/10 font-bold transition-colors">
                        Reopen
                      </button>
                    )}
                    <button onClick={() => { setEditingId(editingId === task.id ? null : task.id); setEditingNotes(task.notes || ""); }}
                      className="text-xs px-3 py-1 rounded-lg border border-white/10 text-muted-foreground hover:text-foreground font-bold transition-colors">
                      {editingId === task.id ? "Cancel" : "Note"}
                    </button>
                  </div>
                </div>

                {editingId === task.id && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}
                    className="flex gap-2 pt-1 border-t border-white/[0.04]">
                    <input className="rpg-input flex-1 text-sm" placeholder="Add notes or context..."
                      value={editingNotes} onChange={e => setEditingNotes(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") updateTask(task.id, task.status, editingNotes); }} />
                    <button onClick={() => updateTask(task.id, task.status, editingNotes)}
                      className="roblox-btn roblox-btn-green text-sm px-4">Save</button>
                  </motion.div>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      <AnimatePresence>
        {toast && (
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 px-6 py-3 rounded-2xl font-bold text-sm shadow-xl z-50 bg-emerald-600 text-white">
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
