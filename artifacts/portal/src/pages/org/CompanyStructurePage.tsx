import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Edit2, Trash2, X, Save, Building2, Users, Shield, Crown, User } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────
interface OrgUser {
  id: number;
  username: string;
  email: string;
  role: "SUPER_ADMIN" | "MANAGER" | "EMPLOYEE";
  departmentId: number | null;
  avatarEmoji: string;
  title: string;
  workStartDate?: string | null;
  isVerified: boolean;
}
interface Department {
  id: number;
  name: string;
  description: string | null;
}

const BASE = import.meta.env.BASE_URL;

// ─── Helpers ──────────────────────────────────────────────────────────────────
function roleLabel(role: string) {
  return role === "SUPER_ADMIN" ? "Administrator" : role === "MANAGER" ? "Manager" : "Employee";
}
function roleColor(role: string) {
  return role === "SUPER_ADMIN"
    ? "bg-violet-500/15 text-violet-400 border-violet-500/25"
    : role === "MANAGER"
    ? "bg-amber-500/15 text-amber-400 border-amber-500/25"
    : "bg-blue-500/15 text-blue-400 border-blue-500/25";
}
function roleIcon(role: string) {
  if (role === "SUPER_ADMIN") return <Shield size={12} />;
  if (role === "MANAGER") return <Crown size={12} />;
  return <User size={12} />;
}

const DEPT_COLORS = [
  { bg: "from-violet-600/20 to-violet-700/10", border: "border-violet-500/30", dot: "bg-violet-500", text: "text-violet-400" },
  { bg: "from-blue-600/20 to-blue-700/10", border: "border-blue-500/30", dot: "bg-blue-500", text: "text-blue-400" },
  { bg: "from-emerald-600/20 to-emerald-700/10", border: "border-emerald-500/30", dot: "bg-emerald-500", text: "text-emerald-400" },
  { bg: "from-amber-600/20 to-amber-700/10", border: "border-amber-500/30", dot: "bg-amber-500", text: "text-amber-400" },
  { bg: "from-red-600/20 to-red-700/10", border: "border-red-500/30", dot: "bg-red-500", text: "text-red-400" },
  { bg: "from-pink-600/20 to-pink-700/10", border: "border-pink-500/30", dot: "bg-pink-500", text: "text-pink-400" },
];

// ─── Employee Card ────────────────────────────────────────────────────────────
function EmployeeCard({
  user, isAdmin, onEdit, onDelete, color,
}: {
  user: OrgUser; isAdmin: boolean; onEdit: () => void; onDelete: () => void;
  color: typeof DEPT_COLORS[number];
}) {
  const isManager = user.role === "MANAGER" || user.role === "SUPER_ADMIN";
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "relative group rounded-2xl border p-3 transition-all",
        isManager
          ? cn("bg-gradient-to-b", color.bg, color.border)
          : "bg-white/3 border-border hover:border-white/15"
      )}
    >
      <div className="flex items-center gap-3">
        {/* Avatar */}
        <div className={cn(
          "w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0",
          isManager ? "bg-white/10" : "bg-white/5"
        )}>
          {user.avatarEmoji}
        </div>
        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-black text-foreground truncate">{user.username}</p>
            {isManager && <span className={cn("shrink-0", color.text)}>{roleIcon(user.role)}</span>}
          </div>
          <p className="text-[10px] text-muted-foreground truncate">{user.email}</p>
          <span className={cn("inline-flex items-center gap-1 text-[10px] font-black px-1.5 py-0.5 rounded-full border mt-1", roleColor(user.role))}>
            {roleIcon(user.role)} {roleLabel(user.role)}
          </span>
        </div>
        {/* Edit controls */}
        {isAdmin && (
          <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
            <button onClick={onEdit} className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-muted-foreground hover:text-foreground transition-colors">
              <Edit2 size={11} />
            </button>
            <button onClick={onDelete} className="p-1.5 rounded-lg bg-white/5 hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition-colors">
              <Trash2 size={11} />
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ─── Department Column ────────────────────────────────────────────────────────
function DepartmentColumn({
  dept, members, isAdmin, colorIdx, onEditDept, onDeleteDept, onEditUser, onDeleteUser, onAddUser,
}: {
  dept: Department | null;
  members: OrgUser[];
  isAdmin: boolean;
  colorIdx: number;
  onEditDept: () => void;
  onDeleteDept: () => void;
  onEditUser: (u: OrgUser) => void;
  onDeleteUser: (u: OrgUser) => void;
  onAddUser: () => void;
}) {
  const color = DEPT_COLORS[colorIdx % DEPT_COLORS.length];
  const managers = members.filter(u => u.role === "MANAGER" || u.role === "SUPER_ADMIN");
  const employees = members.filter(u => u.role === "EMPLOYEE");
  const isUnassigned = dept === null;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      className={cn("rounded-3xl border flex flex-col min-w-[240px] max-w-[300px] overflow-hidden",
        isUnassigned ? "border-border bg-white/2" : cn("border", color.border, "bg-gradient-to-b", color.bg)
      )}
    >
      {/* Dept Header */}
      <div className="px-4 py-4 border-b border-white/5">
        <div className="flex items-center gap-2.5">
          <div className={cn("w-8 h-8 rounded-xl flex items-center justify-center shrink-0", isUnassigned ? "bg-white/5" : "bg-white/10")}>
            {isUnassigned ? <Users size={16} className="text-muted-foreground" /> : <Building2 size={16} className={color.text} />}
          </div>
          <div className="flex-1 min-w-0">
            <p className={cn("font-black text-sm", isUnassigned ? "text-muted-foreground" : "text-foreground")}>
              {isUnassigned ? "Unassigned" : dept!.name}
            </p>
            <p className="text-[10px] text-muted-foreground">{members.length} member{members.length !== 1 ? "s" : ""}</p>
          </div>
          {isAdmin && !isUnassigned && (
            <div className="flex gap-1 shrink-0">
              <button onClick={onEditDept} className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-muted-foreground hover:text-foreground transition-colors">
                <Edit2 size={11} />
              </button>
              <button onClick={onDeleteDept} className="p-1.5 rounded-lg bg-white/5 hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition-colors">
                <Trash2 size={11} />
              </button>
            </div>
          )}
        </div>
        {dept?.description && (
          <p className="text-[10px] text-muted-foreground mt-2 line-clamp-2">{dept.description}</p>
        )}
      </div>

      {/* Members */}
      <div className="flex-1 p-3 space-y-2">
        {/* Managers first */}
        {managers.length > 0 && (
          <div className="space-y-2">
            {managers.length > 0 && employees.length > 0 && (
              <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/60 px-1">Leadership</p>
            )}
            {managers.map(u => (
              <EmployeeCard key={u.id} user={u} isAdmin={isAdmin} color={color}
                onEdit={() => onEditUser(u)} onDelete={() => onDeleteUser(u)} />
            ))}
          </div>
        )}

        {/* Connector line */}
        {managers.length > 0 && employees.length > 0 && (
          <div className="flex justify-center py-1">
            <div className="w-px h-4 bg-white/10" />
          </div>
        )}

        {/* Employees */}
        {employees.length > 0 && (
          <div className="space-y-2">
            {managers.length > 0 && employees.length > 0 && (
              <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/60 px-1">Team Members</p>
            )}
            {employees.map(u => (
              <EmployeeCard key={u.id} user={u} isAdmin={isAdmin} color={color}
                onEdit={() => onEditUser(u)} onDelete={() => onDeleteUser(u)} />
            ))}
          </div>
        )}

        {members.length === 0 && (
          <p className="text-xs text-muted-foreground/50 text-center py-4">No members yet</p>
        )}
      </div>

      {/* Add employee button */}
      {isAdmin && !isUnassigned && (
        <div className="px-3 pb-3">
          <button onClick={onAddUser}
            className="w-full py-2 rounded-xl border border-dashed border-white/10 hover:border-white/20 text-[11px] font-black text-muted-foreground hover:text-foreground transition-all flex items-center justify-center gap-1">
            <Plus size={12} /> Add Member
          </button>
        </div>
      )}
    </motion.div>
  );
}

// ─── User Modal ───────────────────────────────────────────────────────────────
function UserModal({
  existing, departments, defaultDeptId, onClose, onSaved,
}: {
  existing?: OrgUser;
  departments: Department[];
  defaultDeptId?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    username: existing?.username ?? "",
    email: existing?.email ?? "",
    password: "",
    role: existing?.role ?? "EMPLOYEE",
    departmentId: existing?.departmentId ?? defaultDeptId ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  async function submit() {
    if (!form.username || !form.email) return setError("Username and email are required");
    if (!existing && !form.password) return setError("Password is required for new employees");
    setBusy(true); setError("");
    try {
      const url = existing ? `${BASE}api/users/${existing.id}` : `${BASE}api/users`;
      const body = existing
        ? { role: form.role, departmentId: form.departmentId || null }
        : { username: form.username, email: form.email, password: form.password, role: form.role, departmentId: form.departmentId || null };
      const res = await fetch(url, {
        method: existing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed");
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-md z-10 overflow-hidden" initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="font-black text-lg text-foreground">{existing ? "✏️ Edit Employee" : "➕ Add Employee"}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Username *</label>
              <input className="rpg-input text-sm" value={form.username} onChange={e => set("username", e.target.value)} disabled={!!existing} />
            </div>
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Email *</label>
              <input className="rpg-input text-sm" type="email" value={form.email} onChange={e => set("email", e.target.value)} disabled={!!existing} />
            </div>
          </div>
          {!existing && (
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Password *</label>
              <input className="rpg-input text-sm" type="password" value={form.password} onChange={e => set("password", e.target.value)} placeholder="Temporary password" />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Role</label>
              <select className="rpg-input text-sm" value={form.role} onChange={e => set("role", e.target.value)}>
                <option value="EMPLOYEE">Employee</option>
                <option value="MANAGER">Manager</option>
                <option value="SUPER_ADMIN">Administrator</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Department</label>
              <select className="rpg-input text-sm" value={form.departmentId} onChange={e => set("departmentId", Number(e.target.value) || "")}>
                <option value="">— Unassigned —</option>
                {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          </div>
          {error && <p className="text-destructive text-sm font-bold">{error}</p>}
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Saving…" : existing ? "Save Changes" : "Create Employee"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Department Modal ─────────────────────────────────────────────────────────
function DeptModal({
  existing, onClose, onSaved,
}: {
  existing?: Department; onClose: () => void; onSaved: () => void;
}) {
  const [name, setName]         = useState(existing?.name ?? "");
  const [desc, setDesc]         = useState(existing?.description ?? "");
  const [error, setError]       = useState("");
  const [busy, setBusy]         = useState(false);

  async function submit() {
    if (!name.trim()) return setError("Department name is required");
    setBusy(true); setError("");
    try {
      const url = existing ? `${BASE}api/departments/${existing.id}` : `${BASE}api/departments`;
      const res = await fetch(url, {
        method: existing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name, description: desc }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed");
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-sm z-10" initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="font-black text-lg text-foreground">{existing ? "✏️ Edit Department" : "🏢 Add Department"}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Department Name *</label>
            <input className="rpg-input text-sm" placeholder="e.g. Marketing" value={name} onChange={e => setName(e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Description (optional)</label>
            <textarea rows={2} className="rpg-input w-full resize-none text-sm" placeholder="What does this department do?" value={desc} onChange={e => setDesc(e.target.value)} />
          </div>
          {error && <p className="text-destructive text-sm font-bold">{error}</p>}
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Saving…" : existing ? "Save Changes" : "Create Department"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Delete Confirm ───────────────────────────────────────────────────────────
function ConfirmDeleteModal({
  label, onClose, onConfirm,
}: {
  label: string; onClose: () => void; onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-sm z-10 p-6 text-center" initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}>
        <div className="text-4xl mb-3">⚠️</div>
        <h2 className="font-black text-lg text-foreground mb-2">Confirm Deletion</h2>
        <p className="text-sm text-muted-foreground mb-5">Are you sure you want to remove <strong className="text-foreground">{label}</strong>? This cannot be undone.</p>
        <div className="flex gap-3">
          <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
          <button disabled={busy} onClick={async () => { setBusy(true); await onConfirm(); setBusy(false); }} className="roblox-btn roblox-btn-red flex-1">
            {busy ? "Deleting…" : "Delete"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export function CompanyStructurePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";

  const [users, setUsers]               = useState<OrgUser[]>([]);
  const [departments, setDepartments]   = useState<Department[]>([]);
  const [loading, setLoading]           = useState(true);

  // Modals
  const [addDept, setAddDept]           = useState(false);
  const [editDept, setEditDept]         = useState<Department | null>(null);
  const [deleteDept, setDeleteDept]     = useState<Department | null>(null);
  const [addUser, setAddUser]           = useState<{ deptId?: number } | null>(null);
  const [editUser, setEditUser]         = useState<OrgUser | null>(null);
  const [deleteUser, setDeleteUser]     = useState<OrgUser | null>(null);
  const [toast, setToast]               = useState<string | null>(null);

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(null), 3000); }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, dRes] = await Promise.all([
        fetch(`${BASE}api/users`, { credentials: "include" }),
        fetch(`${BASE}api/departments`, { credentials: "include" }),
      ]);
      if (uRes.ok) setUsers(await uRes.json());
      if (dRes.ok) setDepartments(await dRes.json());
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Org chart data
  const adminUsers   = users.filter(u => u.role === "SUPER_ADMIN");
  const deptMap      = new Map(departments.map(d => [d.id, d]));
  const deptMembers  = (deptId: number) => users.filter(u => u.departmentId === deptId);
  const unassigned   = users.filter(u => u.departmentId === null && u.role !== "SUPER_ADMIN");

  async function confirmDeleteUser(u: OrgUser) {
    await fetch(`${BASE}api/users/${u.id}`, { method: "DELETE", credentials: "include" });
    showToast(`🗑️ ${u.username} removed`);
    setDeleteUser(null);
    load();
  }
  async function confirmDeleteDept(d: Department) {
    await fetch(`${BASE}api/departments/${d.id}`, { method: "DELETE", credentials: "include" });
    showToast(`🗑️ ${d.name} department deleted`);
    setDeleteDept(null);
    load();
  }

  const totalActive = users.filter(u => (u as any).employmentStatus !== "RESIGNED").length;

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground">🏢 Company Structure</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {departments.length} department{departments.length !== 1 ? "s" : ""} · {totalActive} employees
          </p>
        </div>
        {isAdmin && (
          <button onClick={() => setAddDept(true)} className="roblox-btn roblox-btn-blue flex items-center gap-2">
            <Plus size={15} /> Add Department
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><div className="text-4xl animate-bounce">🏢</div></div>
      ) : (
        <>
          {/* ── Company Root ─────────────────────────────────────────────── */}
          <div className="flex flex-col items-center gap-0">
            {/* Company banner */}
            <div className="roblox-card px-8 py-5 flex items-center gap-5 border-primary/20 bg-gradient-to-r from-primary/10 to-violet-600/10 w-fit">
              <div className="w-14 h-14 rounded-2xl bg-primary/20 flex items-center justify-center text-3xl">🏰</div>
              <div>
                <p className="text-xl font-black text-foreground">Nextwo</p>
                <p className="text-xs text-muted-foreground mt-0.5">{totalActive} Employees · {departments.length} Departments</p>
                {adminUsers.length > 0 && (
                  <div className="flex gap-2 mt-2">
                    {adminUsers.map(a => (
                      <span key={a.id} className="inline-flex items-center gap-1 text-[10px] font-black text-violet-400 bg-violet-500/10 border border-violet-500/20 px-2 py-0.5 rounded-full">
                        <Shield size={10} /> {a.username}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Connector to departments */}
            {departments.length > 0 && (
              <div className="w-px h-8 bg-border" />
            )}
          </div>

          {/* ── Departments Grid ─────────────────────────────────────────── */}
          {departments.length > 0 && (
            <div className="relative">
              {/* Horizontal connector line */}
              {departments.length > 1 && (
                <div className="flex justify-center">
                  <div className="h-px bg-border" style={{ width: `${Math.min(departments.length * 280, 1100)}px` }} />
                </div>
              )}

              <div className="flex flex-wrap gap-5 justify-center mt-0">
                {departments.map((dept, i) => {
                  const members = deptMembers(dept.id);
                  return (
                    <div key={dept.id} className="flex flex-col items-center">
                      {/* Connector from horizontal line */}
                      <div className="w-px h-6 bg-border" />
                      <DepartmentColumn
                        dept={dept}
                        members={members}
                        isAdmin={isAdmin}
                        colorIdx={i}
                        onEditDept={() => setEditDept(dept)}
                        onDeleteDept={() => setDeleteDept(dept)}
                        onEditUser={setEditUser}
                        onDeleteUser={setDeleteUser}
                        onAddUser={() => setAddUser({ deptId: dept.id })}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── Unassigned ───────────────────────────────────────────────── */}
          {unassigned.length > 0 && (
            <div className="mt-4">
              <div className="flex items-center gap-3 mb-3">
                <div className="flex-1 h-px bg-border" />
                <p className="text-xs font-black text-muted-foreground uppercase tracking-wider">Unassigned ({unassigned.length})</p>
                <div className="flex-1 h-px bg-border" />
              </div>
              <div className="flex flex-wrap gap-3 justify-center">
                {unassigned.map(u => (
                  <div key={u.id} className={cn(
                    "flex items-center gap-3 px-4 py-3 rounded-2xl border bg-white/3 border-border group",
                    isAdmin && "hover:border-white/15 transition-colors"
                  )}>
                    <div className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center text-lg">{u.avatarEmoji}</div>
                    <div>
                      <p className="text-sm font-black text-foreground">{u.username}</p>
                      <p className="text-[10px] text-muted-foreground">{u.email}</p>
                    </div>
                    {isAdmin && (
                      <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity ml-2">
                        <button onClick={() => setEditUser(u)} className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-muted-foreground hover:text-foreground transition-colors">
                          <Edit2 size={11} />
                        </button>
                        <button onClick={() => setDeleteUser(u)} className="p-1.5 rounded-lg bg-white/5 hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition-colors">
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Empty State ──────────────────────────────────────────────── */}
          {departments.length === 0 && (
            <div className="roblox-card p-16 text-center">
              <div className="text-5xl mb-3">🏗️</div>
              <p className="font-black text-foreground text-lg">No departments yet</p>
              <p className="text-sm text-muted-foreground mt-1">
                {isAdmin ? "Add your first department to start building the org chart." : "The company structure hasn't been set up yet."}
              </p>
              {isAdmin && (
                <button onClick={() => setAddDept(true)} className="roblox-btn roblox-btn-blue mt-5 flex items-center gap-2 mx-auto">
                  <Plus size={15} /> Add First Department
                </button>
              )}
            </div>
          )}

          {/* ── Stats bar ────────────────────────────────────────────────── */}
          {departments.length > 0 && (
            <div className="flex flex-wrap gap-3 justify-center mt-2">
              {departments.map((d, i) => {
                const count = deptMembers(d.id).length;
                const color = DEPT_COLORS[i % DEPT_COLORS.length];
                const managerCount = deptMembers(d.id).filter(u => u.role === "MANAGER").length;
                return (
                  <div key={d.id} className={cn("roblox-card px-4 py-3 flex items-center gap-3 border", color.border)}>
                    <div className={cn("w-2.5 h-2.5 rounded-full", color.dot)} />
                    <span className="text-sm font-black text-foreground">{d.name}</span>
                    <span className="text-xs text-muted-foreground">{count} member{count !== 1 ? "s" : ""}</span>
                    {managerCount > 0 && <span className="text-xs text-amber-400">· {managerCount} mgr</span>}
                  </div>
                );
              })}
              {unassigned.length > 0 && (
                <div className="roblox-card px-4 py-3 flex items-center gap-3 border-border">
                  <div className="w-2.5 h-2.5 rounded-full bg-muted" />
                  <span className="text-sm font-black text-muted-foreground">Unassigned</span>
                  <span className="text-xs text-muted-foreground">{unassigned.length}</span>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ── Modals ─────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {addDept && (
          <DeptModal onClose={() => setAddDept(false)} onSaved={() => { setAddDept(false); showToast("✅ Department created!"); load(); }} />
        )}
        {editDept && (
          <DeptModal existing={editDept} onClose={() => setEditDept(null)} onSaved={() => { setEditDept(null); showToast("✅ Department updated!"); load(); }} />
        )}
        {deleteDept && (
          <ConfirmDeleteModal label={deleteDept.name} onClose={() => setDeleteDept(null)} onConfirm={() => confirmDeleteDept(deleteDept)} />
        )}
        {addUser && (
          <UserModal departments={departments} defaultDeptId={addUser.deptId} onClose={() => setAddUser(null)}
            onSaved={() => { setAddUser(null); showToast("✅ Employee added!"); load(); }} />
        )}
        {editUser && (
          <UserModal existing={editUser} departments={departments} onClose={() => setEditUser(null)}
            onSaved={() => { setEditUser(null); showToast("✅ Employee updated!"); load(); }} />
        )}
        {deleteUser && (
          <ConfirmDeleteModal label={deleteUser.username} onClose={() => setDeleteUser(null)} onConfirm={() => confirmDeleteUser(deleteUser)} />
        )}
      </AnimatePresence>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 px-6 py-3 rounded-2xl font-bold text-sm shadow-xl z-50 bg-emerald-600 text-white whitespace-nowrap">
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
