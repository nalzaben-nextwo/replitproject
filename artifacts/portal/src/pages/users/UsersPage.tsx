import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import {
  Loader2, ShieldAlert, Trash2, Edit2, ShieldCheck, Plus,
  Search, Crown, Shield, User as UserIcon, Save, X,
} from "lucide-react";
import { cn } from "@/lib/utils";

const BASE = import.meta.env.BASE_URL;

// ─── Types ────────────────────────────────────────────────────────────────────
interface OrgUser {
  id: number;
  username: string;
  email: string;
  role: "SUPER_ADMIN" | "MANAGER" | "EMPLOYEE";
  departmentId: number | null;
  avatarEmoji: string;
  title: string;
  employmentStatus?: string;
  clientName?: string | null;
  birthday?: string | null;
  workStartDate?: string | null;
  position?: string | null;
  isVerified?: boolean;
  level?: number;
  xp?: number;
  goldBalance?: number;
  currentStreak?: number;
  recognitionPoints?: number;
}
interface Department { id: number; name: string; description: string | null; }

// ─── Helpers ──────────────────────────────────────────────────────────────────
function roleBadge(role: string) {
  return role === "SUPER_ADMIN"
    ? "bg-violet-500/20 text-violet-300 border-violet-500/30"
    : role === "MANAGER"
    ? "bg-amber-500/20 text-amber-300 border-amber-500/30"
    : "bg-sky-500/15 text-sky-300 border-sky-500/25";
}
function roleLabel(role: string) {
  return role === "SUPER_ADMIN" ? "Admin" : role === "MANAGER" ? "Manager" : "Employee";
}

const QUICK_AVATARS = [
  "🧙","🦸","🥷","🧑‍🚀","🧑‍💻","🦊","🐉","🦄","🤖","🧜",
  "💼","🌟","🦁","🤝","⭐","🔑","📊","📋","🎯","📈","👑","🌸","🎓","⚖️",
];

// ─── Full Edit Modal ──────────────────────────────────────────────────────────
function EditUserModal({ user, departments, isAdmin, onClose, onSaved }: {
  user: OrgUser; departments: Department[]; isAdmin: boolean;
  onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState({
    username:         user.username,
    email:            user.email,
    password:         "",
    role:             user.role as string,
    departmentId:     user.departmentId ?? ("" as number | ""),
    avatarEmoji:      user.avatarEmoji || "🧑‍💻",
    employmentStatus: user.employmentStatus ?? "ACTIVE",
    clientName:       user.clientName ?? "",
    birthday:         user.birthday ?? "",
    workStartDate:    user.workStartDate ?? "",
    position:         user.position ?? "",
    isVerified:       user.isVerified ?? false,
  });
  const [error, setBusy2] = useState("");
  const [busy, setBusy]   = useState(false);
  const [tab, setTab]     = useState<"profile" | "position" | "system">("profile");
  const set = (k: string, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  async function submit() {
    setBusy(true); setBusy2("");
    try {
      const body: Record<string, unknown> = {
        role:             form.role,
        departmentId:     form.departmentId || null,
        avatarEmoji:      form.avatarEmoji,
        employmentStatus: form.employmentStatus,
        clientName:       form.clientName || null,
        birthday:         form.birthday || null,
        workStartDate:    form.workStartDate || null,
        position:         form.position || null,
        isVerified:       form.isVerified,
      };
      if (isAdmin) {
        body.username = form.username;
        body.email    = form.email;
      }
      if (form.password) body.password = form.password;

      const res = await fetch(`${BASE}api/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) { setBusy2(data.message ?? "Failed"); return; }
      onSaved();
    } finally { setBusy(false); }
  }

  const TABS = [
    { id: "profile",  label: "👤 Profile" },
    { id: "position", label: "💼 Position" },
    { id: "system",   label: "⚙️ System" },
  ] as const;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-lg z-10 overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
          <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center text-xl shrink-0">
            {form.avatarEmoji}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-black text-base text-foreground truncate">{user.username}</p>
            <p className="text-xs text-muted-foreground truncate">{user.email}</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <X size={18} />
          </button>
        </div>

        {/* Tab strip */}
        <div className="flex border-b border-border">
          {TABS.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={cn(
                "flex-1 py-2.5 text-xs font-black transition-colors border-b-2 -mb-px",
                tab === t.id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
              )}>
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto">

          {/* ── Profile tab ── */}
          {tab === "profile" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                    Full Name
                    {!isAdmin && <span className="text-[8px] text-amber-400 font-black bg-amber-500/15 border border-amber-500/30 px-1 py-0.5 rounded-full">Admin only</span>}
                  </label>
                  <input
                    className={cn("rpg-input text-sm", !isAdmin && "opacity-50 cursor-not-allowed")}
                    value={form.username}
                    onChange={e => isAdmin && set("username", e.target.value)}
                    readOnly={!isAdmin}
                    title={!isAdmin ? "Only administrators can change names" : undefined}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                    Email
                    {!isAdmin && <span className="text-[8px] text-amber-400 font-black bg-amber-500/15 border border-amber-500/30 px-1 py-0.5 rounded-full">Admin only</span>}
                  </label>
                  <input
                    className={cn("rpg-input text-sm", !isAdmin && "opacity-50 cursor-not-allowed")}
                    type="email"
                    value={form.email}
                    onChange={e => isAdmin && set("email", e.target.value)}
                    readOnly={!isAdmin}
                    title={!isAdmin ? "Only administrators can change emails" : undefined}
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">
                  Reset Password <span className="text-muted-foreground/60 normal-case font-normal">(leave blank to keep current)</span>
                </label>
                <input className="rpg-input text-sm" type="password" value={form.password}
                  onChange={e => set("password", e.target.value)} placeholder="New password…" />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Avatar</label>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_AVATARS.map(e => (
                    <button key={e} type="button" onClick={() => set("avatarEmoji", e)}
                      className={cn("w-8 h-8 rounded-xl text-lg flex items-center justify-center transition-all",
                        form.avatarEmoji === e ? "bg-primary/20 ring-2 ring-primary scale-110" : "bg-white/5 hover:bg-white/10")}>
                      {e}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* ── Position tab ── */}
          {tab === "position" && (
            <>
              <div>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Job Title / Position</label>
                <input className="rpg-input text-sm" value={form.position}
                  onChange={e => set("position", e.target.value)} placeholder="e.g. HR Business Partner" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Role</label>
                  <select className="rpg-input text-sm" value={form.role}
                    onChange={e => set("role", e.target.value)}
                    disabled={!isAdmin}>
                    <option value="EMPLOYEE">Employee</option>
                    <option value="MANAGER">Manager</option>
                    {isAdmin && <option value="SUPER_ADMIN">Administrator</option>}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Department</label>
                  <select className="rpg-input text-sm" value={form.departmentId}
                    onChange={e => isAdmin && set("departmentId", Number(e.target.value) || "")}
                    disabled={!isAdmin}>
                    <option value="">— Unassigned —</option>
                    {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Employment Status</label>
                  <select className="rpg-input text-sm" value={form.employmentStatus}
                    onChange={e => set("employmentStatus", e.target.value)}>
                    <option value="ACTIVE">Active</option>
                    <option value="ON_HOLD">On Hold</option>
                    <option value="RESIGNED">Resigned</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Client Name</label>
                  <input className="rpg-input text-sm" value={form.clientName}
                    onChange={e => set("clientName", e.target.value)} placeholder="e.g. Company XYZ" />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Work Start Date</label>
                  <input className="rpg-input text-sm" type="date" value={form.workStartDate}
                    onChange={e => set("workStartDate", e.target.value)} />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Date of Birth</label>
                  <input className="rpg-input text-sm" type="date" value={form.birthday}
                    onChange={e => set("birthday", e.target.value)} />
                </div>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-xl border border-border bg-white/2">
                <input type="checkbox" id="verified" className="w-4 h-4 accent-primary"
                  checked={form.isVerified} onChange={e => set("isVerified", e.target.checked)} />
                <label htmlFor="verified" className="text-sm font-black text-foreground cursor-pointer flex-1">
                  Account Verified
                </label>
                <span className={cn("text-[9px] font-black px-2 py-1 rounded-full",
                  form.isVerified ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400")}>
                  {form.isVerified ? "✓ Verified" : "✗ Unverified"}
                </span>
              </div>
            </>
          )}

          {/* ── System tab ── */}
          {tab === "system" && (
            <div className="roblox-card p-4 bg-white/2 space-y-3">
              <p className="text-xs font-black text-muted-foreground uppercase tracking-wider">Read-only system info</p>
              <div className="grid grid-cols-2 gap-3 text-sm">
                {[
                  ["Level",   user.level ?? 1],
                  ["XP",      user.xp ?? 0],
                  ["Gold 🪙", user.goldBalance ?? 100],
                  ["Streak 🔥", user.currentStreak ?? 0],
                  ["Points ⭐", user.recognitionPoints ?? 0],
                  ["Title",   user.title || "Newbie"],
                ].map(([label, val]) => (
                  <div key={String(label)} className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2">
                    <span className="text-muted-foreground text-xs font-bold">{label}</span>
                    <span className="font-black text-foreground text-xs">{val}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 text-destructive text-sm font-bold bg-destructive/10 rounded-xl px-3 py-2">
              ⚠️ {error}
            </div>
          )}

          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Saving…" : "Save All Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Create User Modal ────────────────────────────────────────────────────────
function CreateUserModal({ departments, isAdmin, defaultDeptId, onClose, onSaved }: {
  departments: Department[]; isAdmin: boolean; defaultDeptId?: number;
  onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState({
    username: "", email: "", password: "",
    role: "EMPLOYEE" as string,
    departmentId: defaultDeptId ?? ("" as number | ""),
    avatarEmoji: "🧑‍💻",
    position: "",
  });
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  async function submit() {
    if (!form.username.trim()) return setError("Name required");
    if (!form.email.trim())    return setError("Email required");
    if (!form.password || form.password.length < 6) return setError("Password must be ≥ 6 characters");
    setBusy(true); setError("");
    try {
      const res = await fetch(`${BASE}api/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ...form, departmentId: form.departmentId || null, position: form.position || null }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed");
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-sm z-10 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="font-black text-base text-foreground">➕ Add New Member</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Full Name *</label>
              <input className="rpg-input text-sm" value={form.username} onChange={e => set("username", e.target.value)} placeholder="Name" />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Email *</label>
              <input className="rpg-input text-sm" type="email" value={form.email} onChange={e => set("email", e.target.value)} placeholder="user@nextwo.com" />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Password *</label>
              <input className="rpg-input text-sm" type="password" value={form.password} onChange={e => set("password", e.target.value)} placeholder="Min 6 chars" />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Role</label>
              <select className="rpg-input text-sm" value={form.role} onChange={e => set("role", e.target.value)}>
                <option value="EMPLOYEE">Employee</option>
                <option value="MANAGER">Manager</option>
                {isAdmin && <option value="SUPER_ADMIN">Admin</option>}
              </select>
            </div>
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Job Title / Position</label>
            <input className="rpg-input text-sm" value={form.position} onChange={e => set("position", e.target.value)} placeholder="e.g. HR Coordinator" />
          </div>
          {isAdmin && (
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Department</label>
              <select className="rpg-input text-sm" value={form.departmentId} onChange={e => set("departmentId", Number(e.target.value) || "")}>
                <option value="">— Unassigned —</option>
                {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Avatar</label>
            <div className="flex flex-wrap gap-1">
              {QUICK_AVATARS.map(e => (
                <button key={e} type="button" onClick={() => set("avatarEmoji", e)}
                  className={cn("w-7 h-7 rounded-lg text-base flex items-center justify-center transition-all",
                    form.avatarEmoji === e ? "bg-primary/20 ring-2 ring-primary" : "bg-white/5 hover:bg-white/10")}>
                  {e}
                </button>
              ))}
            </div>
          </div>
          {error && <p className="text-destructive text-sm font-bold">⚠️ {error}</p>}
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue w-full flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Creating…" : "Create Member"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Confirm Delete ───────────────────────────────────────────────────────────
function ConfirmDelete({ label, onClose, onConfirm }: { label: string; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-sm z-10 p-6 text-center">
        <div className="text-4xl mb-3">⚠️</div>
        <h2 className="font-black text-lg mb-2">Confirm Delete</h2>
        <p className="text-sm text-muted-foreground mb-5">Remove <strong className="text-foreground">{label}</strong>? Cannot be undone.</p>
        <div className="flex gap-3">
          <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
          <button disabled={busy} onClick={async () => { setBusy(true); await onConfirm(); setBusy(false); }} className="roblox-btn roblox-btn-red flex-1">
            {busy ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export function UsersPage() {
  const { user: currentUser } = useAuth();
  const isAdmin = currentUser?.role === "SUPER_ADMIN";
  const isManager = currentUser?.role === "SUPER_ADMIN" || currentUser?.role === "MANAGER";

  const [users, setUsers]           = useState<OrgUser[]>([]);
  const [departments, setDepts]     = useState<Department[]>([]);
  const [loading, setLoading]       = useState(true);
  const [search, setSearch]         = useState("");

  const [editingUser, setEditingUser]   = useState<OrgUser | null>(null);
  const [deletingUser, setDeletingUser] = useState<OrgUser | null>(null);
  const [creating, setCreating]         = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, dRes] = await Promise.all([
        fetch(`${BASE}api/users`, { credentials: "include" }),
        fetch(`${BASE}api/departments`, { credentials: "include" }),
      ]);
      if (uRes.ok) setUsers(await uRes.json());
      if (dRes.ok) setDepts(await dRes.json());
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = users.filter(u => {
    const q = search.toLowerCase();
    return (
      u.username.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      roleLabel(u.role).toLowerCase().includes(q)
    );
  });

  async function doDelete(u: OrgUser) {
    await fetch(`${BASE}api/users/${u.id}`, { method: "DELETE", credentials: "include" });
    setDeletingUser(null);
    load();
  }

  function getDeptName(id: number | null) {
    if (!id) return "—";
    return departments.find(d => d.id === id)?.name ?? "—";
  }

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            <span className="text-primary">User</span> Management
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {users.length} total users · {departments.length} departments
          </p>
        </div>
        {isManager && (
          <button onClick={() => setCreating(true)}
            className="roblox-btn roblox-btn-blue flex items-center gap-2">
            <Plus size={15} /> Add Member
          </button>
        )}
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input className="rpg-input pl-9 text-sm w-full" placeholder="Search name, email or role…"
          value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      {/* Table */}
      <div className="roblox-card overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="animate-spin text-primary w-8 h-8" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-border bg-white/3">
                <tr>
                  <th className="px-5 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Member</th>
                  <th className="px-5 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Role</th>
                  <th className="px-5 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Department</th>
                  <th className="px-5 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Status</th>
                  <th className="px-5 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Verified</th>
                  <th className="px-5 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-muted-foreground text-sm">
                      {search ? "No members match your search" : "No members yet"}
                    </td>
                  </tr>
                )}
                {filtered.map(u => {
                  const isOwn = u.id === currentUser?.id;
                  return (
                    <tr key={u.id} className="hover:bg-white/[0.02] transition-colors">
                      {/* Member */}
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            "w-9 h-9 rounded-xl flex items-center justify-center text-lg ring-1 shrink-0",
                            u.role === "SUPER_ADMIN" ? "bg-violet-500/15 ring-violet-500/30" :
                            u.role === "MANAGER"     ? "bg-amber-500/15  ring-amber-500/30"  :
                                                        "bg-white/5         ring-white/10",
                          )}>
                            {u.avatarEmoji || "🧑"}
                          </div>
                          <div className="min-w-0">
                            <p className="font-black text-foreground text-sm truncate max-w-[180px]">
                              {u.username}
                              {isOwn && <span className="ml-1.5 text-[9px] text-primary font-black bg-primary/10 px-1.5 py-0.5 rounded-full">You</span>}
                            </p>
                            <p className="text-[10px] text-muted-foreground truncate max-w-[180px]">{u.email}</p>
                            {u.position && <p className="text-[10px] text-primary/70 font-bold truncate max-w-[180px]">{u.position}</p>}
                          </div>
                        </div>
                      </td>

                      {/* Role */}
                      <td className="px-5 py-3">
                        <span className={cn("inline-flex items-center gap-1 text-[10px] font-black px-2 py-1 rounded-full border", roleBadge(u.role))}>
                          {u.role === "SUPER_ADMIN" ? <Shield size={9} /> : u.role === "MANAGER" ? <Crown size={9} /> : <UserIcon size={9} />}
                          {roleLabel(u.role)}
                        </span>
                      </td>

                      {/* Department */}
                      <td className="px-5 py-3 text-xs text-muted-foreground">
                        {getDeptName(u.departmentId)}
                      </td>

                      {/* Employment status */}
                      <td className="px-5 py-3">
                        <span className={cn(
                          "text-[10px] font-black px-2 py-1 rounded-full border",
                          u.employmentStatus === "ACTIVE"   ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" :
                          u.employmentStatus === "ON_HOLD"  ? "bg-amber-500/15 text-amber-400 border-amber-500/30" :
                          u.employmentStatus === "RESIGNED" ? "bg-red-500/15 text-red-400 border-red-500/30" :
                          "bg-white/5 text-muted-foreground border-border",
                        )}>
                          {u.employmentStatus ?? "Active"}
                        </span>
                      </td>

                      {/* Verified */}
                      <td className="px-5 py-3">
                        {u.isVerified ? (
                          <span className="flex items-center gap-1 text-emerald-400 text-[10px] font-black">
                            <ShieldCheck size={12} /> Verified
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-destructive text-[10px] font-black">
                            <ShieldAlert size={12} /> Unverified
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          {isManager && (
                            <button onClick={() => setEditingUser(u)}
                              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-muted-foreground hover:text-foreground transition-colors border border-border/50">
                              <Edit2 size={13} />
                            </button>
                          )}
                          {isAdmin && !isOwn && (
                            <button onClick={() => setDeletingUser(u)}
                              className="p-2 rounded-xl bg-white/5 hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition-colors border border-border/50">
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Stats footer */}
      {!loading && users.length > 0 && (
        <div className="flex gap-4 text-xs text-muted-foreground px-1 flex-wrap">
          <span>👑 {users.filter(u => u.role === "SUPER_ADMIN").length} admins</span>
          <span>🎖️ {users.filter(u => u.role === "MANAGER").length} managers</span>
          <span>👤 {users.filter(u => u.role === "EMPLOYEE").length} employees</span>
          <span>✅ {users.filter(u => u.isVerified).length} verified</span>
          <span>🏢 {users.filter(u => u.departmentId !== null).length} assigned</span>
        </div>
      )}

      {/* Modals */}
      {creating && (
        <CreateUserModal
          departments={departments}
          isAdmin={isAdmin}
          onClose={() => setCreating(false)}
          onSaved={() => { setCreating(false); load(); }}
        />
      )}
      {editingUser && (
        <EditUserModal
          user={editingUser}
          departments={departments}
          isAdmin={isAdmin}
          onClose={() => setEditingUser(null)}
          onSaved={() => { setEditingUser(null); load(); }}
        />
      )}
      {deletingUser && (
        <ConfirmDelete
          label={deletingUser.username}
          onClose={() => setDeletingUser(null)}
          onConfirm={() => doDelete(deletingUser)}
        />
      )}
    </div>
  );
}
