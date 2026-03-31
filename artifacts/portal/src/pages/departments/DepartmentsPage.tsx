import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import {
  Loader2, Plus, Building2, Trash2, Edit2, X, Save, Users, Search,
} from "lucide-react";
import { cn } from "@/lib/utils";

const BASE = import.meta.env.BASE_URL;

interface Department {
  id: number;
  name: string;
  description: string | null;
}

interface DeptUser {
  id: number;
  username: string;
  avatarEmoji: string;
  role: string;
}

// ─── Confirm Delete Modal ─────────────────────────────────────────────────────
function ConfirmDeleteModal({
  dept, onClose, onConfirm,
}: { dept: Department; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-sm z-10 p-6 text-center">
        <div className="text-4xl mb-3">⚠️</div>
        <h2 className="font-black text-lg mb-2 text-foreground">Delete Department?</h2>
        <p className="text-sm text-muted-foreground mb-5">
          Permanently remove <strong className="text-foreground">{dept.name}</strong>?
          Users assigned to this department will become unassigned.
        </p>
        <div className="flex gap-3">
          <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
          <button
            disabled={busy}
            onClick={async () => { setBusy(true); await onConfirm(); setBusy(false); }}
            className="roblox-btn roblox-btn-red flex-1"
          >
            {busy ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Dept Form Modal ──────────────────────────────────────────────────────────
function DeptFormModal({
  dept, onClose, onSaved,
}: { dept?: Department; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: dept?.name ?? "",
    description: dept?.description ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isEdit = !!dept;

  async function submit() {
    if (!form.name.trim()) return setError("Department name is required");
    setBusy(true); setError("");
    try {
      const url = isEdit ? `${BASE}api/departments/${dept!.id}` : `${BASE}api/departments`;
      const res = await fetch(url, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: form.name.trim(), description: form.description.trim() || null }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.message ?? "Failed to save");
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-sm z-10 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="font-black text-base text-foreground">
            {isEdit ? "✏️ Edit Department" : "➕ New Department"}
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={18} />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">
              Department Name *
            </label>
            <input
              className="rpg-input text-sm w-full"
              value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="e.g. HR Operations"
              autoFocus
            />
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">
              Description
            </label>
            <textarea
              className="rpg-input text-sm w-full min-h-[90px] resize-none"
              value={form.description}
              onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              placeholder="Briefly describe this department's function…"
            />
          </div>
          {error && (
            <div className="flex items-center gap-2 text-destructive text-sm font-bold bg-destructive/10 rounded-xl px-3 py-2">
              ⚠️ {error}
            </div>
          )}
          <div className="flex gap-2 pt-1">
            <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
            <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue flex-1 flex items-center justify-center gap-2">
              <Save size={14} /> {busy ? "Saving…" : isEdit ? "Save Changes" : "Create"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Department Card ──────────────────────────────────────────────────────────
function DeptCard({
  dept, memberCount, isAdmin, onEdit, onDelete,
}: {
  dept: Department; memberCount: number; isAdmin: boolean;
  onEdit: () => void; onDelete: () => void;
}) {
  return (
    <div className="roblox-card p-5 flex flex-col gap-3 group hover:border-primary/30 transition-all duration-200">
      <div className="flex items-start justify-between gap-2">
        <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0">
          <Building2 className="text-primary w-5 h-5" />
        </div>
        {isAdmin && (
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              onClick={onEdit}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
              title="Edit department"
            >
              <Edit2 size={14} />
            </button>
            <button
              onClick={onDelete}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
              title="Delete department"
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </div>

      <div>
        <h3 className="font-black text-lg text-foreground leading-tight">{dept.name}</h3>
        <p className="text-sm text-muted-foreground mt-1 line-clamp-2 min-h-[2.5rem]">
          {dept.description || "No description provided."}
        </p>
      </div>

      <div className="flex items-center gap-1.5 pt-2 border-t border-border text-xs text-muted-foreground font-bold">
        <Users size={13} className="text-primary/70" />
        <span>{memberCount} {memberCount === 1 ? "member" : "members"}</span>
        <span className="ml-auto font-mono text-muted-foreground/50">ID #{dept.id}</span>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export function DepartmentsPage() {
  const { user: currentUser } = useAuth();
  const isAdmin = currentUser?.role === "SUPER_ADMIN";

  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers]             = useState<DeptUser[]>([]);
  const [loading, setLoading]         = useState(true);
  const [search, setSearch]           = useState("");

  const [creating, setCreating]       = useState(false);
  const [editing, setEditing]         = useState<Department | null>(null);
  const [deleting, setDeleting]       = useState<Department | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, uRes] = await Promise.all([
        fetch(`${BASE}api/departments`, { credentials: "include" }),
        fetch(`${BASE}api/users`, { credentials: "include" }),
      ]);
      if (dRes.ok) setDepartments(await dRes.json());
      if (uRes.ok) setUsers(await uRes.json());
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function deleteDept(dept: Department) {
    await fetch(`${BASE}api/departments/${dept.id}`, { method: "DELETE", credentials: "include" });
    setDeleting(null);
    load();
  }

  function memberCount(deptId: number) {
    return users.filter(u => (u as unknown as { departmentId?: number }).departmentId === deptId).length;
  }

  const filtered = departments.filter(d =>
    d.name.toLowerCase().includes(search.toLowerCase()) ||
    (d.description ?? "").toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            <span className="text-primary">Department</span> Management
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {departments.length} departments · {users.length} total users
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setCreating(true)}
            className="roblox-btn roblox-btn-blue flex items-center gap-2"
          >
            <Plus size={15} /> Add Department
          </button>
        )}
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          className="rpg-input pl-9 text-sm w-full"
          placeholder="Search departments…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

      {/* Grid */}
      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="animate-spin text-primary w-8 h-8" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="roblox-card py-20 text-center">
          <div className="text-4xl mb-3">🏢</div>
          <p className="font-black text-muted-foreground">
            {search ? "No departments match your search" : "No departments yet"}
          </p>
          {isAdmin && !search && (
            <button
              onClick={() => setCreating(true)}
              className="roblox-btn roblox-btn-blue mt-4 inline-flex items-center gap-2"
            >
              <Plus size={14} /> Create First Department
            </button>
          )}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map(dept => (
            <DeptCard
              key={dept.id}
              dept={dept}
              memberCount={memberCount(dept.id)}
              isAdmin={isAdmin}
              onEdit={() => setEditing(dept)}
              onDelete={() => setDeleting(dept)}
            />
          ))}
        </div>
      )}

      {/* Stats footer */}
      {!loading && departments.length > 0 && (
        <div className="roblox-card px-5 py-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
          <span className="font-black text-foreground">{departments.length} Departments</span>
          <span>{users.length} Total Users</span>
          <span>{users.filter(u => (u as unknown as { departmentId?: number }).departmentId).length} Assigned</span>
          <span>{users.filter(u => !(u as unknown as { departmentId?: number }).departmentId).length} Unassigned</span>
        </div>
      )}

      {/* Modals */}
      {creating && (
        <DeptFormModal
          onClose={() => setCreating(false)}
          onSaved={() => { setCreating(false); load(); }}
        />
      )}
      {editing && (
        <DeptFormModal
          dept={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
      {deleting && (
        <ConfirmDeleteModal
          dept={deleting}
          onClose={() => setDeleting(null)}
          onConfirm={() => deleteDept(deleting)}
        />
      )}
    </div>
  );
}
