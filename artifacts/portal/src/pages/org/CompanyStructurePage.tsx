import React, { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus, Edit2, Trash2, X, Save, Shield, Crown, User,
  UserPlus, Users, Building2, Search, RefreshCw,
} from "lucide-react";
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
  birthday?: string | null;
  workStartDate?: string | null;
  employmentStatus?: string;
  clientName?: string | null;
  level?: number;
  xp?: number;
  goldBalance?: number;
  currentStreak?: number;
  recognitionPoints?: number;
}
interface Department { id: number; name: string; description: string | null; }

const BASE = import.meta.env.BASE_URL;

// ─── Palette ──────────────────────────────────────────────────────────────────
const DEPT_COLORS = [
  { border: "border-violet-500/60", bg: "bg-violet-500/10", header: "bg-violet-600/25", dot: "bg-violet-400", text: "text-violet-300", ring: "ring-violet-500/40" },
  { border: "border-blue-500/60",   bg: "bg-blue-500/10",   header: "bg-blue-600/25",   dot: "bg-blue-400",   text: "text-blue-300",   ring: "ring-blue-500/40" },
  { border: "border-emerald-500/60",bg: "bg-emerald-500/10",header: "bg-emerald-600/25",dot: "bg-emerald-400",text: "text-emerald-300",ring: "ring-emerald-500/40" },
  { border: "border-amber-500/60",  bg: "bg-amber-500/10",  header: "bg-amber-600/25",  dot: "bg-amber-400",  text: "text-amber-300",  ring: "ring-amber-500/40" },
  { border: "border-red-500/60",    bg: "bg-red-500/10",    header: "bg-red-600/25",    dot: "bg-red-400",    text: "text-red-300",    ring: "ring-red-500/40" },
  { border: "border-pink-500/60",   bg: "bg-pink-500/10",   header: "bg-pink-600/25",   dot: "bg-pink-400",   text: "text-pink-300",   ring: "ring-pink-500/40" },
  { border: "border-cyan-500/60",   bg: "bg-cyan-500/10",   header: "bg-cyan-600/25",   dot: "bg-cyan-400",   text: "text-cyan-300",   ring: "ring-cyan-500/40" },
  { border: "border-orange-500/60", bg: "bg-orange-500/10", header: "bg-orange-600/25", dot: "bg-orange-400", text: "text-orange-300", ring: "ring-orange-500/40" },
];

function roleBadge(role: string) {
  return role === "SUPER_ADMIN"
    ? "bg-violet-500/25 text-violet-300 border-violet-500/40"
    : role === "MANAGER"
    ? "bg-amber-500/25 text-amber-300 border-amber-500/40"
    : "bg-sky-500/15 text-sky-300 border-sky-500/25";
}
function roleLabel(role: string) {
  return role === "SUPER_ADMIN" ? "Admin" : role === "MANAGER" ? "Manager" : "Employee";
}
function RoleIcon({ role, size = 10 }: { role: string; size?: number }) {
  return role === "SUPER_ADMIN" ? <Shield size={size} /> : role === "MANAGER" ? <Crown size={size} /> : <User size={size} />;
}

// ─── Person Node Card ─────────────────────────────────────────────────────────
function PersonNode({ user, accent, isAdmin, onEdit, onRemove, onUnassign }: {
  user: OrgUser; accent?: typeof DEPT_COLORS[number];
  isAdmin: boolean; onEdit?: () => void; onRemove?: () => void; onUnassign?: () => void;
}) {
  const [hover, setHover] = useState(false);
  return (
    <div
      className={cn(
        "relative group flex flex-col items-center w-[130px] select-none",
      )}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {/* Avatar circle */}
      <div className={cn(
        "w-12 h-12 rounded-2xl flex items-center justify-center text-xl ring-2 shadow-lg transition-all",
        user.role === "SUPER_ADMIN" ? "bg-violet-500/20 ring-violet-500/50" :
        user.role === "MANAGER" ? "bg-amber-500/15 ring-amber-500/40" :
        accent ? `${accent.bg} ${accent.ring}` : "bg-white/10 ring-white/20",
      )}>
        {user.avatarEmoji || "🧑"}
      </div>

      {/* Name card */}
      <div className={cn(
        "mt-1.5 px-2 py-1.5 rounded-xl border text-center w-full shadow-md bg-card transition-all",
        user.role === "SUPER_ADMIN" ? "border-violet-500/40" :
        user.role === "MANAGER"     ? "border-amber-500/40" :
        accent?.border ?? "border-border",
      )}>
        <p className="text-[11px] font-black text-foreground leading-tight truncate">{user.username}</p>
        {user.title && <p className="text-[9px] text-muted-foreground truncate mt-0.5">{user.title}</p>}
        <span className={cn("inline-flex items-center gap-0.5 text-[8px] font-black px-1.5 py-0.5 rounded-full border mt-1", roleBadge(user.role))}>
          <RoleIcon role={user.role} size={7} /> {roleLabel(user.role)}
        </span>
        {user.clientName && (
          <p className="text-[8px] text-cyan-400/80 mt-0.5 truncate">{user.clientName}</p>
        )}
      </div>

      {/* Action buttons (hover) */}
      {isAdmin && hover && (
        <div className="absolute -top-2 -right-2 flex gap-0.5 z-10">
          {onEdit && (
            <button onClick={onEdit} className="w-5 h-5 rounded-full bg-primary flex items-center justify-center shadow-lg hover:bg-primary/80 transition-colors">
              <Edit2 size={8} className="text-white" />
            </button>
          )}
          {onUnassign && (
            <button onClick={onUnassign} className="w-5 h-5 rounded-full bg-amber-500 flex items-center justify-center shadow-lg hover:bg-amber-400 transition-colors" title="Remove from dept">
              <X size={8} className="text-white" />
            </button>
          )}
          {onRemove && (
            <button onClick={onRemove} className="w-5 h-5 rounded-full bg-red-500 flex items-center justify-center shadow-lg hover:bg-red-400 transition-colors" title="Delete user">
              <Trash2 size={8} className="text-white" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Tree connector lines ─────────────────────────────────────────────────────
function VConnector({ height = 16 }: { height?: number }) {
  return <div className="w-px bg-border/60" style={{ height }} />;
}
function HLine({ children }: { children?: React.ReactNode }) {
  return (
    <div className="relative flex justify-center items-start">
      {/* The children are the columns; we draw H-line across the top */}
      {children}
    </div>
  );
}

// ─── Assign Existing Employee Modal ──────────────────────────────────────────
function AssignEmployeeModal({ dept, allUsers, onClose, onAssigned }: {
  dept: Department; allUsers: OrgUser[]; onClose: () => void; onAssigned: () => void;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Show all employees that are NOT already in this dept — prefer unassigned but also let re-assign
  const candidates = allUsers
    .filter(u => u.departmentId !== dept.id)
    .filter(u => {
      const q = search.toLowerCase();
      return u.username.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      // Unassigned first
      if (a.departmentId === null && b.departmentId !== null) return -1;
      if (b.departmentId === null && a.departmentId !== null) return 1;
      return a.username.localeCompare(b.username);
    });

  async function assign() {
    if (!selected) return setError("Please select an employee");
    setBusy(true); setError("");
    try {
      const res = await fetch(`${BASE}api/users/${selected}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ departmentId: dept.id }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed to assign");
      onAssigned();
    } finally { setBusy(false); }
  }

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-md z-10 overflow-hidden"
        initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9 }}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h2 className="font-black text-base text-foreground">👤 Assign to {dept.name}</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Select an existing employee to add to this department</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <div className="p-4 space-y-3">
          {/* Search */}
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input className="rpg-input pl-9 text-sm w-full" placeholder="Search name or email…"
              value={search} onChange={e => setSearch(e.target.value)} autoFocus />
          </div>

          {/* Employee list */}
          <div className="space-y-1 max-h-72 overflow-y-auto pr-1">
            {candidates.length === 0 && (
              <p className="text-center text-sm text-muted-foreground py-6">No employees found</p>
            )}
            {candidates.map(u => (
              <button key={u.id} onClick={() => setSelected(u.id)}
                className={cn(
                  "w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border transition-all text-left",
                  selected === u.id
                    ? "bg-primary/15 border-primary/50 ring-1 ring-primary/30"
                    : "border-border hover:bg-white/5 hover:border-border/80",
                )}>
                <span className="text-xl shrink-0">{u.avatarEmoji || "🧑"}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-black text-foreground truncate">{u.username}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className={cn("text-[9px] font-black px-1.5 py-0.5 rounded-full border", roleBadge(u.role))}>
                      {roleLabel(u.role)}
                    </span>
                    {u.departmentId === null
                      ? <span className="text-[9px] text-muted-foreground">Unassigned</span>
                      : <span className="text-[9px] text-amber-400/80">Currently in another dept</span>
                    }
                  </div>
                </div>
                {selected === u.id && <div className="w-4 h-4 rounded-full bg-primary flex items-center justify-center shrink-0"><div className="w-2 h-2 rounded-full bg-white" /></div>}
              </button>
            ))}
          </div>

          {error && <p className="text-destructive text-sm font-bold">{error}</p>}
          <div className="flex gap-2 pt-1">
            <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
            <button onClick={assign} disabled={busy || !selected} className="roblox-btn roblox-btn-blue flex-1 flex items-center justify-center gap-2">
              <UserPlus size={14} /> {busy ? "Assigning…" : "Assign to Dept"}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Create User Modal ────────────────────────────────────────────────────────
const QUICK_AVATARS = ["🧙","🦸","🥷","🧑‍🚀","🧑‍💻","🦊","🐉","🦄","🤖","🧜",
  "💼","🌟","🦁","🤝","⭐","🔑","📊","📋","🎯","📈","👑","🌸","🎓","⚖️"];

function CreateUserModal({ departments, defaultDeptId, onClose, onSaved }: {
  departments: Department[]; defaultDeptId?: number; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState({
    username: "", email: "", password: "",
    role: "EMPLOYEE" as string,
    departmentId: defaultDeptId ?? ("" as number | ""),
    avatarEmoji: "🧑‍💻",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  async function submit() {
    if (!form.username.trim()) return setError("Name required");
    if (!form.email.trim()) return setError("Email required");
    if (!form.password || form.password.length < 6) return setError("Password must be ≥6 characters");
    setBusy(true); setError("");
    try {
      const res = await fetch(`${BASE}api/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ...form, departmentId: form.departmentId || null }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed");
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-sm z-10"
        initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9 }}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="font-black text-base">➕ Create New Employee</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Name *</label>
              <input className="rpg-input text-sm" value={form.username} onChange={e => set("username", e.target.value)} />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Email *</label>
              <input className="rpg-input text-sm" type="email" value={form.email} onChange={e => set("email", e.target.value)} />
            </div>
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Password *</label>
            <input className="rpg-input text-sm" type="password" value={form.password} onChange={e => set("password", e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Role</label>
              <select className="rpg-input text-sm" value={form.role} onChange={e => set("role", e.target.value)}>
                <option value="EMPLOYEE">Employee</option>
                <option value="MANAGER">Manager</option>
                <option value="SUPER_ADMIN">Admin</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Department</label>
              <select className="rpg-input text-sm" value={form.departmentId} onChange={e => set("departmentId", Number(e.target.value) || "")}>
                <option value="">— None —</option>
                {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Avatar</label>
            <div className="flex flex-wrap gap-1">
              {QUICK_AVATARS.map(e => (
                <button key={e} type="button" onClick={() => set("avatarEmoji", e)}
                  className={cn("w-7 h-7 rounded-lg text-base flex items-center justify-center transition-all",
                    form.avatarEmoji === e ? "bg-primary/20 ring-2 ring-primary scale-110" : "bg-white/5 hover:bg-white/10")}>
                  {e}
                </button>
              ))}
            </div>
          </div>
          {error && <p className="text-destructive text-sm font-bold">⚠️ {error}</p>}
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Creating…" : "Create Employee"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Edit User Modal ──────────────────────────────────────────────────────────
function EditUserModal({ user, departments, isAdmin, onClose, onSaved }: {
  user: OrgUser; departments: Department[]; isAdmin: boolean; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState({
    username: user.username, email: user.email, password: "",
    role: user.role, departmentId: user.departmentId ?? ("" as number | ""),
    avatarEmoji: user.avatarEmoji, employmentStatus: user.employmentStatus ?? "ACTIVE",
    clientName: user.clientName ?? "", birthday: user.birthday ?? "", workStartDate: user.workStartDate ?? "",
  });
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  async function submit() {
    setBusy(true); setError("");
    try {
      const body: Record<string, unknown> = {
        role: form.role,
        departmentId: form.departmentId || null, avatarEmoji: form.avatarEmoji,
        employmentStatus: form.employmentStatus, clientName: form.clientName || null,
        birthday: form.birthday || null, workStartDate: form.workStartDate || null,
      };
      // Only send name/email if the current user is SUPER_ADMIN
      if (isAdmin) {
        body.username = form.username;
        body.email    = form.email;
      }
      if (form.password) body.password = form.password;
      const res = await fetch(`${BASE}api/users/${user.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed");
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-md z-10"
        initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9 }}>
        <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
          <span className="text-2xl">{form.avatarEmoji}</span>
          <div className="flex-1">
            <h2 className="font-black text-base">Edit Employee</h2>
            <p className="text-xs text-muted-foreground">{user.email}</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-3 max-h-[75vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                Name {!isAdmin && <span className="text-[8px] text-amber-400 font-black bg-amber-500/15 border border-amber-500/30 px-1 py-0.5 rounded-full">Admin only</span>}
              </label>
              <input
                className={cn("rpg-input text-sm", !isAdmin && "opacity-50 cursor-not-allowed select-none")}
                value={form.username}
                onChange={e => isAdmin && set("username", e.target.value)}
                readOnly={!isAdmin}
                title={!isAdmin ? "Only administrators can change names" : undefined}
              />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                Email {!isAdmin && <span className="text-[8px] text-amber-400 font-black bg-amber-500/15 border border-amber-500/30 px-1 py-0.5 rounded-full">Admin only</span>}
              </label>
              <input
                className={cn("rpg-input text-sm", !isAdmin && "opacity-50 cursor-not-allowed select-none")}
                type="email"
                value={form.email}
                onChange={e => isAdmin && set("email", e.target.value)}
                readOnly={!isAdmin}
                title={!isAdmin ? "Only administrators can change emails" : undefined}
              />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Role</label>
              <select className="rpg-input text-sm" value={form.role} onChange={e => set("role", e.target.value)}>
                <option value="EMPLOYEE">Employee</option>
                <option value="MANAGER">Manager</option>
                <option value="SUPER_ADMIN">Admin</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Department</label>
              <select className="rpg-input text-sm" value={form.departmentId} onChange={e => set("departmentId", Number(e.target.value) || "")}>
                <option value="">— None —</option>
                {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Status</label>
              <select className="rpg-input text-sm" value={form.employmentStatus} onChange={e => set("employmentStatus", e.target.value)}>
                <option value="ACTIVE">Active</option>
                <option value="ON_HOLD">On Hold</option>
                <option value="RESIGNED">Resigned</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Client</label>
              <input className="rpg-input text-sm" value={form.clientName} onChange={e => set("clientName", e.target.value)} />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Start Date</label>
              <input className="rpg-input text-sm" type="date" value={form.workStartDate} onChange={e => set("workStartDate", e.target.value)} />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Birthday</label>
              <input className="rpg-input text-sm" type="date" value={form.birthday} onChange={e => set("birthday", e.target.value)} />
            </div>
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Reset Password (leave blank to keep)</label>
            <input className="rpg-input text-sm" type="password" value={form.password} onChange={e => set("password", e.target.value)} placeholder="New password…" />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Avatar</label>
            <div className="flex flex-wrap gap-1">
              {QUICK_AVATARS.map(e => (
                <button key={e} type="button" onClick={() => set("avatarEmoji", e)}
                  className={cn("w-7 h-7 rounded-lg text-base flex items-center justify-center transition-all",
                    form.avatarEmoji === e ? "bg-primary/20 ring-2 ring-primary scale-110" : "bg-white/5 hover:bg-white/10")}>
                  {e}
                </button>
              ))}
            </div>
          </div>
          {error && <p className="text-destructive text-sm font-bold">⚠️ {error}</p>}
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Confirm Delete ───────────────────────────────────────────────────────────
function ConfirmDelete({ label, onClose, onConfirm }: { label: string; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-sm z-10 p-6 text-center"
        initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}>
        <div className="text-4xl mb-3">⚠️</div>
        <h2 className="font-black text-lg mb-2">Confirm Delete</h2>
        <p className="text-sm text-muted-foreground mb-5">Remove <strong className="text-foreground">{label}</strong>? Cannot be undone.</p>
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

// ─── Dept Column ──────────────────────────────────────────────────────────────
function DeptColumn({ dept, members, allUsers, palette, isAdmin, colorIdx,
  onEditUser, onDeleteUser, onUnassignUser, onAssignExisting, onEditDept, onDeleteDept }: {
  dept: Department; members: OrgUser[]; allUsers: OrgUser[];
  palette: typeof DEPT_COLORS[number]; isAdmin: boolean; colorIdx: number;
  onEditUser: (u: OrgUser) => void; onDeleteUser: (u: OrgUser) => void;
  onUnassignUser: (u: OrgUser) => void;
  onAssignExisting: () => void; onEditDept: () => void; onDeleteDept: () => void;
}) {
  const managers  = members.filter(u => u.role === "MANAGER" || u.role === "SUPER_ADMIN");
  const employees = members.filter(u => u.role === "EMPLOYEE");

  // Dept label node width = 160px. Each person node = 130px + 16px gap.
  return (
    <div className="flex flex-col items-center gap-0 shrink-0">
      {/* Department header node */}
      <div className={cn(
        "w-44 rounded-2xl border-2 shadow-lg overflow-hidden",
        palette.border,
      )}>
        <div className={cn("px-3 py-2.5 flex items-center gap-2", palette.header)}>
          <Building2 size={13} className={palette.text} />
          <span className={cn("text-xs font-black truncate", palette.text)}>{dept.name}</span>
          <span className={cn("ml-auto text-[9px] font-black shrink-0", palette.text)}>{members.length}</span>
        </div>
        {isAdmin && (
          <div className="flex border-t border-white/10">
            <button onClick={onAssignExisting} title="Assign existing employee"
              className="flex-1 flex items-center justify-center gap-1 py-1.5 text-[9px] font-black text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors">
              <UserPlus size={9} /> Assign
            </button>
            <div className="w-px bg-white/10" />
            <button onClick={onEditDept}
              className="flex-1 flex items-center justify-center py-1.5 text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors">
              <Edit2 size={9} />
            </button>
            <div className="w-px bg-white/10" />
            <button onClick={onDeleteDept}
              className="flex-1 flex items-center justify-center py-1.5 text-muted-foreground hover:text-red-400 hover:bg-white/5 transition-colors">
              <Trash2 size={9} />
            </button>
          </div>
        )}
      </div>

      {/* V connector */}
      <VConnector height={20} />

      {/* Members area */}
      {members.length === 0 ? (
        <div className="w-36 rounded-xl border border-dashed border-border/50 px-2 py-4 text-center">
          <p className="text-[9px] text-muted-foreground/50">No members</p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3">
          {/* Managers row */}
          {managers.length > 0 && (
            <div className="flex flex-col items-center gap-2">
              {managers.map(u => (
                <PersonNode key={u.id} user={u} accent={palette} isAdmin={isAdmin}
                  onEdit={() => onEditUser(u)}
                  onUnassign={() => onUnassignUser(u)}
                  onRemove={() => onDeleteUser(u)} />
              ))}
            </div>
          )}
          {managers.length > 0 && employees.length > 0 && <VConnector height={12} />}
          {/* Employees — wrap in rows of up to 2 */}
          {employees.length > 0 && (
            <div className="flex flex-wrap justify-center gap-3" style={{ maxWidth: employees.length > 1 ? 284 : 140 }}>
              {employees.map(u => (
                <PersonNode key={u.id} user={u} accent={palette} isAdmin={isAdmin}
                  onEdit={() => onEditUser(u)}
                  onUnassign={() => onUnassignUser(u)}
                  onRemove={() => onDeleteUser(u)} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Dept Edit Modal ──────────────────────────────────────────────────────────
function DeptModal({ existing, onClose, onSaved }: { existing?: Department; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(existing?.name ?? "");
  const [desc, setDesc] = useState(existing?.description ?? "");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);

  async function submit() {
    if (!name.trim()) return setError("Name required");
    setBusy(true);
    try {
      const url = existing ? `${BASE}api/departments/${existing.id}` : `${BASE}api/departments`;
      const res = await fetch(url, {
        method: existing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ name, description: desc }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed");
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-sm z-10"
        initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="font-black text-base">{existing ? "✏️ Edit Dept" : "🏢 New Department"}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-3">
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Name *</label>
            <input className="rpg-input text-sm" value={name} onChange={e => setName(e.target.value)} />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Description</label>
            <textarea rows={2} className="rpg-input w-full resize-none text-sm" value={desc} onChange={e => setDesc(e.target.value)} />
          </div>
          {error && <p className="text-destructive text-sm font-bold">{error}</p>}
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Saving…" : existing ? "Save" : "Create"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── MAIN PAGE ────────────────────────────────────────────────────────────────
export function CompanyStructurePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const scrollRef = useRef<HTMLDivElement>(null);

  const [users, setUsers]             = useState<OrgUser[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading]         = useState(true);

  // Modal state
  const [addDept,      setAddDept]      = useState(false);
  const [editDept,     setEditDept]     = useState<Department | null>(null);
  const [deleteDept,   setDeleteDept]   = useState<Department | null>(null);
  const [assignDept,   setAssignDept]   = useState<Department | null>(null);   // assign existing
  const [createUser,   setCreateUser]   = useState<{ deptId?: number } | null>(null);
  const [editUser,     setEditUser]     = useState<OrgUser | null>(null);
  const [deleteUser,   setDeleteUser]   = useState<OrgUser | null>(null);
  const [unassignUser, setUnassignUser] = useState<OrgUser | null>(null);
  const [toast,        setToast]        = useState<string | null>(null);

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

  const deptMembers = (id: number) => users.filter(u => u.departmentId === id);
  const unassigned  = users.filter(u => u.departmentId === null && u.role !== "SUPER_ADMIN");
  const admins      = users.filter(u => u.role === "SUPER_ADMIN");

  async function doDeleteUser(u: OrgUser) {
    await fetch(`${BASE}api/users/${u.id}`, { method: "DELETE", credentials: "include" });
    showToast(`🗑️ ${u.username} deleted`); setDeleteUser(null); load();
  }
  async function doDeleteDept(d: Department) {
    await fetch(`${BASE}api/departments/${d.id}`, { method: "DELETE", credentials: "include" });
    showToast(`🗑️ ${d.name} deleted`); setDeleteDept(null); load();
  }
  async function doUnassignUser(u: OrgUser) {
    await fetch(`${BASE}api/users/${u.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "include",
      body: JSON.stringify({ departmentId: null }),
    });
    showToast(`✅ ${u.username} unassigned`); setUnassignUser(null); load();
  }

  // ── Legend items
  const legend = [
    { dot: "bg-violet-400", label: "Administrator" },
    { dot: "bg-amber-400",  label: "Manager" },
    { dot: "bg-sky-400",    label: "Employee" },
  ];

  return (
    <div className="space-y-4 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl text-foreground">🏢 Company Structure</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {departments.length} department{departments.length !== 1 ? "s" : ""} · {users.length} employees
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            {legend.map(l => (
              <span key={l.label} className="flex items-center gap-1.5">
                <span className={cn("w-2 h-2 rounded-full", l.dot)} /> {l.label}
              </span>
            ))}
          </div>
          {isAdmin && (
            <>
              <button onClick={() => setCreateUser({})} className="roblox-btn roblox-btn-ghost flex items-center gap-1.5 text-sm">
                <UserPlus size={14} /> New Employee
              </button>
              <button onClick={() => setAddDept(true)} className="roblox-btn roblox-btn-blue flex items-center gap-1.5 text-sm">
                <Plus size={14} /> New Dept
              </button>
              <button onClick={load} className="roblox-btn roblox-btn-ghost p-2.5" title="Refresh">
                <RefreshCw size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center items-center py-32">
          <div className="text-6xl animate-bounce">🏢</div>
        </div>
      ) : (
        <div className="overflow-x-auto pb-4" ref={scrollRef}>
          <div className="flex flex-col items-center min-w-max">

            {/* ── ROOT node ── */}
            <div className="flex flex-col items-center">
              <div className="px-6 py-3 rounded-2xl border-2 border-primary/50 bg-primary/10 shadow-xl flex items-center gap-3">
                <span className="text-3xl">🏰</span>
                <div>
                  <p className="font-black text-lg text-foreground">Nextwo</p>
                  <p className="text-xs text-muted-foreground">{users.length} employees</p>
                </div>
              </div>

              {/* Admins row */}
              {admins.length > 0 && (
                <>
                  <VConnector height={20} />
                  <div className="relative flex items-start gap-6">
                    {/* Horizontal line across admins */}
                    {admins.length > 1 && (
                      <div
                        className="absolute top-6 left-[65px] right-[65px] h-px bg-border/60"
                        style={{ pointerEvents: "none" }}
                      />
                    )}
                    {admins.map(u => (
                      <div key={u.id} className="flex flex-col items-center relative">
                        <VConnector height={12} />
                        <PersonNode user={u} isAdmin={isAdmin}
                          onEdit={() => setEditUser(u)}
                          onRemove={isAdmin ? () => setDeleteUser(u) : undefined} />
                      </div>
                    ))}
                  </div>
                </>
              )}

              {/* Connector to dept row */}
              {departments.length > 0 && <VConnector height={28} />}
            </div>

            {/* ── DEPARTMENTS row ── */}
            {departments.length > 0 && (
              <div className="relative flex items-start gap-8">
                {/* Horizontal spanning line at top */}
                {departments.length > 1 && (
                  <div
                    className="absolute top-0 h-px bg-border/60"
                    style={{
                      left: "88px",   // half of first dept col
                      right: "88px",
                    }}
                  />
                )}
                {departments.map((dept, i) => {
                  const palette = DEPT_COLORS[i % DEPT_COLORS.length];
                  return (
                    <div key={dept.id} className="flex flex-col items-center">
                      {/* V connector from H-line to dept node */}
                      <VConnector height={12} />
                      <DeptColumn
                        dept={dept}
                        members={deptMembers(dept.id)}
                        allUsers={users}
                        palette={palette}
                        isAdmin={isAdmin}
                        colorIdx={i}
                        onEditUser={setEditUser}
                        onDeleteUser={u => setDeleteUser(u)}
                        onUnassignUser={u => setUnassignUser(u)}
                        onAssignExisting={() => setAssignDept(dept)}
                        onEditDept={() => setEditDept(dept)}
                        onDeleteDept={() => setDeleteDept(dept)}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {/* ── UNASSIGNED pool ── */}
            {unassigned.length > 0 && (
              <div className="mt-10 w-full max-w-2xl">
                <div className="flex items-center gap-2 mb-3 px-1">
                  <Users size={13} className="text-muted-foreground" />
                  <p className="text-xs font-black text-muted-foreground uppercase tracking-wider">
                    Unassigned ({unassigned.length})
                  </p>
                  <div className="flex-1 h-px bg-border/40" />
                </div>
                <div className="flex flex-wrap gap-3 justify-start">
                  {unassigned.map(u => (
                    <PersonNode key={u.id} user={u} isAdmin={isAdmin}
                      onEdit={() => setEditUser(u)}
                      onRemove={() => setDeleteUser(u)} />
                  ))}
                </div>
              </div>
            )}

            {/* Empty state */}
            {departments.length === 0 && (
              <div className="roblox-card p-16 text-center mt-4 w-80">
                <div className="text-5xl mb-3">🏗️</div>
                <p className="font-black text-foreground text-lg">No departments yet</p>
                {isAdmin && (
                  <button onClick={() => setAddDept(true)} className="roblox-btn roblox-btn-blue mt-4 flex items-center gap-2 mx-auto">
                    <Plus size={14} /> Add First Department
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Modals ── */}
      <AnimatePresence>
        {addDept      && <DeptModal onClose={() => setAddDept(false)} onSaved={() => { setAddDept(false); showToast("✅ Department created!"); load(); }} />}
        {editDept     && <DeptModal existing={editDept} onClose={() => setEditDept(null)} onSaved={() => { setEditDept(null); showToast("✅ Updated!"); load(); }} />}
        {deleteDept   && <ConfirmDelete label={deleteDept.name} onClose={() => setDeleteDept(null)} onConfirm={() => doDeleteDept(deleteDept)} />}
        {assignDept   && <AssignEmployeeModal dept={assignDept} allUsers={users} onClose={() => setAssignDept(null)} onAssigned={() => { setAssignDept(null); showToast("✅ Employee assigned!"); load(); }} />}
        {createUser   && <CreateUserModal departments={departments} defaultDeptId={createUser.deptId} onClose={() => setCreateUser(null)} onSaved={() => { setCreateUser(null); showToast("✅ Employee created!"); load(); }} />}
        {editUser     && <EditUserModal user={editUser} departments={departments} isAdmin={isAdmin} onClose={() => setEditUser(null)} onSaved={() => { setEditUser(null); showToast("✅ Saved!"); load(); }} />}
        {deleteUser   && <ConfirmDelete label={deleteUser.username} onClose={() => setDeleteUser(null)} onConfirm={() => doDeleteUser(deleteUser)} />}
        {unassignUser && <ConfirmDelete label={`Remove ${unassignUser.username} from department?`} onClose={() => setUnassignUser(null)} onConfirm={() => doUnassignUser(unassignUser)} />}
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
