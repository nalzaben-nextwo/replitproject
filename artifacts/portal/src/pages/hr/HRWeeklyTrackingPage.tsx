import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, X, ChevronDown, ChevronUp, Search, Edit2, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────
interface TrackingEntry {
  id: number;
  week_label: string;
  employee_name: string;
  role: string;
  kpi_area: string;
  kpi_template_id: number | null;
  status: "GREEN" | "AMBER" | "RED";
  risk_indicator: boolean;
  pressure_level: "LOW" | "MEDIUM" | "HIGH";
  support_needed: boolean;
  key_notes: string;
  action_plan: string;
  owner: string;
  follow_up_date: string;
  kpi_name?: string;
  task_area?: string;
  weight?: number;
  target?: string;
  measurement_method?: string;
  frequency?: string;
}

interface KpiTemplate {
  id: number;
  department: string;
  role: string;
  task_area: string;
  kpi_name: string;
}

interface UserRecord {
  id: number;
  username: string;
  email: string;
  role: string;
  departmentId: number | null;
}

interface Department {
  id: number;
  name: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function StatusBadge({ status }: { status: TrackingEntry["status"] }) {
  const s = {
    GREEN: { label: "🟢 Green", cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/25" },
    AMBER: { label: "🟡 Amber", cls: "bg-amber-500/15 text-amber-400 border-amber-500/25" },
    RED:   { label: "🔴 Red",   cls: "bg-red-500/15 text-red-400 border-red-500/25" },
  }[status];
  return <span className={cn("text-xs font-black px-2.5 py-1 rounded-full border", s.cls)}>{s.label}</span>;
}

function PressureBadge({ level }: { level: TrackingEntry["pressure_level"] }) {
  const s = {
    LOW:    { label: "Low",    cls: "bg-blue-500/15 text-blue-400 border-blue-500/25" },
    MEDIUM: { label: "Medium", cls: "bg-amber-500/15 text-amber-400 border-amber-500/25" },
    HIGH:   { label: "High",   cls: "bg-red-500/15 text-red-400 border-red-500/25" },
  }[level];
  return <span className={cn("text-[10px] font-black px-2 py-0.5 rounded-full border", s.cls)}>{s.label}</span>;
}

function BoolBadge({ value, trueLabel, falseLabel }: { value: boolean; trueLabel: string; falseLabel: string }) {
  return (
    <span className={cn("text-[10px] font-black px-2 py-0.5 rounded-full border",
      value ? "bg-red-500/10 text-red-400 border-red-500/20" : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20")}>
      {value ? trueLabel : falseLabel}
    </span>
  );
}

// ─── Entry Form Modal ─────────────────────────────────────────────────────────
function EntryModal({
  kpiTemplates, users, departments, existingEntry, onClose, onSaved, defaultWeek,
}: {
  kpiTemplates: KpiTemplate[];
  users: UserRecord[];
  departments: Department[];
  existingEntry?: TrackingEntry;
  onClose: () => void;
  onSaved: () => void;
  defaultWeek: string;
}) {
  // Derive initial department from existing entry role
  function inferDeptFromRole(role: string): number | "" {
    if (!role) return "";
    const tmpl = kpiTemplates.find(t => t.role === role);
    if (!tmpl) return "";
    const dept = departments.find(d => d.name === tmpl.department);
    return dept ? dept.id : "";
  }

  const [deptId, setDeptId] = useState<number | "">(
    existingEntry ? inferDeptFromRole(existingEntry.role) : ""
  );
  const [form, setForm] = useState({
    weekLabel:     existingEntry?.week_label ?? defaultWeek,
    employeeId:    existingEntry ? (users.find(u => u.username === existingEntry.employee_name)?.id ?? "") : "" as number | "",
    employeeName:  existingEntry?.employee_name ?? "",
    role:          existingEntry?.role ?? "",
    kpiArea:       existingEntry?.kpi_area ?? "",
    kpiTemplateId: existingEntry?.kpi_template_id ?? ("" as number | ""),
    status:        existingEntry?.status ?? "GREEN",
    riskIndicator: existingEntry?.risk_indicator ?? false,
    pressureLevel: existingEntry?.pressure_level ?? "LOW",
    supportNeeded: existingEntry?.support_needed ?? false,
    keyNotes:      existingEntry?.key_notes ?? "",
    actionPlan:    existingEntry?.action_plan ?? "",
    owner:         existingEntry?.owner ?? "",
    followUpDate:  existingEntry?.follow_up_date ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy]   = useState(false);
  const set = (k: string, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  // Employees in selected department
  const deptUsers = deptId ? users.filter(u => u.departmentId === deptId) : users;
  // Managers in selected department (for owner dropdown)
  const deptManagers = deptUsers.filter(u => u.role === "MANAGER" || u.role === "SUPER_ADMIN");
  // KPI templates for selected department
  const selectedDeptName = deptId ? departments.find(d => d.id === deptId)?.name ?? "" : "";
  const deptTemplates = selectedDeptName
    ? kpiTemplates.filter(t => t.department === selectedDeptName)
    : kpiTemplates;
  // Roles available in the selected department
  const availableRoles = Array.from(new Set(deptTemplates.map(t => t.role))).sort();
  // KPI templates for selected role
  const filteredTemplates = form.role ? deptTemplates.filter(t => t.role === form.role) : deptTemplates;

  // When department changes, reset role and auto-fill owner if only one manager
  function handleDeptChange(newDeptId: number | "") {
    setDeptId(newDeptId);
    set("role", "");
    set("kpiTemplateId", "");
    set("employeeId", "");
    set("employeeName", "");
    // Auto-fill owner with dept manager
    if (newDeptId) {
      const mgrs = users.filter(u =>
        u.departmentId === newDeptId && (u.role === "MANAGER" || u.role === "SUPER_ADMIN")
      );
      if (mgrs.length === 1) set("owner", mgrs[0].username);
      else set("owner", "");
    } else {
      set("owner", "");
    }
  }

  // When employee changes, fill employeeName
  function handleEmployeeChange(userId: number | "") {
    set("employeeId", userId);
    if (userId) {
      const u = users.find(u => u.id === userId);
      set("employeeName", u?.username ?? "");
    } else {
      set("employeeName", "");
    }
  }

  async function submit() {
    if (!form.weekLabel || !form.employeeName || !form.kpiArea) {
      return setError("Week, employee, and KPI area are required");
    }
    setBusy(true); setError("");
    try {
      const url = existingEntry
        ? `${import.meta.env.BASE_URL}api/hr/weekly-tracking/${existingEntry.id}`
        : `${import.meta.env.BASE_URL}api/hr/weekly-tracking`;
      const res = await fetch(url, {
        method: existingEntry ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ...form,
          employeeId: form.employeeId || null,
          kpiTemplateId: form.kpiTemplateId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed");
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-lg z-10 overflow-hidden max-h-[90vh] flex flex-col" initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <h2 className="font-black text-lg text-foreground">{existingEntry ? "✏️ Edit Entry" : "➕ Add Weekly Entry"}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={20} /></button>
        </div>
        <div className="p-6 space-y-3 overflow-y-auto">

          {/* Week Label */}
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Week Label *</label>
            <input className="rpg-input" placeholder="e.g. Week 1" value={form.weekLabel} onChange={e => set("weekLabel", e.target.value)} />
          </div>

          {/* Department */}
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Department</label>
            <select className="rpg-input" value={deptId} onChange={e => handleDeptChange(Number(e.target.value) || "")}>
              <option value="">— All Departments —</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>

          {/* Employee + Role */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Employee *</label>
              {deptUsers.length > 0 ? (
                <select className="rpg-input" value={form.employeeId} onChange={e => handleEmployeeChange(Number(e.target.value) || "")}>
                  <option value="">— Select —</option>
                  {deptUsers.map(u => <option key={u.id} value={u.id}>{u.username}</option>)}
                </select>
              ) : (
                <input className="rpg-input" placeholder="Employee name" value={form.employeeName} onChange={e => set("employeeName", e.target.value)} />
              )}
            </div>
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Role</label>
              <select className="rpg-input" value={form.role} onChange={e => { set("role", e.target.value); set("kpiTemplateId", ""); }}>
                <option value="">— Select Role —</option>
                {availableRoles.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
          </div>

          {/* KPI Template + KPI Area */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Link KPI Template</label>
              <select className="rpg-input" value={form.kpiTemplateId} onChange={e => {
                const id = Number(e.target.value) || "";
                set("kpiTemplateId", id);
                if (id) {
                  const t = kpiTemplates.find(t => t.id === id);
                  if (t) set("kpiArea", t.task_area);
                }
              }}>
                <option value="">— None —</option>
                {filteredTemplates.map(t => <option key={t.id} value={t.id}>{t.task_area}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">KPI Area *</label>
              <input className="rpg-input" placeholder="e.g. Payroll Accuracy" value={form.kpiArea} onChange={e => set("kpiArea", e.target.value)} />
            </div>
          </div>

          {/* RAG Status */}
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">RAG Status *</label>
            <div className="flex gap-2">
              {(["GREEN", "AMBER", "RED"] as const).map(s => (
                <button key={s} onClick={() => set("status", s)}
                  className={cn("flex-1 py-2 rounded-xl text-xs font-black border transition-all", {
                    GREEN: form.status === "GREEN" ? "bg-emerald-500 text-white border-emerald-600" : "border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10",
                    AMBER: form.status === "AMBER" ? "bg-amber-500 text-black border-amber-600" : "border-amber-500/30 text-amber-400 hover:bg-amber-500/10",
                    RED:   form.status === "RED"   ? "bg-red-500 text-white border-red-600" : "border-red-500/30 text-red-400 hover:bg-red-500/10",
                  }[s])}>
                  {{ GREEN: "🟢 Green", AMBER: "🟡 Amber", RED: "🔴 Red" }[s]}
                </button>
              ))}
            </div>
          </div>

          {/* Indicators */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Risk Indicator</label>
              <div className="flex gap-2">
                {[true, false].map(v => (
                  <button key={String(v)} onClick={() => set("riskIndicator", v)}
                    className={cn("flex-1 py-2 rounded-xl text-xs font-black border transition-all",
                      form.riskIndicator === v ? "bg-primary text-white border-primary" : "border-border text-muted-foreground hover:bg-white/5")}>
                    {v ? "Yes" : "No"}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Pressure</label>
              <select className="rpg-input" value={form.pressureLevel} onChange={e => set("pressureLevel", e.target.value)}>
                <option>LOW</option><option>MEDIUM</option><option>HIGH</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Support Needed</label>
              <div className="flex gap-2">
                {[true, false].map(v => (
                  <button key={String(v)} onClick={() => set("supportNeeded", v)}
                    className={cn("flex-1 py-2 rounded-xl text-xs font-black border transition-all",
                      form.supportNeeded === v ? "bg-primary text-white border-primary" : "border-border text-muted-foreground hover:bg-white/5")}>
                    {v ? "Yes" : "No"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Notes + Plan */}
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Key Notes</label>
            <textarea rows={2} className="rpg-input w-full resize-none text-sm" placeholder="What happened this week?" value={form.keyNotes} onChange={e => set("keyNotes", e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Action Plan</label>
            <textarea rows={2} className="rpg-input w-full resize-none text-sm" placeholder="What action is being taken?" value={form.actionPlan} onChange={e => set("actionPlan", e.target.value)} />
          </div>

          {/* Owner (manager) + Follow-up */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">
                Owner (Manager)
              </label>
              {deptManagers.length > 0 ? (
                <select className="rpg-input" value={form.owner} onChange={e => set("owner", e.target.value)}>
                  <option value="">— Select Manager —</option>
                  {deptManagers.map(m => <option key={m.id} value={m.username}>{m.username}</option>)}
                </select>
              ) : (
                <input className="rpg-input" placeholder="Manager name" value={form.owner} onChange={e => set("owner", e.target.value)} />
              )}
            </div>
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Follow Up Date</label>
              <input className="rpg-input" placeholder="e.g. Next Week" value={form.followUpDate} onChange={e => set("followUpDate", e.target.value)} />
            </div>
          </div>

          {error && <p className="text-destructive text-sm font-bold">{error}</p>}
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full">
            {busy ? "Saving…" : existingEntry ? "✅ Save Changes" : "✅ Add Entry"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Entry Card ───────────────────────────────────────────────────────────────
function EntryCard({ entry, onEdit, onDelete }: { entry: TrackingEntry; onEdit: () => void; onDelete: () => void }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <motion.div layout className={cn("roblox-card overflow-hidden border",
      entry.status === "RED" ? "border-red-500/30" : entry.status === "AMBER" ? "border-amber-500/30" : "border-emerald-500/20")}>
      <div className="p-4">
        <div className="flex items-start gap-3">
          <div className={cn("w-3 h-3 rounded-full mt-0.5 shrink-0",
            entry.status === "GREEN" ? "bg-emerald-500" : entry.status === "AMBER" ? "bg-amber-500" : "bg-red-500")} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-black text-foreground">{entry.employee_name}</span>
              {entry.role && <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider bg-white/5 border border-border px-1.5 py-0.5 rounded-full">{entry.role}</span>}
              <StatusBadge status={entry.status} />
            </div>
            <p className="text-xs text-primary font-bold mt-1">{entry.kpi_area}</p>
            {entry.kpi_name && entry.kpi_name !== entry.kpi_area && (
              <p className="text-[10px] text-muted-foreground mt-0.5">{entry.kpi_name}</p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={onEdit} className="p-1.5 rounded-lg hover:bg-white/5 text-muted-foreground hover:text-foreground transition-colors"><Edit2 size={13} /></button>
            <button onClick={onDelete} className="p-1.5 rounded-lg hover:bg-red-500/10 text-muted-foreground hover:text-red-400 transition-colors"><Trash2 size={13} /></button>
            <button onClick={() => setExpanded(e => !e)} className="p-1.5 rounded-lg hover:bg-white/5 text-muted-foreground transition-colors">
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          </div>
        </div>
        <div className="flex gap-2 mt-2 flex-wrap ml-6">
          <BoolBadge value={entry.risk_indicator} trueLabel="⚠️ Risk" falseLabel="✓ No Risk" />
          <PressureBadge level={entry.pressure_level} />
          <BoolBadge value={entry.support_needed} trueLabel="🆘 Support Needed" falseLabel="✓ No Support Needed" />
          {entry.owner && (
            <span className="text-[10px] font-bold text-muted-foreground bg-white/5 px-2 py-0.5 rounded-full border border-border">
              👤 {entry.owner}
            </span>
          )}
          {entry.follow_up_date && (
            <span className="text-[10px] font-bold text-muted-foreground bg-white/5 px-2 py-0.5 rounded-full border border-border">
              📅 {entry.follow_up_date}
            </span>
          )}
        </div>
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t border-border">
            <div className="px-4 py-3 space-y-2">
              {entry.key_notes && (
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-0.5">Key Notes</p>
                  <p className="text-xs text-foreground">{entry.key_notes}</p>
                </div>
              )}
              {entry.action_plan && (
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-0.5">Action Plan</p>
                  <p className="text-xs text-foreground">{entry.action_plan}</p>
                </div>
              )}
              {entry.target && (
                <div className="flex gap-4 text-xs">
                  <div><span className="text-muted-foreground">Target:</span> <span className="font-bold text-emerald-400">{entry.target}</span></div>
                  {entry.frequency && <div><span className="text-muted-foreground">Frequency:</span> <span className="font-bold text-foreground">{entry.frequency}</span></div>}
                  {entry.weight !== undefined && entry.weight !== null && <div><span className="text-muted-foreground">Weight:</span> <span className="font-bold text-primary">{entry.weight}%</span></div>}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export function HRWeeklyTrackingPage() {
  const { user } = useAuth();
  const isManager = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";

  const [entries, setEntries]           = useState<TrackingEntry[]>([]);
  const [kpiTemplates, setKpiTemplates] = useState<KpiTemplate[]>([]);
  const [users, setUsers]               = useState<UserRecord[]>([]);
  const [departments, setDepartments]   = useState<Department[]>([]);
  const [loading, setLoading]           = useState(true);
  const [weekFilter, setWeekFilter]     = useState("");
  const [deptFilter, setDeptFilter]     = useState<string>("All");
  const [statusFilter, setStatus]       = useState<"All" | "GREEN" | "AMBER" | "RED">("All");
  const [search, setSearch]             = useState("");
  const [showAdd, setShowAdd]           = useState(false);
  const [editEntry, setEditEntry]       = useState<TrackingEntry | null>(null);
  const [toast, setToast]               = useState<string | null>(null);

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(null), 3000); }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (weekFilter) params.set("weekLabel", weekFilter);
      const [eRes, tRes, uRes, dRes] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}api/hr/weekly-tracking?${params}`, { credentials: "include" }),
        fetch(`${import.meta.env.BASE_URL}api/hr/kpi-templates`, { credentials: "include" }),
        fetch(`${import.meta.env.BASE_URL}api/users`, { credentials: "include" }),
        fetch(`${import.meta.env.BASE_URL}api/departments`, { credentials: "include" }),
      ]);
      if (eRes.ok) setEntries(await eRes.json());
      if (tRes.ok) setKpiTemplates(await tRes.json());
      if (uRes.ok) setUsers(await uRes.json());
      if (dRes.ok) setDepartments(await dRes.json());
    } finally { setLoading(false); }
  }, [weekFilter]);

  useEffect(() => { load(); }, [load]);

  async function deleteEntry(id: number) {
    if (!confirm("Delete this entry?")) return;
    await fetch(`${import.meta.env.BASE_URL}api/hr/weekly-tracking/${id}`, { method: "DELETE", credentials: "include" });
    showToast("🗑️ Entry deleted");
    load();
  }

  const allWeeks = Array.from(new Set(entries.map(e => e.week_label))).sort();
  const allDepts = Array.from(new Set(kpiTemplates.map(t => t.department).filter(Boolean))).sort();

  // Derive department from role
  function getRoleDept(role: string): string {
    return kpiTemplates.find(t => t.role === role)?.department ?? "";
  }

  const filtered = entries.filter(e => {
    if (deptFilter !== "All") {
      const d = getRoleDept(e.role);
      if (d && d !== deptFilter) return false;
    }
    if (statusFilter !== "All" && e.status !== statusFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return e.employee_name.toLowerCase().includes(q) || e.kpi_area.toLowerCase().includes(q) || e.key_notes.toLowerCase().includes(q);
    }
    return true;
  });

  const green        = filtered.filter(e => e.status === "GREEN").length;
  const amber        = filtered.filter(e => e.status === "AMBER").length;
  const red          = filtered.filter(e => e.status === "RED").length;
  const riskCount    = filtered.filter(e => e.risk_indicator).length;
  const supportCount = filtered.filter(e => e.support_needed).length;

  const byWeek: Record<string, Record<string, TrackingEntry[]>> = {};
  for (const e of filtered) {
    if (!byWeek[e.week_label]) byWeek[e.week_label] = {};
    if (!byWeek[e.week_label][e.employee_name]) byWeek[e.week_label][e.employee_name] = [];
    byWeek[e.week_label][e.employee_name].push(e);
  }

  const defaultWeek = `Week ${allWeeks.length + 1}`;

  if (!isManager) return (
    <div className="roblox-card p-12 text-center text-muted-foreground">
      <div className="text-5xl mb-3">🔒</div>
      <p className="font-black">Manager access required</p>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground">📅 Weekly KPI Tracking</h1>
          <p className="text-muted-foreground text-sm mt-1">RAG status report · Risk indicators · Action plans · All departments</p>
        </div>
        <button onClick={() => setShowAdd(true)} className="roblox-btn roblox-btn-blue flex items-center gap-2">
          <Plus size={15} /> Add Entry
        </button>
      </div>

      {filtered.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: "Green",   value: green,        color: "text-emerald-400", bg: "bg-emerald-500/10" },
            { label: "Amber",   value: amber,        color: "text-amber-400",   bg: "bg-amber-500/10" },
            { label: "Red",     value: red,           color: "text-red-400",     bg: "bg-red-500/10" },
            { label: "At Risk", value: riskCount,    color: "text-red-400",     bg: "bg-red-500/10" },
            { label: "Support", value: supportCount, color: "text-violet-400",  bg: "bg-violet-500/10" },
          ].map(({ label, value, color, bg }) => (
            <div key={label} className={cn("roblox-card p-3 text-center", bg)}>
              <p className={cn("text-2xl font-black", color)}>{value}</p>
              <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mt-0.5">{label}</p>
            </div>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        {/* Week filter */}
        <select className="rpg-input w-auto text-sm" value={weekFilter} onChange={e => setWeekFilter(e.target.value)}>
          <option value="">All Weeks</option>
          {allWeeks.map(w => <option key={w} value={w}>{w}</option>)}
        </select>

        {/* Department filter */}
        <div className="flex rounded-xl border border-border overflow-hidden">
          {(["All", ...allDepts] as string[]).map(d => (
            <button key={d} onClick={() => setDeptFilter(d)}
              className={cn("px-3 py-2 text-xs font-black transition-colors",
                deptFilter === d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
              {d}
            </button>
          ))}
        </div>

        {/* Status filter */}
        <div className="flex rounded-xl border border-border overflow-hidden">
          {(["All", "GREEN", "AMBER", "RED"] as const).map(s => (
            <button key={s} onClick={() => setStatus(s)}
              className={cn("px-3 py-2 text-xs font-black transition-colors", statusFilter === s
                ? s === "GREEN" ? "bg-emerald-600 text-white" : s === "AMBER" ? "bg-amber-500 text-black" : s === "RED" ? "bg-red-600 text-white" : "bg-primary text-white"
                : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
              {s === "All" ? "All" : { GREEN: "🟢", AMBER: "🟡", RED: "🔴" }[s]}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative flex-1 min-w-[180px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className="rpg-input pl-9 text-sm" placeholder="Search employee, KPI…" value={search} onChange={e => setSearch(e.target.value)} />
          {search && <button className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" onClick={() => setSearch("")}><X size={13} /></button>}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><div className="text-4xl animate-bounce">📅</div></div>
      ) : filtered.length === 0 ? (
        <div className="roblox-card p-16 text-center">
          <div className="text-5xl mb-3">📅</div>
          <p className="font-black text-foreground">No entries yet</p>
          <p className="text-sm text-muted-foreground mt-1">Click "Add Entry" to log the first weekly status</p>
          <button onClick={() => setShowAdd(true)} className="roblox-btn roblox-btn-blue mt-4 flex items-center gap-2 mx-auto">
            <Plus size={15} /> Add First Entry
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {Object.entries(byWeek).sort(([a], [b]) => a.localeCompare(b)).map(([week, byEmployee]) => (
            <div key={week}>
              <h2 className="text-lg font-black text-foreground mb-3 flex items-center gap-2">
                📆 {week}
                <span className="text-xs font-black text-muted-foreground bg-white/5 border border-border px-2 py-0.5 rounded-full">
                  {Object.values(byEmployee).flat().length} entries
                </span>
              </h2>
              <div className="space-y-4">
                {Object.entries(byEmployee).map(([empName, empEntries]) => (
                  <div key={empName}>
                    <p className="text-xs font-black text-muted-foreground uppercase tracking-wider mb-2">
                      👤 {empName}{empEntries[0].role ? ` · ${empEntries[0].role}` : ""}
                      {empEntries[0].owner ? <span className="ml-2 normal-case font-bold text-primary/80">Manager: {empEntries[0].owner}</span> : null}
                    </p>
                    <div className="space-y-2">
                      {empEntries.map(e => (
                        <EntryCard key={e.id} entry={e} onEdit={() => setEditEntry(e)} onDelete={() => deleteEntry(e.id)} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <AnimatePresence>
        {showAdd && (
          <EntryModal
            kpiTemplates={kpiTemplates}
            users={users}
            departments={departments}
            defaultWeek={defaultWeek}
            onClose={() => setShowAdd(false)}
            onSaved={() => { setShowAdd(false); showToast("✅ Entry added!"); load(); }}
          />
        )}
        {editEntry && (
          <EntryModal
            kpiTemplates={kpiTemplates}
            users={users}
            departments={departments}
            existingEntry={editEntry}
            defaultWeek={editEntry.week_label}
            onClose={() => setEditEntry(null)}
            onSaved={() => { setEditEntry(null); showToast("✅ Entry updated!"); load(); }}
          />
        )}
      </AnimatePresence>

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
