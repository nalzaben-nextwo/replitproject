import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell,
} from "recharts";
import { ChevronLeft, ChevronRight, X, UserPlus, UserMinus, TrendingUp, Users, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────
interface HireDetail {
  id: number;
  username: string;
  email: string;
  departmentId: number | null;
  workStartDate: string | null;
  clientName: string | null;
  employmentStatus: string;
}

interface ResignDetail {
  id: number;
  username: string;
  email: string;
  departmentId: number | null;
  resignedAt: string | null;
  clientName: string | null;
}

interface HistoryEntry { month: string; hires: number; resignations: number; }
interface ClientEntry  { client: string; count: number; }

interface HRMetrics {
  month: string;
  newHiresCount: number;
  resignationsCount: number;
  totalActive: number;
  turnoverRate: number;
  hiresByClient: ClientEntry[];
  history: HistoryEntry[];
  newHireDetails: HireDetail[];
  resignationDetails: ResignDetail[];
}

interface Employee { id: number; username: string; email: string; role: string; workStartDate?: string | null; clientName?: string | null; employmentStatus?: string; }

// ─── Colours ──────────────────────────────────────────────────────────────────
const CLIENT_COLORS = ["#6366f1","#10b981","#f59e0b","#ef4444","#8b5cf6","#3b82f6","#ec4899","#14b8a6"];

// ─── Helpers ──────────────────────────────────────────────────────────────────
function monthLabel(ym: string) {
  const [y, m] = ym.split("-");
  return new Date(Number(y), Number(m) - 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}
function prevMonth(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function nextMonth(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// ─── Stat Card ────────────────────────────────────────────────────────────────
function StatCard({ icon, label, value, sub, color }: { icon: React.ReactNode; label: string; value: string | number; sub?: string; color: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="roblox-card p-5 flex items-center gap-4"
    >
      <div className={cn("w-12 h-12 rounded-2xl flex items-center justify-center shrink-0", color)}>
        {icon}
      </div>
      <div>
        <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="text-3xl font-black text-foreground tabular-nums">{value}</p>
        {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
      </div>
    </motion.div>
  );
}

// ─── HR Action Modal ──────────────────────────────────────────────────────────
function HRActionModal({ mode, employees, onClose, onSaved }: {
  mode: "hire" | "resign";
  employees: Employee[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [userId, setUserId]       = useState<number | "">("");
  const [date, setDate]           = useState(new Date().toISOString().slice(0, 10));
  const [client, setClient]       = useState("");
  const [error, setError]         = useState("");
  const [busy, setBusy]           = useState(false);

  async function submit() {
    if (!userId) return setError("Select an employee");
    if (!date)   return setError("Date is required");
    setBusy(true);
    setError("");
    try {
      const body = mode === "hire"
        ? { workStartDate: date, clientName: client || null, employmentStatus: "ACTIVE" }
        : { resignedAt: date, clientName: client || null, employmentStatus: "RESIGNED" };
      const res = await fetch(`${import.meta.env.BASE_URL}api/hr/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed");
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  const isHire = mode === "hire";
  const eligibleEmployees = isHire
    ? employees.filter(e => e.employmentStatus !== "RESIGNED")
    : employees.filter(e => e.employmentStatus !== "RESIGNED");

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-md z-10 overflow-hidden" initial={{ scale: 0.9, y: 16 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 16 }}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="font-black text-lg text-foreground flex items-center gap-2">
            {isHire ? <><UserPlus size={18} className="text-emerald-400" /> Register New Hire</> : <><UserMinus size={18} className="text-red-400" /> Register Resignation</>}
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Employee *</label>
            <select className="rpg-input" value={userId} onChange={e => setUserId(Number(e.target.value) || "")}>
              <option value="">— Select Employee —</option>
              {eligibleEmployees.map(e => <option key={e.id} value={e.id}>{e.username} ({e.email})</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">
              {isHire ? "Start Date *" : "Resignation Date *"}
            </label>
            <input type="date" className="rpg-input" value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Client / Project (optional)</label>
            <input className="rpg-input" placeholder={isHire ? "e.g. Acme Corp" : "e.g. TechStart"} value={client} onChange={e => setClient(e.target.value)} />
          </div>
          {error && <p className="text-destructive text-sm font-bold">{error}</p>}
          <button onClick={submit} disabled={busy} className={cn("roblox-btn w-full", isHire ? "roblox-btn-green" : "roblox-btn-red")}>
            {busy ? "Saving…" : isHire ? "✅ Register Hire" : "📋 Register Resignation"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export function HRDashboardPage() {
  const { user } = useAuth();
  const isManager = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";

  const [month, setMonth]           = useState(currentMonth());
  const [metrics, setMetrics]       = useState<HRMetrics | null>(null);
  const [employees, setEmployees]   = useState<Employee[]>([]);
  const [loading, setLoading]       = useState(true);
  const [actionModal, setActionModal] = useState<"hire" | "resign" | null>(null);
  const [toast, setToast]           = useState<string | null>(null);

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(null), 3000); }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, uRes] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}api/hr/metrics?month=${month}`, { credentials: "include" }),
        fetch(`${import.meta.env.BASE_URL}api/users`, { credentials: "include" }),
      ]);
      if (mRes.ok) setMetrics(await mRes.json());
      if (uRes.ok) setEmployees(await uRes.json());
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => { load(); }, [load]);

  if (!isManager) {
    return (
      <div className="roblox-card p-12 text-center text-muted-foreground">
        <div className="text-5xl mb-3">🔒</div>
        <p className="font-black">Manager access required</p>
      </div>
    );
  }

  const isCurrentMonth = month === currentMonth();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground">📊 HR Analytics</h1>
          <p className="text-muted-foreground text-sm mt-1">Track headcount, hires, resignations and turnover</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setActionModal("hire")} className="roblox-btn roblox-btn-green flex items-center gap-2 text-sm">
            <UserPlus size={15} /> New Hire
          </button>
          <button onClick={() => setActionModal("resign")} className="roblox-btn roblox-btn-ghost flex items-center gap-2 text-sm text-red-400 border-red-500/30 hover:bg-red-500/10">
            <UserMinus size={15} /> Resignation
          </button>
        </div>
      </div>

      {/* Month Selector */}
      <div className="flex items-center gap-4">
        <button onClick={() => setMonth(prevMonth(month))} className="roblox-btn roblox-btn-ghost p-2"><ChevronLeft size={18} /></button>
        <span className="font-black text-lg text-foreground min-w-[200px] text-center">{monthLabel(month)}</span>
        <button onClick={() => setMonth(nextMonth(month))} disabled={isCurrentMonth} className="roblox-btn roblox-btn-ghost p-2 disabled:opacity-30"><ChevronRight size={18} /></button>
        {!isCurrentMonth && (
          <button onClick={() => setMonth(currentMonth())} className="roblox-btn roblox-btn-ghost text-xs flex items-center gap-1 text-primary">
            <RefreshCw size={13} /> Today
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><div className="text-4xl animate-bounce">📊</div></div>
      ) : metrics ? (
        <>
          {/* Stats row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              icon={<UserPlus size={22} className="text-white" />}
              label="New Hires"
              value={metrics.newHiresCount}
              sub={monthLabel(month)}
              color="bg-emerald-600"
            />
            <StatCard
              icon={<UserMinus size={22} className="text-white" />}
              label="Resignations"
              value={metrics.resignationsCount}
              sub={monthLabel(month)}
              color="bg-red-600"
            />
            <StatCard
              icon={<Users size={22} className="text-white" />}
              label="Active Headcount"
              value={metrics.totalActive}
              sub="Current"
              color="bg-primary"
            />
            <StatCard
              icon={<TrendingUp size={22} className="text-white" />}
              label="Turnover Rate"
              value={`${metrics.turnoverRate}%`}
              sub="This month"
              color={metrics.turnoverRate > 10 ? "bg-red-600" : metrics.turnoverRate > 5 ? "bg-amber-600" : "bg-emerald-600"}
            />
          </div>

          {/* Charts row */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* 6-month trend */}
            <div className="roblox-card p-5">
              <h2 className="font-black text-base text-foreground mb-4">📈 6-Month Trend</h2>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={metrics.history} barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#888" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#888" }} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{ background: "#1a1a2e", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
                    cursor={{ fill: "rgba(255,255,255,0.03)" }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="hires" name="New Hires" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="resignations" name="Resignations" fill="#ef4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Hires by client */}
            <div className="roblox-card p-5">
              <h2 className="font-black text-base text-foreground mb-4">🏢 New Hires by Client</h2>
              {metrics.hiresByClient.length === 0 ? (
                <div className="flex items-center justify-center h-[220px] text-muted-foreground text-sm">
                  No hires recorded for this month
                </div>
              ) : (
                <div className="flex gap-4 items-center">
                  <ResponsiveContainer width="55%" height={220}>
                    <PieChart>
                      <Pie
                        data={metrics.hiresByClient}
                        dataKey="count"
                        nameKey="client"
                        cx="50%"
                        cy="50%"
                        outerRadius={90}
                        label={({ name, percent }) => `${(percent * 100).toFixed(0)}%`}
                        labelLine={false}
                      >
                        {metrics.hiresByClient.map((_, i) => (
                          <Cell key={i} fill={CLIENT_COLORS[i % CLIENT_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{ background: "#1a1a2e", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="flex-1 space-y-2">
                    {metrics.hiresByClient.map((c, i) => (
                      <div key={c.client} className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full shrink-0" style={{ background: CLIENT_COLORS[i % CLIENT_COLORS.length] }} />
                        <span className="text-xs text-foreground font-bold truncate">{c.client}</span>
                        <span className="text-xs font-black text-muted-foreground ml-auto">{c.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Detail tables */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* New hires list */}
            <div className="roblox-card p-5">
              <h2 className="font-black text-base text-foreground mb-3 flex items-center gap-2">
                <UserPlus size={16} className="text-emerald-400" />
                New Hires — {monthLabel(month)}
                <span className="ml-auto text-xs font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 px-2 py-0.5 rounded-full">
                  {metrics.newHiresCount}
                </span>
              </h2>
              {metrics.newHireDetails.length === 0 ? (
                <p className="text-muted-foreground text-sm text-center py-6">No new hires this month</p>
              ) : (
                <div className="space-y-2">
                  {metrics.newHireDetails.map(h => (
                    <div key={h.id} className="flex items-center gap-3 py-2 border-b border-border last:border-0">
                      <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center text-white font-black text-sm shrink-0">
                        {h.username[0].toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-foreground truncate">{h.username}</p>
                        <p className="text-xs text-muted-foreground truncate">{h.email}</p>
                      </div>
                      <div className="text-right shrink-0">
                        {h.clientName && <p className="text-xs font-black text-primary">{h.clientName}</p>}
                        <p className="text-[10px] text-muted-foreground">{h.workStartDate}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Resignations list */}
            <div className="roblox-card p-5">
              <h2 className="font-black text-base text-foreground mb-3 flex items-center gap-2">
                <UserMinus size={16} className="text-red-400" />
                Resignations — {monthLabel(month)}
                <span className="ml-auto text-xs font-black bg-red-500/15 text-red-400 border border-red-500/25 px-2 py-0.5 rounded-full">
                  {metrics.resignationsCount}
                </span>
              </h2>
              {metrics.resignationDetails.length === 0 ? (
                <p className="text-muted-foreground text-sm text-center py-6">No resignations this month</p>
              ) : (
                <div className="space-y-2">
                  {metrics.resignationDetails.map(r => (
                    <div key={r.id} className="flex items-center gap-3 py-2 border-b border-border last:border-0">
                      <div className="w-8 h-8 rounded-xl bg-red-600 flex items-center justify-center text-white font-black text-sm shrink-0">
                        {r.username[0].toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-foreground truncate">{r.username}</p>
                        <p className="text-xs text-muted-foreground truncate">{r.email}</p>
                      </div>
                      <div className="text-right shrink-0">
                        {r.clientName && <p className="text-xs font-black text-muted-foreground">{r.clientName}</p>}
                        <p className="text-[10px] text-muted-foreground">{r.resignedAt}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Turnover explanation */}
          <div className="roblox-card p-4 flex items-start gap-3 border-primary/20">
            <TrendingUp size={20} className="text-primary mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-black text-foreground">Turnover Rate Formula</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Turnover Rate = (Resignations ÷ Average Headcount) × 100
                <span className="mx-2">→</span>
                {metrics.resignationsCount} ÷ {((metrics.totalActive + metrics.resignationsCount + metrics.totalActive) / 2).toFixed(1)} × 100 = <span className={cn("font-black", metrics.turnoverRate > 10 ? "text-red-400" : metrics.turnoverRate > 5 ? "text-amber-400" : "text-emerald-400")}>{metrics.turnoverRate}%</span>
              </p>
              <p className="text-[10px] text-muted-foreground/70 mt-1">
                Benchmark: &lt;5% = Healthy · 5–10% = Monitor · &gt;10% = Action needed
              </p>
            </div>
          </div>
        </>
      ) : (
        <div className="roblox-card p-12 text-center text-muted-foreground">
          <p className="font-black">Failed to load metrics</p>
        </div>
      )}

      {/* Action Modals */}
      <AnimatePresence>
        {actionModal && (
          <HRActionModal
            mode={actionModal}
            employees={employees}
            onClose={() => setActionModal(null)}
            onSaved={async () => {
              setActionModal(null);
              showToast(actionModal === "hire" ? "✅ New hire registered!" : "📋 Resignation recorded");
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
