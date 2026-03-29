import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus, Edit2, Trash2, X, Save, Building2, Users, Shield, Crown, User,
  ChevronDown, ChevronUp, UserPlus,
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
function roleBadgeStyle(role: string) {
  return role === "SUPER_ADMIN"
    ? "bg-violet-500/20 text-violet-300 border-violet-500/30"
    : role === "MANAGER"
    ? "bg-amber-500/20 text-amber-300 border-amber-500/30"
    : "bg-sky-500/15 text-sky-300 border-sky-500/25";
}

const DEPT_PALETTE = [
  { border: "border-violet-500/40", header: "from-violet-500/20 to-violet-500/5", dot: "bg-violet-400", text: "text-violet-300", badge: "bg-violet-500/15 border-violet-500/30 text-violet-300" },
  { border: "border-blue-500/40",   header: "from-blue-500/20 to-blue-500/5",   dot: "bg-blue-400",   text: "text-blue-300",   badge: "bg-blue-500/15 border-blue-500/30 text-blue-300" },
  { border: "border-emerald-500/40",header: "from-emerald-500/20 to-emerald-500/5",dot: "bg-emerald-400",text: "text-emerald-300",badge: "bg-emerald-500/15 border-emerald-500/30 text-emerald-300" },
  { border: "border-amber-500/40",  header: "from-amber-500/20 to-amber-500/5",  dot: "bg-amber-400",  text: "text-amber-300",  badge: "bg-amber-500/15 border-amber-500/30 text-amber-300" },
  { border: "border-red-500/40",    header: "from-red-500/20 to-red-500/5",    dot: "bg-red-400",    text: "text-red-300",    badge: "bg-red-500/15 border-red-500/30 text-red-300" },
  { border: "border-pink-500/40",   header: "from-pink-500/20 to-pink-500/5",   dot: "bg-pink-400",   text: "text-pink-300",   badge: "bg-pink-500/15 border-pink-500/30 text-pink-300" },
  { border: "border-cyan-500/40",   header: "from-cyan-500/20 to-cyan-500/5",   dot: "bg-cyan-400",   text: "text-cyan-300",   badge: "bg-cyan-500/15 border-cyan-500/30 text-cyan-300" },
  { border: "border-orange-500/40", header: "from-orange-500/20 to-orange-500/5", dot: "bg-orange-400", text: "text-orange-300", badge: "bg-orange-500/15 border-orange-500/30 text-orange-300" },
];

// ─── Avatar Picker ────────────────────────────────────────────────────────────
const QUICK_AVATARS = ["🧙","🦸","🥷","🧑‍🚀","🧑‍💻","🦊","🐉","🦄","🤖","🧜",
  "💼","🌟","🦁","🤝","⭐","🔑","📊","📋","🎯","📈",
  "💫","🌸","🎓","🔎","🔍","⚖️","🏛️","📁","📝","👑"];

function AvatarPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [custom, setCustom] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {QUICK_AVATARS.map(e => (
          <button key={e} type="button" onClick={() => onChange(e)}
            className={cn("w-8 h-8 rounded-lg text-lg flex items-center justify-center transition-all",
              value === e ? "bg-primary/20 ring-2 ring-primary scale-110" : "bg-white/5 hover:bg-white/10")}>
            {e}
          </button>
        ))}
      </div>
      <div className="flex gap-2 items-center">
        <input className="rpg-input text-sm w-24 text-center text-lg" placeholder="✏️ custom" value={custom}
          onChange={e => { setCustom(e.target.value); if (e.target.value) onChange(e.target.value); }} maxLength={4} />
        <span className="text-xs text-muted-foreground">or type any emoji</span>
        {value && <span className="text-2xl">{value}</span>}
      </div>
    </div>
  );
}

// ─── User Modal ───────────────────────────────────────────────────────────────
function UserModal({ existing, departments, defaultDeptId, onClose, onSaved }: {
  existing?: OrgUser; departments: Department[]; defaultDeptId?: number; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState({
    username: existing?.username ?? "", email: existing?.email ?? "", password: "",
    role: existing?.role ?? "EMPLOYEE",
    departmentId: existing?.departmentId ?? defaultDeptId ?? ("" as number | ""),
    avatarEmoji: existing?.avatarEmoji ?? "🧑‍💻",
    birthday: existing?.birthday ?? "", workStartDate: existing?.workStartDate ?? "",
    employmentStatus: existing?.employmentStatus ?? "ACTIVE", clientName: existing?.clientName ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"profile"|"position"|"personal">("profile");
  const set = (k: string, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  async function submit() {
    if (!form.username.trim()) return setError("Username is required");
    if (!form.email.trim()) return setError("Email is required");
    if (!existing && !form.password) return setError("Password is required for new employees");
    if (form.password && form.password.length < 6) return setError("Password must be at least 6 characters");
    setBusy(true); setError("");
    try {
      const url = existing ? `${BASE}api/users/${existing.id}` : `${BASE}api/users`;
      const body = existing
        ? { username: form.username, email: form.email, ...(form.password ? { password: form.password } : {}),
            role: form.role, departmentId: form.departmentId || null, avatarEmoji: form.avatarEmoji,
            birthday: form.birthday || null, workStartDate: form.workStartDate || null,
            employmentStatus: form.employmentStatus, clientName: form.clientName || null }
        : { username: form.username, email: form.email, password: form.password,
            role: form.role, departmentId: form.departmentId || null, avatarEmoji: form.avatarEmoji };
      const res = await fetch(url, { method: existing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed");
      onSaved();
    } finally { setBusy(false); }
  }

  const TABS = [{ id: "profile", label: "👤 Profile" }, { id: "position", label: "💼 Position" }, { id: "personal", label: "📋 Details" }] as const;

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-lg z-10 overflow-hidden" initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9 }}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="text-2xl">{form.avatarEmoji}</div>
            <div>
              <h2 className="font-black text-base text-foreground">{existing ? `Edit: ${existing.username}` : "➕ Add Employee"}</h2>
              {existing && <p className="text-xs text-muted-foreground">{existing.email}</p>}
            </div>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={20} /></button>
        </div>
        {existing && (
          <div className="flex border-b border-border px-6">
            {TABS.map(t => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={cn("px-3 py-2.5 text-xs font-black transition-colors border-b-2 -mb-px",
                  tab === t.id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
                {t.label}
              </button>
            ))}
          </div>
        )}
        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          {(tab === "profile" || !existing) && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Full Name *</label>
                  <input className="rpg-input text-sm" value={form.username} onChange={e => set("username", e.target.value)} placeholder="e.g. Raed Hamdan" />
                </div>
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Email *</label>
                  <input className="rpg-input text-sm" type="email" value={form.email} onChange={e => set("email", e.target.value)} placeholder="name@nextwo.com" />
                </div>
              </div>
              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">{existing ? "Reset Password (leave blank to keep)" : "Password *"}</label>
                <input className="rpg-input text-sm" type="password" value={form.password} onChange={e => set("password", e.target.value)}
                  placeholder={existing ? "Enter new password to reset…" : "Minimum 6 characters"} />
              </div>
              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Avatar</label>
                <AvatarPicker value={form.avatarEmoji} onChange={v => set("avatarEmoji", v)} />
              </div>
            </>
          )}
          {tab === "position" && existing && (
            <>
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
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Employment Status</label>
                  <select className="rpg-input text-sm" value={form.employmentStatus} onChange={e => set("employmentStatus", e.target.value)}>
                    <option value="ACTIVE">Active</option>
                    <option value="ON_HOLD">On Hold</option>
                    <option value="RESIGNED">Resigned</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Work Start Date</label>
                  <input className="rpg-input text-sm" type="date" value={form.workStartDate} onChange={e => set("workStartDate", e.target.value)} />
                </div>
              </div>
              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Client Name (if external)</label>
                <input className="rpg-input text-sm" value={form.clientName} onChange={e => set("clientName", e.target.value)} placeholder="e.g. Company XYZ" />
              </div>
            </>
          )}
          {tab === "personal" && existing && (
            <>
              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Date of Birth</label>
                <input className="rpg-input text-sm" type="date" value={form.birthday} onChange={e => set("birthday", e.target.value)} />
              </div>
              <div className="roblox-card p-4 bg-white/2 space-y-2">
                <p className="text-xs font-black text-muted-foreground uppercase tracking-wider">System Info (read-only)</p>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div><span className="text-muted-foreground">Level:</span> <span className="font-bold text-foreground">{(existing as any).level ?? 1}</span></div>
                  <div><span className="text-muted-foreground">XP:</span> <span className="font-bold text-foreground">{(existing as any).xp ?? 0}</span></div>
                  <div><span className="text-muted-foreground">Gold:</span> <span className="font-bold text-foreground">{(existing as any).goldBalance ?? 100} 🪙</span></div>
                  <div><span className="text-muted-foreground">Streak:</span> <span className="font-bold text-foreground">{(existing as any).currentStreak ?? 0} 🔥</span></div>
                  <div><span className="text-muted-foreground">Points:</span> <span className="font-bold text-foreground">{(existing as any).recognitionPoints ?? 0} ⭐</span></div>
                  <div><span className="text-muted-foreground">Title:</span> <span className="font-bold text-foreground">{(existing as any).title ?? "Newbie"}</span></div>
                </div>
              </div>
            </>
          )}
          {!existing && (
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
          )}
          {error && (
            <div className="flex items-center gap-2 text-destructive text-sm font-bold bg-destructive/10 rounded-xl px-3 py-2">
              ⚠️ {error}
            </div>
          )}
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Saving…" : existing ? "Save All Changes" : "Create Employee"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Dept Modal ───────────────────────────────────────────────────────────────
function DeptModal({ existing, onClose, onSaved }: { existing?: Department; onClose: () => void; onSaved: () => void; }) {
  const [name, setName] = useState(existing?.name ?? "");
  const [desc, setDesc] = useState(existing?.description ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!name.trim()) return setError("Name is required");
    setBusy(true); setError("");
    try {
      const url = existing ? `${BASE}api/departments/${existing.id}` : `${BASE}api/departments`;
      const res = await fetch(url, { method: existing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ name, description: desc }) });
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
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Name *</label>
            <input className="rpg-input text-sm" value={name} onChange={e => setName(e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Description</label>
            <textarea rows={2} className="rpg-input w-full resize-none text-sm" value={desc} onChange={e => setDesc(e.target.value)} />
          </div>
          {error && <p className="text-destructive text-sm font-bold">{error}</p>}
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Saving…" : existing ? "Save Changes" : "Create"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Confirm Delete ───────────────────────────────────────────────────────────
function ConfirmDeleteModal({ label, onClose, onConfirm }: { label: string; onClose: () => void; onConfirm: () => Promise<void>; }) {
  const [busy, setBusy] = useState(false);
  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-sm z-10 p-6 text-center" initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}>
        <div className="text-4xl mb-3">⚠️</div>
        <h2 className="font-black text-lg text-foreground mb-2">Confirm Delete</h2>
        <p className="text-sm text-muted-foreground mb-5">Remove <strong className="text-foreground">{label}</strong>? This cannot be undone.</p>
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

// ─── Member Row ───────────────────────────────────────────────────────────────
function MemberRow({ user, isAdmin, onEdit, onDelete }: {
  user: OrgUser; isAdmin: boolean; onEdit: () => void; onDelete: () => void;
}) {
  return (
    <div className="group flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/5 transition-colors">
      <div className={cn("w-8 h-8 rounded-xl flex items-center justify-center text-sm shrink-0",
        user.role === "MANAGER" || user.role === "SUPER_ADMIN" ? "bg-amber-500/15" : "bg-white/5")}>
        {user.avatarEmoji}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-black text-foreground truncate">{user.username}</span>
          <span className={cn("inline-flex items-center gap-0.5 text-[9px] font-black px-1 py-0.5 rounded-full border", roleBadgeStyle(user.role))}>
            {user.role === "MANAGER" ? <Crown size={7} /> : user.role === "SUPER_ADMIN" ? <Shield size={7} /> : <User size={7} />}
            {roleLabel(user.role)}
          </span>
          {user.clientName && (
            <span className="text-[9px] text-cyan-400/80 bg-cyan-500/10 border border-cyan-500/20 px-1 py-0.5 rounded-full font-bold">
              {user.clientName}
            </span>
          )}
        </div>
        <p className="text-[10px] text-muted-foreground truncate">{user.email}</p>
      </div>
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
  );
}

// ─── Department Card ─────────────────────────────────────────────────────────
function DeptCard({ dept, members, palette, isAdmin, onEditUser, onDeleteUser, onAddUser, onEditDept, onDeleteDept, index }: {
  dept: Department; members: OrgUser[]; palette: typeof DEPT_PALETTE[number];
  isAdmin: boolean; onEditUser: (u: OrgUser) => void; onDeleteUser: (u: OrgUser) => void;
  onAddUser: () => void; onEditDept: () => void; onDeleteDept: () => void; index: number;
}) {
  const [collapsed, setCollapsed] = useState(false);

  const managers  = members.filter(u => u.role === "MANAGER" || u.role === "SUPER_ADMIN");
  const employees = members.filter(u => u.role === "EMPLOYEE");

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
      className={cn("roblox-card overflow-hidden border", palette.border)}>

      {/* ── Card header ── */}
      <div className={cn("bg-gradient-to-br px-4 py-3", palette.header)}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={cn("w-2 h-2 rounded-full shrink-0", palette.dot)} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Building2 size={13} className={palette.text} />
                <span className={cn("text-sm font-black truncate", palette.text)}>{dept.name}</span>
              </div>
              {dept.description && (
                <p className="text-[10px] text-muted-foreground/70 truncate mt-0.5">{dept.description}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className={cn("text-[10px] font-black px-2 py-0.5 rounded-full border", palette.badge)}>
              {members.length} member{members.length !== 1 ? "s" : ""}
            </span>
            {isAdmin && (
              <>
                <button onClick={onEditDept} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-muted-foreground hover:text-foreground transition-colors">
                  <Edit2 size={11} />
                </button>
                <button onClick={onDeleteDept} className="p-1.5 rounded-lg bg-white/10 hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition-colors">
                  <Trash2 size={11} />
                </button>
              </>
            )}
            <button onClick={() => setCollapsed(c => !c)}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-muted-foreground hover:text-foreground transition-colors">
              {collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
            </button>
          </div>
        </div>
      </div>

      {/* ── Card body ── */}
      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}>
            <div className="p-3 space-y-1">

              {/* Managers section */}
              {managers.length > 0 && (
                <div className="mb-2">
                  <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/60 px-3 mb-1">Leadership</p>
                  {managers.map(u => (
                    <MemberRow key={u.id} user={u} isAdmin={isAdmin}
                      onEdit={() => onEditUser(u)} onDelete={() => onDeleteUser(u)} />
                  ))}
                </div>
              )}

              {/* Divider */}
              {managers.length > 0 && employees.length > 0 && (
                <div className="h-px bg-border/50 mx-3 my-1" />
              )}

              {/* Employees section */}
              {employees.length > 0 && (
                <div>
                  <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/60 px-3 mb-1">Team Members</p>
                  {employees.map(u => (
                    <MemberRow key={u.id} user={u} isAdmin={isAdmin}
                      onEdit={() => onEditUser(u)} onDelete={() => onDeleteUser(u)} />
                  ))}
                </div>
              )}

              {/* Empty */}
              {members.length === 0 && (
                <p className="text-center text-xs text-muted-foreground/50 py-3">No members assigned</p>
              )}

              {/* Add member */}
              {isAdmin && (
                <div className="pt-1">
                  <button onClick={onAddUser}
                    className="w-full flex items-center justify-center gap-1.5 text-[10px] font-black text-muted-foreground/60
                      hover:text-muted-foreground transition-colors border border-dashed border-white/10 hover:border-white/20
                      rounded-lg px-3 py-1.5">
                    <UserPlus size={11} /> Add Member
                  </button>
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
export function CompanyStructurePage() {
  const { user } = useAuth();
  const isAdmin  = user?.role === "SUPER_ADMIN";

  const [users, setUsers]             = useState<OrgUser[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading]         = useState(true);

  const [addDept,    setAddDept]    = useState(false);
  const [editDept,   setEditDept]   = useState<Department | null>(null);
  const [deleteDept, setDeleteDept] = useState<Department | null>(null);
  const [addUser,    setAddUser]    = useState<{ deptId?: number } | null>(null);
  const [editUser,   setEditUser]   = useState<OrgUser | null>(null);
  const [deleteUser, setDeleteUser] = useState<OrgUser | null>(null);
  const [toast,      setToast]      = useState<string | null>(null);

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

  async function confirmDeleteUser(u: OrgUser) {
    await fetch(`${BASE}api/users/${u.id}`, { method: "DELETE", credentials: "include" });
    showToast(`🗑️ ${u.username} removed`); setDeleteUser(null); load();
  }
  async function confirmDeleteDept(d: Department) {
    await fetch(`${BASE}api/departments/${d.id}`, { method: "DELETE", credentials: "include" });
    showToast(`🗑️ ${d.name} deleted`); setDeleteDept(null); load();
  }

  return (
    <div className="space-y-6 pb-12">

      {/* ── Header ── */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground">🏢 Company Structure</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {departments.length} department{departments.length !== 1 ? "s" : ""} · {users.length} employees
          </p>
        </div>
        {isAdmin && (
          <div className="flex gap-2">
            <button onClick={() => setAddUser({})} className="roblox-btn roblox-btn-ghost flex items-center gap-2">
              <UserPlus size={15} /> Add Employee
            </button>
            <button onClick={() => setAddDept(true)} className="roblox-btn roblox-btn-blue flex items-center gap-2">
              <Plus size={15} /> Add Department
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-24"><div className="text-5xl animate-bounce">🏢</div></div>
      ) : (
        <>
          {/* ── Company Root Card ── */}
          <div className="roblox-card border border-primary/30 bg-gradient-to-br from-primary/10 to-violet-600/5 p-4">
            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex items-center gap-3">
                <span className="text-3xl">🏰</span>
                <div>
                  <p className="text-base font-black text-foreground">Nextwo</p>
                  <p className="text-xs text-muted-foreground">{users.length} employees · {departments.length} departments</p>
                </div>
              </div>
              {admins.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {admins.map(a => (
                    <div key={a.id} className="group flex items-center gap-2 px-3 py-1.5 rounded-xl bg-violet-500/10 border border-violet-500/25 hover:bg-violet-500/15 transition-colors relative">
                      <span className="text-base">{a.avatarEmoji}</span>
                      <div>
                        <div className="flex items-center gap-1">
                          <Shield size={9} className="text-violet-400" />
                          <span className="text-xs font-black text-violet-300">{a.username}</span>
                        </div>
                        <p className="text-[10px] text-muted-foreground">{a.email}</p>
                      </div>
                      {isAdmin && (
                        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity ml-1">
                          <button onClick={() => setEditUser(a)} className="p-1 rounded bg-white/10 hover:bg-white/20 text-muted-foreground hover:text-foreground transition-colors">
                            <Edit2 size={9} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ── Department Cards Grid ── */}
          {departments.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {departments.map((dept, i) => {
                const palette = DEPT_PALETTE[i % DEPT_PALETTE.length];
                return (
                  <DeptCard
                    key={dept.id}
                    dept={dept}
                    members={deptMembers(dept.id)}
                    palette={palette}
                    isAdmin={isAdmin}
                    index={i}
                    onEditUser={setEditUser}
                    onDeleteUser={setDeleteUser}
                    onAddUser={() => setAddUser({ deptId: dept.id })}
                    onEditDept={() => setEditDept(dept)}
                    onDeleteDept={() => setDeleteDept(dept)}
                  />
                );
              })}
            </div>
          ) : (
            <div className="roblox-card p-16 text-center w-full max-w-sm mx-auto">
              <div className="text-5xl mb-3">🏗️</div>
              <p className="font-black text-foreground text-lg">No departments yet</p>
              <p className="text-sm text-muted-foreground mt-1">
                {isAdmin ? "Add your first department to build the org chart." : "Setup in progress."}
              </p>
              {isAdmin && (
                <button onClick={() => setAddDept(true)} className="roblox-btn roblox-btn-blue mt-5 flex items-center gap-2 mx-auto">
                  <Plus size={15} /> Add First Department
                </button>
              )}
            </div>
          )}

          {/* ── Unassigned ── */}
          {unassigned.length > 0 && (
            <div className="roblox-card p-4">
              <div className="flex items-center gap-2 mb-3">
                <Users size={14} className="text-muted-foreground" />
                <p className="text-xs font-black text-muted-foreground uppercase tracking-wider">
                  Unassigned ({unassigned.length})
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                {unassigned.map(u => (
                  <MemberRow key={u.id} user={u} isAdmin={isAdmin}
                    onEdit={() => setEditUser(u)} onDelete={() => setDeleteUser(u)} />
                ))}
              </div>
            </div>
          )}

          {/* ── Stats bar ── */}
          {departments.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
              {departments.map((d, i) => {
                const p = DEPT_PALETTE[i % DEPT_PALETTE.length];
                const count = deptMembers(d.id).length;
                return (
                  <div key={d.id} className={cn("flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-black bg-card", p.border)}>
                    <div className={cn("w-2 h-2 rounded-full", p.dot)} />
                    <span className="text-foreground">{d.name}</span>
                    <span className="text-muted-foreground">{count}</span>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ── Modals ── */}
      <AnimatePresence>
        {addDept    && <DeptModal onClose={() => setAddDept(false)} onSaved={() => { setAddDept(false); showToast("✅ Department created!"); load(); }} />}
        {editDept   && <DeptModal existing={editDept} onClose={() => setEditDept(null)} onSaved={() => { setEditDept(null); showToast("✅ Updated!"); load(); }} />}
        {deleteDept && <ConfirmDeleteModal label={deleteDept.name} onClose={() => setDeleteDept(null)} onConfirm={() => confirmDeleteDept(deleteDept)} />}
        {addUser    && <UserModal departments={departments} defaultDeptId={addUser.deptId} onClose={() => setAddUser(null)} onSaved={() => { setAddUser(null); showToast("✅ Employee added!"); load(); }} />}
        {editUser   && <UserModal existing={editUser} departments={departments} onClose={() => setEditUser(null)} onSaved={() => { setEditUser(null); showToast("✅ Updated!"); load(); }} />}
        {deleteUser && <ConfirmDeleteModal label={deleteUser.username} onClose={() => setDeleteUser(null)} onConfirm={() => confirmDeleteUser(deleteUser)} />}
      </AnimatePresence>

      {/* ── Toast ── */}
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
