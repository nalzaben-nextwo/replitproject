import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Edit2, Trash2, X, Save, Building2, Users, Shield, Crown, User, ChevronDown } from "lucide-react";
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
  jobTitle?: string;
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
  { border: "border-violet-500/40", header: "bg-violet-500/20", dot: "bg-violet-400", text: "text-violet-300", line: "#7c3aed" },
  { border: "border-blue-500/40",   header: "bg-blue-500/20",   dot: "bg-blue-400",   text: "text-blue-300",   line: "#2563eb" },
  { border: "border-emerald-500/40",header: "bg-emerald-500/20",dot: "bg-emerald-400",text: "text-emerald-300",line: "#059669" },
  { border: "border-amber-500/40",  header: "bg-amber-500/20",  dot: "bg-amber-400",  text: "text-amber-300",  line: "#d97706" },
  { border: "border-red-500/40",    header: "bg-red-500/20",    dot: "bg-red-400",    text: "text-red-300",    line: "#dc2626" },
  { border: "border-pink-500/40",   header: "bg-pink-500/20",   dot: "bg-pink-400",   text: "text-pink-300",   line: "#db2777" },
  { border: "border-cyan-500/40",   header: "bg-cyan-500/20",   dot: "bg-cyan-400",   text: "text-cyan-300",   line: "#0891b2" },
  { border: "border-orange-500/40", header: "bg-orange-500/20", dot: "bg-orange-400", text: "text-orange-300", line: "#ea580c" },
];

// ─── Node Card ────────────────────────────────────────────────────────────────
const NODE_W = 176; // px (w-44)

function PersonNode({
  user, palette, isAdmin, onEdit, onDelete,
}: {
  user: OrgUser;
  palette: typeof DEPT_PALETTE[number];
  isAdmin: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="group relative" style={{ width: NODE_W }}>
      <div className={cn(
        "rounded-2xl border px-3 py-2.5 transition-all bg-card hover:bg-card/80",
        user.role === "MANAGER" || user.role === "SUPER_ADMIN" ? palette.border : "border-border"
      )}>
        {/* Role badge */}
        <span className={cn("inline-flex items-center gap-1 text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full border mb-1.5", roleBadgeStyle(user.role))}>
          {user.role === "SUPER_ADMIN" ? <Shield size={8} /> : user.role === "MANAGER" ? <Crown size={8} /> : <User size={8} />}
          {roleLabel(user.role)}
        </span>
        <div className="flex items-center gap-2">
          <div className={cn("w-8 h-8 rounded-xl flex items-center justify-center text-base shrink-0", user.role !== "EMPLOYEE" ? palette.header : "bg-white/5")}>
            {user.avatarEmoji}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-black text-foreground truncate leading-tight">{user.username}</p>
            <p className="text-[10px] text-muted-foreground truncate">{user.jobTitle || user.email.split("@")[0]}</p>
          </div>
        </div>
      </div>
      {/* Edit controls — hover */}
      {isAdmin && (
        <div className="absolute -top-2 -right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10">
          <button onClick={onEdit} className="w-6 h-6 rounded-full bg-background border border-border flex items-center justify-center text-muted-foreground hover:text-foreground shadow-md transition-colors">
            <Edit2 size={10} />
          </button>
          <button onClick={onDelete} className="w-6 h-6 rounded-full bg-background border border-border flex items-center justify-center text-muted-foreground hover:text-red-400 shadow-md transition-colors">
            <Trash2 size={10} />
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Connecting lines helpers ─────────────────────────────────────────────────
const LINE = "bg-border";
const VERT_H = 28; // px height of vertical connectors

function VLine({ h = VERT_H }: { h?: number }) {
  return <div className={cn("w-px mx-auto", LINE)} style={{ height: h }} />;
}

function HChildrenRow({ count, nodeW = NODE_W, gap = 20 }: { count: number; nodeW?: number; gap?: number }) {
  if (count <= 1) return null;
  const half = nodeW / 2;
  return (
    <div className="relative w-full" style={{ height: 1 }}>
      <div className={cn("absolute top-0 h-px", LINE)} style={{ left: half, right: half }} />
    </div>
  );
}

// ─── Department sub-tree ──────────────────────────────────────────────────────
function DeptSubtree({
  dept, members, palette, isAdmin, onEditUser, onDeleteUser, onAddUser, onEditDept, onDeleteDept,
}: {
  dept: Department;
  members: OrgUser[];
  palette: typeof DEPT_PALETTE[number];
  isAdmin: boolean;
  onEditUser: (u: OrgUser) => void;
  onDeleteUser: (u: OrgUser) => void;
  onAddUser: () => void;
  onEditDept: () => void;
  onDeleteDept: () => void;
}) {
  const managers  = members.filter(u => u.role === "MANAGER");
  const admins    = members.filter(u => u.role === "SUPER_ADMIN");
  const leaders   = [...admins, ...managers];
  const employees = members.filter(u => u.role === "EMPLOYEE");

  const gap = 16; // px between sibling nodes

  // Width of a row of n nodes
  const rowW = (n: number) => n * NODE_W + (n - 1) * gap;

  return (
    <div className="flex flex-col items-center">
      {/* ── Department header node ── */}
      <div className="group relative" style={{ width: NODE_W }}>
        <div className={cn("rounded-2xl border px-3 py-2.5 text-center", palette.border, palette.header)}>
          <div className={cn("text-[9px] font-black uppercase tracking-wider mb-1", palette.text)}>Department</div>
          <div className="flex items-center justify-center gap-1.5">
            <Building2 size={13} className={palette.text} />
            <span className="text-xs font-black text-foreground">{dept.name}</span>
          </div>
          <p className="text-[9px] text-muted-foreground mt-0.5">{members.length} member{members.length !== 1 ? "s" : ""}</p>
        </div>
        {isAdmin && (
          <div className="absolute -top-2 -right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10">
            <button onClick={onEditDept} className="w-6 h-6 rounded-full bg-background border border-border flex items-center justify-center text-muted-foreground hover:text-foreground shadow-md transition-colors">
              <Edit2 size={10} />
            </button>
            <button onClick={onDeleteDept} className="w-6 h-6 rounded-full bg-background border border-border flex items-center justify-center text-muted-foreground hover:text-red-400 shadow-md transition-colors">
              <Trash2 size={10} />
            </button>
          </div>
        )}
      </div>

      {/* ── Leaders row ── */}
      {leaders.length > 0 && (
        <>
          <VLine />
          {leaders.length > 1 && (
            <div style={{ width: rowW(leaders.length) }}>
              <div className={cn("h-px w-full", LINE)} style={{ marginLeft: NODE_W / 2, marginRight: NODE_W / 2, width: `calc(100% - ${NODE_W}px)` }} />
            </div>
          )}
          <div className="flex items-start" style={{ gap }}>
            {leaders.map((u, i) => (
              <div key={u.id} className="flex flex-col items-center">
                {leaders.length > 1 && <VLine />}
                <PersonNode user={u} palette={palette} isAdmin={isAdmin} onEdit={() => onEditUser(u)} onDelete={() => onDeleteUser(u)} />
              </div>
            ))}
          </div>
        </>
      )}

      {/* ── Employees row ── */}
      {employees.length > 0 && (
        <>
          <VLine />
          {/* horizontal span line */}
          {employees.length > 1 && (
            <div className={cn("h-px", LINE)} style={{ width: rowW(employees.length) - NODE_W }} />
          )}
          <div className="flex items-start" style={{ gap }}>
            {employees.map(u => (
              <div key={u.id} className="flex flex-col items-center">
                {employees.length > 1 && <VLine />}
                <PersonNode user={u} palette={palette} isAdmin={isAdmin} onEdit={() => onEditUser(u)} onDelete={() => onDeleteUser(u)} />
              </div>
            ))}
          </div>
        </>
      )}

      {/* ── Empty dept ── */}
      {members.length === 0 && (
        <div className="flex flex-col items-center">
          <VLine />
          <div className="rounded-xl border border-dashed border-border px-4 py-2 text-[10px] text-muted-foreground/50" style={{ width: NODE_W }}>No members</div>
        </div>
      )}

      {/* ── Add member button ── */}
      {isAdmin && (
        <div className="mt-3">
          <button onClick={onAddUser}
            className="flex items-center gap-1 text-[10px] font-black text-muted-foreground/60 hover:text-muted-foreground transition-colors border border-dashed border-white/10 hover:border-white/20 rounded-lg px-2 py-1">
            <Plus size={10} /> Add Member
          </button>
        </div>
      )}
    </div>
  );
}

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
        <input
          className="rpg-input text-sm w-24 text-center text-lg"
          placeholder="✏️ custom"
          value={custom}
          onChange={e => { setCustom(e.target.value); if (e.target.value) onChange(e.target.value); }}
          maxLength={4}
        />
        <span className="text-xs text-muted-foreground">or type any emoji</span>
        {value && <span className="text-2xl">{value}</span>}
      </div>
    </div>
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
    username:         existing?.username         ?? "",
    email:            existing?.email            ?? "",
    password:         "",
    role:             existing?.role             ?? "EMPLOYEE",
    departmentId:     existing?.departmentId     ?? defaultDeptId ?? ("" as number | ""),
    avatarEmoji:      existing?.avatarEmoji      ?? "🧑‍💻",
    jobTitle:         existing?.jobTitle         ?? "",
    birthday:         existing?.birthday         ?? "",
    workStartDate:    existing?.workStartDate    ?? "",
    employmentStatus: existing?.employmentStatus ?? "ACTIVE",
    clientName:       existing?.clientName       ?? "",
  });
  const [error, setError] = useState("");
  const [busy,  setBusy]  = useState(false);
  const [tab,   setTab]   = useState<"profile"|"position"|"personal">("profile");

  const set = (k: string, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  async function submit() {
    if (!form.username.trim()) return setError("Username is required");
    if (!form.email.trim())    return setError("Email is required");
    if (!existing && !form.password) return setError("Password is required for new employees");
    if (form.password && form.password.length < 6) return setError("Password must be at least 6 characters");
    setBusy(true); setError("");
    try {
      const url = existing ? `${BASE}api/users/${existing.id}` : `${BASE}api/users`;
      const body = existing
        ? {
            username:         form.username,
            email:            form.email,
            ...(form.password ? { password: form.password } : {}),
            role:             form.role,
            departmentId:     form.departmentId || null,
            avatarEmoji:      form.avatarEmoji,
            jobTitle:         form.jobTitle,
            birthday:         form.birthday   || null,
            workStartDate:    form.workStartDate || null,
            employmentStatus: form.employmentStatus,
            clientName:       form.clientName  || null,
          }
        : {
            username:    form.username,
            email:       form.email,
            password:    form.password,
            role:        form.role,
            departmentId: form.departmentId || null,
            avatarEmoji: form.avatarEmoji,
            jobTitle:    form.jobTitle,
          };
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

  const TABS = [
    { id: "profile",  label: "👤 Profile"  },
    { id: "position", label: "💼 Position"  },
    { id: "personal", label: "📋 Details"   },
  ] as const;

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div className="roblox-card w-full max-w-lg z-10 overflow-hidden"
        initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9 }}>

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="text-2xl">{form.avatarEmoji}</div>
            <div>
              <h2 className="font-black text-base text-foreground">
                {existing ? `Edit: ${existing.username}` : "➕ Add Employee"}
              </h2>
              {existing && <p className="text-xs text-muted-foreground">{existing.email}</p>}
            </div>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={20} /></button>
        </div>

        {/* Tabs */}
        {existing && (
          <div className="flex border-b border-border px-6">
            {TABS.map(t => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={cn("px-3 py-2.5 text-xs font-black transition-colors border-b-2 -mb-px",
                  tab === t.id
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground")}>
                {t.label}
              </button>
            ))}
          </div>
        )}

        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">

          {/* ── PROFILE TAB (or new user — all fields) ── */}
          {(tab === "profile" || !existing) && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Full Name / Username *</label>
                  <input className="rpg-input text-sm" value={form.username}
                    onChange={e => set("username", e.target.value)} placeholder="e.g. Raed Hamdan" />
                </div>
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Email Address *</label>
                  <input className="rpg-input text-sm" type="email" value={form.email}
                    onChange={e => set("email", e.target.value)} placeholder="name@nextwo.com" />
                </div>
              </div>

              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">{existing ? "Reset Password (leave blank to keep)" : "Password *"}</label>
                <input className="rpg-input text-sm" type="password" value={form.password}
                  onChange={e => set("password", e.target.value)}
                  placeholder={existing ? "Enter new password to reset…" : "Minimum 6 characters"} />
              </div>

              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Avatar / Profile Picture</label>
                <AvatarPicker value={form.avatarEmoji} onChange={v => set("avatarEmoji", v)} />
              </div>
            </>
          )}

          {/* ── POSITION TAB ── */}
          {tab === "position" && existing && (
            <>
              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Job Title / Position *</label>
                <input className="rpg-input text-sm" value={form.jobTitle}
                  onChange={e => set("jobTitle", e.target.value)}
                  placeholder="e.g. HR Operations Manager, Senior Accountant…" />
                <p className="text-[10px] text-muted-foreground mt-1">This is the real job position shown on the org chart.</p>
              </div>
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
                  <select className="rpg-input text-sm" value={form.departmentId}
                    onChange={e => set("departmentId", Number(e.target.value) || "")}>
                    <option value="">— Unassigned —</option>
                    {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Employment Status</label>
                  <select className="rpg-input text-sm" value={form.employmentStatus}
                    onChange={e => set("employmentStatus", e.target.value)}>
                    <option value="ACTIVE">Active</option>
                    <option value="ON_HOLD">On Hold</option>
                    <option value="RESIGNED">Resigned</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Work Start Date</label>
                  <input className="rpg-input text-sm" type="date" value={form.workStartDate}
                    onChange={e => set("workStartDate", e.target.value)} />
                </div>
              </div>

              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Client Name (if external / seconded)</label>
                <input className="rpg-input text-sm" value={form.clientName}
                  onChange={e => set("clientName", e.target.value)}
                  placeholder="e.g. Company XYZ (leave blank if internal)" />
              </div>
            </>
          )}

          {/* ── PERSONAL TAB ── */}
          {tab === "personal" && existing && (
            <>
              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Date of Birth</label>
                <input className="rpg-input text-sm" type="date" value={form.birthday}
                  onChange={e => set("birthday", e.target.value)} />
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

          {/* ── NEW USER — also show position fields ── */}
          {!existing && (
            <>
              <div>
                <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Job Title / Position</label>
                <input className="rpg-input text-sm" value={form.jobTitle}
                  onChange={e => set("jobTitle", e.target.value)}
                  placeholder="e.g. HR Operations Manager, Senior Accountant…" />
              </div>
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
                  <select className="rpg-input text-sm" value={form.departmentId}
                    onChange={e => set("departmentId", Number(e.target.value) || "")}>
                    <option value="">— Unassigned —</option>
                    {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="flex items-center gap-2 text-destructive text-sm font-bold bg-destructive/10 rounded-xl px-3 py-2">
              ⚠️ {error}
            </div>
          )}

          <button onClick={submit} disabled={busy}
            className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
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
      const res = await fetch(url, { method: existing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ name, description: desc }) });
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

// ─── Main Page ────────────────────────────────────────────────────────────────
export function CompanyStructurePage() {
  const { user }  = useAuth();
  const isAdmin   = user?.role === "SUPER_ADMIN";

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

  // All dept columns gap
  const DEPT_GAP = 32;
  const totalDepts = departments.length;

  return (
    <div className="space-y-6 pb-12">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground">🏢 Company Structure</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {totalDepts} department{totalDepts !== 1 ? "s" : ""} · {users.length} employees
          </p>
        </div>
        {isAdmin && (
          <button onClick={() => setAddDept(true)} className="roblox-btn roblox-btn-blue flex items-center gap-2">
            <Plus size={15} /> Add Department
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-24"><div className="text-5xl animate-bounce">🏢</div></div>
      ) : (
        /* ── Org Chart ─────────────────────────────────────────────────── */
        <div className="overflow-x-auto pb-4">
          <div className="inline-block min-w-full">
            <div className="flex flex-col items-center">

              {/* ── COMPANY ROOT ────────────────────────────────────────── */}
              <div style={{ width: NODE_W + 40 }}>
                <div className="rounded-2xl border border-primary/30 bg-gradient-to-b from-primary/15 to-violet-600/10 px-4 py-3 text-center">
                  <div className="text-[9px] font-black uppercase tracking-widest text-primary/70 mb-1">Company</div>
                  <div className="flex items-center justify-center gap-2">
                    <span className="text-2xl">🏰</span>
                    <div>
                      <p className="text-sm font-black text-foreground">Nextwo</p>
                      <p className="text-[10px] text-muted-foreground">{users.length} employees</p>
                    </div>
                  </div>
                  {/* Admin badges */}
                  {admins.length > 0 && (
                    <div className="flex flex-wrap gap-1 justify-center mt-2">
                      {admins.map(a => (
                        <span key={a.id} className="inline-flex items-center gap-1 text-[9px] font-black text-violet-300 bg-violet-500/15 border border-violet-500/25 px-1.5 py-0.5 rounded-full">
                          <Shield size={8} /> {a.username}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* ── CONNECTOR: root → departments ───────────────────────── */}
              {departments.length > 0 && (
                <>
                  <VLine h={32} />
                  {/* Horizontal bar spanning all departments */}
                  {departments.length > 1 && (
                    <div className={cn("h-px", LINE)}
                      style={{ width: Math.max(0, departments.length - 1) * (NODE_W + DEPT_GAP) }} />
                  )}
                </>
              )}

              {/* ── DEPARTMENTS ROW ──────────────────────────────────────── */}
              {departments.length > 0 && (
                <div className="flex items-start" style={{ gap: DEPT_GAP }}>
                  {departments.map((dept, i) => {
                    const palette = DEPT_PALETTE[i % DEPT_PALETTE.length];
                    const members = deptMembers(dept.id);
                    return (
                      <motion.div key={dept.id}
                        initial={{ opacity: 0, y: 16 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.06 }}
                        className="flex flex-col items-center">
                        {/* Connector line down to dept node */}
                        <VLine h={32} />
                        <DeptSubtree
                          dept={dept}
                          members={members}
                          palette={palette}
                          isAdmin={isAdmin}
                          onEditUser={setEditUser}
                          onDeleteUser={setDeleteUser}
                          onAddUser={() => setAddUser({ deptId: dept.id })}
                          onEditDept={() => setEditDept(dept)}
                          onDeleteDept={() => setDeleteDept(dept)}
                        />
                      </motion.div>
                    );
                  })}
                </div>
              )}

              {/* ── EMPTY STATE ──────────────────────────────────────────── */}
              {departments.length === 0 && (
                <div className="roblox-card p-16 text-center mt-6 w-full max-w-sm">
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

              {/* ── UNASSIGNED ───────────────────────────────────────────── */}
              {unassigned.length > 0 && (
                <div className="mt-10 w-full">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="flex-1 h-px bg-border" />
                    <p className="text-xs font-black text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                      <Users size={12} /> Unassigned ({unassigned.length})
                    </p>
                    <div className="flex-1 h-px bg-border" />
                  </div>
                  <div className="flex flex-wrap gap-3 justify-center">
                    {unassigned.map(u => (
                      <div key={u.id} className="group flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border border-border bg-white/3 hover:border-white/15 transition-colors relative">
                        <div className="w-8 h-8 rounded-xl bg-white/5 flex items-center justify-center text-base">{u.avatarEmoji}</div>
                        <div>
                          <p className="text-xs font-black text-foreground">{u.username}</p>
                          <p className="text-[10px] text-muted-foreground">{u.email}</p>
                        </div>
                        {isAdmin && (
                          <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity ml-1">
                            <button onClick={() => setEditUser(u)} className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-muted-foreground hover:text-foreground transition-colors"><Edit2 size={10} /></button>
                            <button onClick={() => setDeleteUser(u)} className="p-1.5 rounded-lg bg-white/5 hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition-colors"><Trash2 size={10} /></button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Department Summary Bar ──────────────────────────────────────── */}
      {!loading && departments.length > 0 && (
        <div className="flex flex-wrap gap-2 justify-center pt-2 border-t border-border">
          {departments.map((d, i) => {
            const p = DEPT_PALETTE[i % DEPT_PALETTE.length];
            const count = deptMembers(d.id).length;
            return (
              <div key={d.id} className={cn("flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-black", p.border, "bg-card")}>
                <div className={cn("w-2 h-2 rounded-full", p.dot)} />
                <span className="text-foreground">{d.name}</span>
                <span className="text-muted-foreground">{count}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Modals ─────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {addDept && <DeptModal onClose={() => setAddDept(false)} onSaved={() => { setAddDept(false); showToast("✅ Department created!"); load(); }} />}
        {editDept && <DeptModal existing={editDept} onClose={() => setEditDept(null)} onSaved={() => { setEditDept(null); showToast("✅ Updated!"); load(); }} />}
        {deleteDept && <ConfirmDeleteModal label={deleteDept.name} onClose={() => setDeleteDept(null)} onConfirm={() => confirmDeleteDept(deleteDept)} />}
        {addUser && <UserModal departments={departments} defaultDeptId={addUser.deptId} onClose={() => setAddUser(null)} onSaved={() => { setAddUser(null); showToast("✅ Employee added!"); load(); }} />}
        {editUser && <UserModal existing={editUser} departments={departments} onClose={() => setEditUser(null)} onSaved={() => { setEditUser(null); showToast("✅ Updated!"); load(); }} />}
        {deleteUser && <ConfirmDeleteModal label={deleteUser.username} onClose={() => setDeleteUser(null)} onConfirm={() => confirmDeleteUser(deleteUser)} />}
      </AnimatePresence>

      {/* ── Toast ──────────────────────────────────────────────────────── */}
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
