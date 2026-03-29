import React, { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { useListObjectives, useListUsers, useListDepartments, useListDocuments, useGetRecognitionLeaderboard } from "@workspace/api-client-react";
import { RPGProgressBar } from "@/components/RPGProgressBar";
import { Loader2, TrendingUp, Shield, Users, FolderOpen, Target, BarChart3, CheckCircle, Clock, ClipboardList, ScrollText, Trophy, Cake, UserPlus, UserMinus, AlertCircle, CheckSquare, Hourglass } from "lucide-react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";

const TYPE_COLORS: Record<string, string> = {
  POLICY: "bg-primary/15 text-primary border-primary/20",
  PROCEDURE: "bg-accent/15 text-accent border-accent/20",
  GUIDE: "bg-emerald-500/15 text-emerald-400 border-emerald-500/20",
  KPI: "bg-blue-500/15 text-blue-400 border-blue-500/20",
  OKR: "bg-purple-500/15 text-purple-400 border-purple-500/20",
};

const STATUS_STYLES: Record<string, string> = {
  PENDING: "bg-amber-500/10 text-amber-400 border-amber-500/25",
  IN_PROGRESS: "bg-blue-500/10 text-blue-400 border-blue-500/25",
  DONE: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25",
};

interface DeptSummaryItem {
  department: { id: number; name: string };
  newHires: number;
  resignations: number;
  totalActive: number;
  pendingHireTasks: number;
  pendingResignTasks: number;
}

interface HRTask {
  id: number;
  task_type: "NEW_HIRE" | "RESIGNATION";
  employee_name: string;
  department_name: string | null;
  client_name: string | null;
  event_date: string | null;
  status: "PENDING" | "IN_PROGRESS" | "DONE";
  notes: string | null;
  created_at: string;
}

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function AdminDashboard() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const deptFilter = !isAdmin && user?.departmentId ? user.departmentId : undefined;

  const { data: objectives, isLoading: objLoading } = useListObjectives({ departmentId: deptFilter });
  const { data: allUsers } = useListUsers({ departmentId: deptFilter });
  const { data: departments } = useListDepartments();
  const { data: documents } = useListDocuments({ departmentId: deptFilter });
  const { data: leaderboard } = useGetRecognitionLeaderboard();

  const [deptSummary, setDeptSummary] = useState<DeptSummaryItem[]>([]);
  const [hrTasks, setHrTasks] = useState<HRTask[]>([]);
  const [hrTasksLoading, setHrTasksLoading] = useState(true);

  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    const month = currentMonth();
    Promise.all([
      fetch(`${base}api/hr/dept-summary?month=${month}`, { credentials: "include" }),
      fetch(`${base}api/hr/tasks`, { credentials: "include" }),
    ]).then(async ([dRes, tRes]) => {
      if (dRes.ok) { const d = await dRes.json(); setDeptSummary(d.departments ?? []); }
      if (tRes.ok) setHrTasks(await tRes.json());
    }).finally(() => setHrTasksLoading(false));
  }, []);

  async function updateTaskStatus(id: number, status: string) {
    const base = import.meta.env.BASE_URL;
    const res = await fetch(`${base}api/hr/tasks/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      credentials: "include", body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setHrTasks(prev => prev.map(t => t.id === id ? { ...t, status: status as HRTask["status"] } : t));
    }
  }

  if (objLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }

  const kpis = objectives?.filter(o => o.type === "KPI") || [];
  const okrs = objectives?.filter(o => o.type === "OKR") || [];
  const completedCount = objectives?.filter(o => o.currentValue >= o.targetValue).length || 0;
  const totalCount = objectives?.length || 0;
  const completionRate = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const allDocs = documents || [];
  const approvedDocs = allDocs.filter(d => d.status === "APPROVED");
  const draftDocs = allDocs.filter(d => d.status === "DRAFT");
  const docByType: Record<string, number> = {};
  allDocs.forEach(d => { docByType[d.type] = (docByType[d.type] || 0) + 1; });
  const maxDocCount = Math.max(...Object.values(docByType), 1);
  const recentDocs = [...allDocs].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 5);

  const today = new Date();
  const todayMMDD = `${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const upcomingBirthdays = (allUsers || []).filter(u => {
    if (!u.birthday) return false;
    const [mm, dd] = u.birthday.split('-').map(Number);
    const bday = new Date(today.getFullYear(), mm - 1, dd);
    if (bday < today) bday.setFullYear(today.getFullYear() + 1);
    const diff = Math.ceil((bday.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return diff <= 14;
  }).sort((a, b) => {
    const [amm, add] = (a.birthday || '').split('-').map(Number);
    const [bmm, bdd] = (b.birthday || '').split('-').map(Number);
    const ad = new Date(today.getFullYear(), amm - 1, add);
    const bd = new Date(today.getFullYear(), bmm - 1, bdd);
    if (ad < today) ad.setFullYear(today.getFullYear() + 1);
    if (bd < today) bd.setFullYear(today.getFullYear() + 1);
    return ad.getTime() - bd.getTime();
  });

  const pendingTasks = hrTasks.filter(t => t.status !== "DONE");
  const totalNewHires = deptSummary.reduce((s, d) => s + d.newHires, 0);
  const totalResigns = deptSummary.reduce((s, d) => s + d.resignations, 0);

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">

      <div className="rpg-panel p-8 relative overflow-hidden bg-gradient-to-br from-card to-background">
        <div className="absolute right-0 top-0 opacity-[0.04] pointer-events-none scale-150 -translate-y-1/4 translate-x-1/4">
          <BarChart3 size={400} />
        </div>
        <div className="relative z-10">
          <h1 className="text-4xl font-display text-white mb-2">
            Welcome, <span className="text-primary">{user?.username}</span>
          </h1>
          <p className="text-muted-foreground flex items-center gap-2 font-semibold tracking-wide uppercase text-sm">
            <Shield className="text-primary w-4 h-4" />
            {isAdmin ? "Super Admin" : "Manager"} &mdash; {user?.role.replace("_", " ")}
          </p>
          <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Active Objectives</p>
              <p className="text-3xl font-display text-accent">{totalCount}</p>
            </div>
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Completed</p>
              <p className="text-3xl font-display text-primary">{completedCount}</p>
            </div>
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Team Members</p>
              <p className="text-3xl font-display text-white">{allUsers?.length || 0}</p>
            </div>
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Success Rate</p>
              <p className="text-3xl font-display text-primary">{completionRate}%</p>
            </div>
          </div>
        </div>
      </div>

      {/* ── All Departments HR Overview ── */}
      <div className="rpg-panel p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-lg font-display text-white flex items-center gap-2">
            <Users size={18} className="text-primary" /> All Departments — This Month
          </h2>
          <div className="flex gap-4 text-xs font-bold">
            <span className="flex items-center gap-1 text-emerald-400"><UserPlus size={13} /> {totalNewHires} New Hires</span>
            <span className="flex items-center gap-1 text-red-400"><UserMinus size={13} /> {totalResigns} Resignations</span>
          </div>
        </div>
        {deptSummary.length === 0 ? (
          <p className="text-muted-foreground text-sm">No department data yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {deptSummary.map(item => (
              <div key={item.department.id} className="bg-black/20 border border-white/[0.06] rounded-xl p-4 space-y-2">
                <p className="text-sm font-bold text-foreground truncate">{item.department.name}</p>
                <div className="grid grid-cols-3 gap-1 text-center">
                  <div>
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Active</p>
                    <p className="text-lg font-display text-white">{item.totalActive}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-emerald-400 uppercase tracking-wide">Hires</p>
                    <p className="text-lg font-display text-emerald-400">{item.newHires}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-red-400 uppercase tracking-wide">Exits</p>
                    <p className="text-lg font-display text-red-400">{item.resignations}</p>
                  </div>
                </div>
                {(item.pendingHireTasks + item.pendingResignTasks) > 0 && (
                  <p className="text-[10px] text-amber-400 font-bold flex items-center gap-1">
                    <AlertCircle size={10} />
                    {item.pendingHireTasks + item.pendingResignTasks} pending task{(item.pendingHireTasks + item.pendingResignTasks) !== 1 ? "s" : ""}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Pending HR Tasks ── */}
      <div className="rpg-panel p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-lg font-display text-white flex items-center gap-2">
            <ClipboardList size={18} className="text-amber-400" /> Pending HR Actions
            {pendingTasks.length > 0 && (
              <span className="ml-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/25">{pendingTasks.length}</span>
            )}
          </h2>
          <Link href="/hr-dashboard" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-semibold">
            HR Dashboard →
          </Link>
        </div>

        {hrTasksLoading ? (
          <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : pendingTasks.length === 0 ? (
          <p className="text-muted-foreground text-sm">No pending HR actions. All clear! 🎉</p>
        ) : (
          <div className="space-y-2">
            {pendingTasks.slice(0, 8).map(task => (
              <div key={task.id} className="flex items-center gap-3 p-3 rounded-xl bg-black/20 border border-white/[0.04]">
                <span className="text-lg">{task.task_type === "NEW_HIRE" ? "👤" : "📋"}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground">{task.employee_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {task.task_type === "NEW_HIRE" ? "New Hire" : "Resignation"}
                    {task.department_name ? ` · ${task.department_name}` : ""}
                    {task.event_date ? ` · ${task.event_date}` : ""}
                  </p>
                </div>
                <span className={cn("text-[10px] px-2 py-0.5 rounded border font-bold", STATUS_STYLES[task.status])}>
                  {task.status.replace("_", " ")}
                </span>
                <div className="flex gap-1">
                  {task.status === "PENDING" && (
                    <button onClick={() => updateTaskStatus(task.id, "IN_PROGRESS")}
                      className="text-[10px] px-2 py-0.5 rounded border border-blue-500/30 text-blue-400 hover:bg-blue-500/10 font-bold">
                      Start
                    </button>
                  )}
                  {task.status !== "DONE" && (
                    <button onClick={() => updateTaskStatus(task.id, "DONE")}
                      className="text-[10px] px-2 py-0.5 rounded border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10 font-bold">
                      Done
                    </button>
                  )}
                </div>
              </div>
            ))}
            {pendingTasks.length > 8 && (
              <Link href="/hr-dashboard" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-semibold block text-center pt-1">
                View all {pendingTasks.length} tasks →
              </Link>
            )}
          </div>
        )}
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        <Link href="/objectives" className="rpg-panel p-6 group hover:border-primary/30 transition-all cursor-pointer">
          <div className="flex items-center gap-3 mb-4">
            <Target className="text-primary w-6 h-6" />
            <h3 className="font-display text-lg text-white">Objectives</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">Manage KPIs and OKRs</p>
          <RPGProgressBar current={completedCount} target={Math.max(totalCount, 1)} type="xp" showConfettiOnComplete={false} />
        </Link>

        <Link href="/users" className="rpg-panel p-6 group hover:border-primary/30 transition-all cursor-pointer">
          <div className="flex items-center gap-3 mb-4">
            <Users className="text-primary w-6 h-6" />
            <h3 className="font-display text-lg text-white">Team Members</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">View and manage users</p>
          <p className="text-2xl font-display text-primary">{allUsers?.length || 0} <span className="text-sm text-muted-foreground">members</span></p>
        </Link>

        <Link href="/documents" className="rpg-panel p-6 group hover:border-primary/30 transition-all cursor-pointer">
          <div className="flex items-center gap-3 mb-4">
            <FolderOpen className="text-primary w-6 h-6" />
            <h3 className="font-display text-lg text-white">Documents</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">Policies & procedures</p>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5">
              <CheckCircle size={14} className="text-emerald-400" />
              <span className="text-sm text-emerald-400 font-semibold">{approvedDocs.length} approved</span>
            </div>
            {draftDocs.length > 0 && (
              <div className="flex items-center gap-1.5">
                <Clock size={14} className="text-amber-400" />
                <span className="text-sm text-amber-400 font-semibold">{draftDocs.length} pending</span>
              </div>
            )}
          </div>
        </Link>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="rpg-panel p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-display text-white flex items-center gap-2">
              <ClipboardList size={18} className="text-primary" /> Document Breakdown
            </h2>
            <span className="text-2xl font-display text-primary">{allDocs.length}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-3 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Approved</p>
              <p className="text-2xl font-display text-emerald-400">{approvedDocs.length}</p>
            </div>
            <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-3 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Pending Review</p>
              <p className="text-2xl font-display text-amber-400">{draftDocs.length}</p>
            </div>
          </div>
          <div className="space-y-3">
            {Object.entries(docByType).sort((a, b) => b[1] - a[1]).map(([type, count]) => (
              <div key={type}>
                <div className="flex items-center justify-between mb-1">
                  <span className={cn("text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold", TYPE_COLORS[type] || "bg-white/5 text-muted-foreground border-white/10")}>
                    {type}
                  </span>
                  <span className="text-sm font-semibold text-foreground">{count}</span>
                </div>
                <div className="h-1.5 bg-black/30 rounded-full overflow-hidden">
                  <div className="h-full rounded-full bg-primary/60 transition-all duration-1000" style={{ width: `${(count / maxDocCount) * 100}%` }} />
                </div>
              </div>
            ))}
            {Object.keys(docByType).length === 0 && <p className="text-muted-foreground text-sm">No documents yet.</p>}
          </div>
        </div>

        <div className="rpg-panel p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-display text-white flex items-center gap-2">
              <ScrollText size={18} className="text-accent" /> Recent Documents
            </h2>
            <Link href="/documents" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-semibold">
              View all →
            </Link>
          </div>
          {recentDocs.length === 0 ? (
            <p className="text-muted-foreground text-sm">No documents yet.</p>
          ) : (
            <div className="space-y-3">
              {recentDocs.map(doc => (
                <div key={doc.id} className="flex items-start gap-3 p-3 rounded-xl bg-black/20 border border-white/[0.04] hover:border-primary/10 transition-colors">
                  <span className={cn("text-[10px] uppercase tracking-widest px-1.5 py-0.5 rounded border font-semibold shrink-0 mt-0.5", TYPE_COLORS[doc.type] || "bg-white/5 text-muted-foreground border-white/10")}>
                    {doc.type}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">{doc.title}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {doc.status === "APPROVED"
                        ? <span className="text-emerald-400">✓ Approved</span>
                        : <span className="text-amber-400">⏳ Pending</span>
                      }
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="rpg-panel p-6 space-y-4">
          <h2 className="text-lg font-display text-white flex items-center gap-2">
            <Cake size={18} className="text-pink-400" /> Upcoming Birthdays
          </h2>
          {upcomingBirthdays.length === 0 ? (
            <p className="text-muted-foreground text-sm">No birthdays in the next 14 days.</p>
          ) : (
            <div className="space-y-2">
              {upcomingBirthdays.map(u => {
                const isToday = u.birthday === todayMMDD;
                return (
                  <div key={u.id} className={cn("flex items-center gap-3 p-3 rounded-xl border", isToday ? "bg-pink-500/10 border-pink-500/25" : "bg-black/20 border-white/[0.04]")}>
                    <span className="text-xl">{u.avatarEmoji}</span>
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-foreground">{u.username}</p>
                      <p className="text-xs text-muted-foreground">{u.birthday}</p>
                    </div>
                    {isToday && <span className="text-lg">🎂</span>}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rpg-panel p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-display text-white flex items-center gap-2">
              <Trophy size={18} className="text-yellow-400" /> Recognition Leaders
            </h2>
            <Link href="/leaderboard" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-semibold">
              Full Board →
            </Link>
          </div>
          {!leaderboard || leaderboard.length === 0 ? (
            <p className="text-muted-foreground text-sm">No recognitions yet.</p>
          ) : (
            <div className="space-y-2">
              {leaderboard.slice(0, 5).map(entry => (
                <div key={entry.id} className="flex items-center gap-3 p-3 rounded-xl bg-black/20 border border-white/[0.04]">
                  <span className="text-xs font-mono font-bold text-muted-foreground w-5 text-center">
                    {entry.rank <= 3 ? ["🥇","🥈","🥉"][entry.rank-1] : entry.rank}
                  </span>
                  <span className="text-lg">{entry.avatarEmoji}</span>
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-foreground">{entry.username}</p>
                    <p className="text-xs text-muted-foreground">{entry.recognitionsReceived} recognitions</p>
                  </div>
                  <span className="text-xs font-mono font-bold text-amber-400">{entry.recognitionPoints} pts</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/[0.06] pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-primary" /> KPIs
          </h2>
          {kpis.length === 0 ? (
            <p className="text-muted-foreground text-sm">No KPIs tracked currently.</p>
          ) : (
            <div className="space-y-6 bg-black/15 p-6 rounded-xl border border-white/[0.04]">
              {kpis.slice(0, 5).map(kpi => (
                <div key={kpi.id}>
                  <RPGProgressBar current={kpi.currentValue} target={kpi.targetValue} label={kpi.title} type="health" showConfettiOnComplete={false} />
                </div>
              ))}
              {kpis.length > 5 && (
                <Link href="/objectives" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-semibold">
                  View all {kpis.length} KPIs →
                </Link>
              )}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/[0.06] pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent" /> OKRs
          </h2>
          {okrs.length === 0 ? (
            <p className="text-muted-foreground text-sm">No OKRs tracked currently.</p>
          ) : (
            <div className="space-y-6 bg-black/15 p-6 rounded-xl border border-white/[0.04]">
              {okrs.slice(0, 5).map(okr => (
                <div key={okr.id}>
                  <RPGProgressBar current={okr.currentValue} target={okr.targetValue} label={okr.title} type="xp" showConfettiOnComplete={false} />
                </div>
              ))}
              {okrs.length > 5 && (
                <Link href="/objectives" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-semibold">
                  View all {okrs.length} OKRs →
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
