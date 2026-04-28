import React, { useState, useCallback, useEffect, useRef } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { Loader2, Plus, Edit2, Trash2, Save, X, ChevronDown, ChevronUp, AlertTriangle, Upload, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

// ─── Types ────────────────────────────────────────────────────────────────────
interface Subsection { heading: string; body: string; }
interface Section {
  title: string;
  content?: string;
  subsections?: Subsection[];
}
interface Policy {
  id: number;
  title: string;
  doc_id: string;
  category: string;
  version: string;
  effective_date: string;
  owner: string;
  content: Section[];
  created_at: string;
  updated_at: string;
}

// ─── Policy Viewer ────────────────────────────────────────────────────────────
function PolicyViewer({ policy }: { policy: Policy }) {
  return (
    <div className="space-y-4">
      <div className="roblox-card px-6 py-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h2 className="font-black text-xl text-foreground">{policy.title}</h2>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-muted-foreground">
            {policy.doc_id      && <span>📄 {policy.doc_id}</span>}
            {policy.effective_date && <span>📅 {policy.effective_date}</span>}
            {policy.owner       && <span>👤 {policy.owner}</span>}
            {policy.version     && <span>🔖 v{policy.version}</span>}
            <span>🏷️ {policy.category}</span>
          </div>
        </div>
        <span className="text-[10px] font-black px-3 py-1.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 self-start whitespace-nowrap">
          INTERNAL — CONFIDENTIAL
        </span>
      </div>
      {policy.content.map((sec, i) => (
        <div key={i} className="roblox-card overflow-hidden">
          <div className="px-5 py-3 border-b border-border bg-white/[0.02]">
            <h3 className="font-black text-sm text-foreground">{sec.title}</h3>
          </div>
          <div className="px-5 py-4 space-y-3">
            {sec.content && <p className="text-sm text-muted-foreground leading-relaxed">{sec.content}</p>}
            {sec.subsections && (
              <div className="space-y-3">
                {sec.subsections.map((sub, j) => (
                  <div key={j} className="flex gap-3">
                    <div className="w-1.5 flex-shrink-0 rounded-full bg-primary/30 mt-1.5" />
                    <div>
                      <p className="text-xs font-black text-foreground mb-0.5">{sub.heading}</p>
                      <p className="text-sm text-muted-foreground leading-relaxed">{sub.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Section Editor ───────────────────────────────────────────────────────────
function SectionEditor({ sections, onChange }: { sections: Section[]; onChange: (s: Section[]) => void }) {
  function addSection() {
    onChange([...sections, { title: "", content: "" }]);
  }
  function removeSection(i: number) {
    onChange(sections.filter((_, idx) => idx !== i));
  }
  function updateSection(i: number, patch: Partial<Section>) {
    onChange(sections.map((s, idx) => idx === i ? { ...s, ...patch } : s));
  }
  function toggleSubsections(i: number) {
    const sec = sections[i];
    if (sec.subsections) {
      updateSection(i, { subsections: undefined, content: "" });
    } else {
      updateSection(i, { content: undefined, subsections: [{ heading: "", body: "" }] });
    }
  }
  function addSubsection(si: number) {
    const sec = sections[si];
    const subs = [...(sec.subsections ?? []), { heading: "", body: "" }];
    updateSection(si, { subsections: subs });
  }
  function updateSubsection(si: number, ji: number, patch: Partial<Subsection>) {
    const sec = sections[si];
    const subs = (sec.subsections ?? []).map((s, j) => j === ji ? { ...s, ...patch } : s);
    updateSection(si, { subsections: subs });
  }
  function removeSubsection(si: number, ji: number) {
    const sec = sections[si];
    const subs = (sec.subsections ?? []).filter((_, j) => j !== ji);
    updateSection(si, { subsections: subs });
  }
  function moveSection(i: number, dir: -1 | 1) {
    const arr = [...sections];
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    onChange(arr);
  }

  return (
    <div className="space-y-3">
      {sections.map((sec, i) => (
        <div key={i} className="roblox-card p-4 space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-black text-muted-foreground bg-white/5 px-2 py-1 rounded-full">{i + 1}</span>
            <input className="rpg-input text-sm flex-1" value={sec.title} placeholder="Section title…"
              onChange={e => updateSection(i, { title: e.target.value })} />
            <div className="flex gap-1 flex-shrink-0">
              <button type="button" onClick={() => moveSection(i, -1)} disabled={i === 0}
                className="w-6 h-6 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-muted-foreground disabled:opacity-30">
                <ChevronUp className="w-3 h-3" />
              </button>
              <button type="button" onClick={() => moveSection(i, 1)} disabled={i === sections.length - 1}
                className="w-6 h-6 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-muted-foreground disabled:opacity-30">
                <ChevronDown className="w-3 h-3" />
              </button>
              <button type="button" onClick={() => removeSection(i)}
                className="w-6 h-6 rounded-lg bg-destructive/10 hover:bg-destructive/20 flex items-center justify-center text-destructive">
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={() => toggleSubsections(i)}
              className={cn("text-[10px] font-black px-3 py-1.5 rounded-lg border transition-all",
                sec.subsections ? "bg-primary/20 text-primary border-primary/30" : "bg-white/5 text-muted-foreground border-border hover:bg-white/10")}>
              {sec.subsections ? "✓ Has Bullet Points" : "Plain Text"}
            </button>
            <span className="text-[10px] text-muted-foreground">Toggle section type</span>
          </div>

          {!sec.subsections && (
            <textarea className="rpg-input text-sm w-full min-h-[80px] resize-none"
              value={sec.content ?? ""} placeholder="Section content…"
              onChange={e => updateSection(i, { content: e.target.value })} />
          )}

          {sec.subsections && (
            <div className="space-y-2 pl-3 border-l border-border">
              {sec.subsections.map((sub, j) => (
                <div key={j} className="space-y-1.5 bg-white/[0.02] rounded-xl p-3">
                  <div className="flex items-center gap-2">
                    <input className="rpg-input text-xs flex-1" value={sub.heading} placeholder="Bullet heading…"
                      onChange={e => updateSubsection(i, j, { heading: e.target.value })} />
                    <button type="button" onClick={() => removeSubsection(i, j)}
                      className="w-5 h-5 rounded bg-destructive/10 hover:bg-destructive/20 flex items-center justify-center text-destructive flex-shrink-0">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                  <textarea className="rpg-input text-xs w-full min-h-[50px] resize-none"
                    value={sub.body} placeholder="Bullet body…"
                    onChange={e => updateSubsection(i, j, { body: e.target.value })} />
                </div>
              ))}
              <button type="button" onClick={() => addSubsection(i)}
                className="text-[10px] font-black text-primary hover:text-primary/80 flex items-center gap-1">
                <Plus className="w-3 h-3" /> Add Bullet Point
              </button>
            </div>
          )}
        </div>
      ))}
      <button type="button" onClick={addSection}
        className="w-full roblox-btn roblox-btn-ghost text-sm flex items-center justify-center gap-2">
        <Plus className="w-4 h-4" /> Add Section
      </button>
    </div>
  );
}

// ─── Policy Edit/Create Modal ─────────────────────────────────────────────────
interface PolicyFormData {
  title: string; doc_id: string; category: string; version: string;
  effective_date: string; owner: string; content: Section[];
}

function PolicyModal({ policy, onClose, onSaved, deptName, isAdmin, initial, allDepartments }: {
  policy?: Policy; onClose: () => void; onSaved: () => void;
  deptName: string | null; isAdmin: boolean;
  initial?: Partial<Policy>;
  allDepartments: Array<{ id: number; name: string }>;
}) {
  const isNew = !policy;
  const defaultCategory = policy?.category ?? initial?.category ?? (deptName ?? (allDepartments[0]?.name ?? "General"));
  const [form, setForm] = useState<PolicyFormData>({
    title:          policy?.title ?? initial?.title ?? "",
    doc_id:         policy?.doc_id ?? initial?.doc_id ?? "",
    category:       defaultCategory,
    version:        policy?.version ?? initial?.version ?? "1.0",
    effective_date: policy?.effective_date ?? initial?.effective_date ?? "",
    owner:          policy?.owner ?? initial?.owner ?? "",
    content:        policy?.content ?? initial?.content ?? [],
  });
  const [busy,  setBusy]  = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof PolicyFormData, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  async function submit() {
    if (!form.title.trim()) return setError("Title is required");
    setBusy(true); setError("");
    try {
      const url    = isNew ? `${API}/api/policies` : `${API}/api/policies/${policy!.id}`;
      const method = isNew ? "POST" : "PATCH";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(form),
      });
      if (!res.ok) { const d = await res.json(); setError(d.message ?? "Failed"); return; }
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-2xl z-10 flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <h2 className="font-black text-base text-foreground">{isNew ? "➕ New Policy" : "✏️ Edit Policy"}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 p-5 space-y-5">
          {/* Metadata */}
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Title *</label>
              <input className="rpg-input text-sm w-full" value={form.title}
                onChange={e => set("title", e.target.value)} placeholder="e.g. HR Operations Policy" />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Document ID</label>
              <input className="rpg-input text-sm" value={form.doc_id}
                onChange={e => set("doc_id", e.target.value)} placeholder="e.g. POL-HR-001" />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">
                Department {!isAdmin && <span className="text-primary/70">(your department)</span>}
              </label>
              {isAdmin ? (
                <select
                  className="rpg-input text-sm w-full"
                  value={form.category}
                  onChange={e => set("category", e.target.value)}
                >
                  {allDepartments.map(d => (
                    <option key={d.id} value={d.name}>{d.name}</option>
                  ))}
                </select>
              ) : (
                <div className="rpg-input text-sm opacity-60 cursor-not-allowed select-none flex items-center gap-2">
                  🏢 {form.category}
                </div>
              )}
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Version</label>
              <input className="rpg-input text-sm" value={form.version}
                onChange={e => set("version", e.target.value)} placeholder="1.0" />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Effective Date</label>
              <input className="rpg-input text-sm" value={form.effective_date}
                onChange={e => set("effective_date", e.target.value)} placeholder="e.g. January 2026" />
            </div>
            <div className="col-span-2">
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1 block">Owner / Responsible Party</label>
              <input className="rpg-input text-sm w-full" value={form.owner}
                onChange={e => set("owner", e.target.value)} placeholder="e.g. HR Manager" />
            </div>
          </div>

          {/* Sections */}
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2 block">
              Content Sections ({form.content.length})
            </label>
            <SectionEditor sections={form.content} onChange={s => set("content", s)} />
          </div>

          {error && (
            <div className="flex items-center gap-2 text-destructive text-sm font-bold bg-destructive/10 rounded-xl px-3 py-2">
              <AlertTriangle className="w-4 h-4" /> {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex gap-3 px-5 py-4 border-t border-border flex-shrink-0">
          <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
          <button onClick={submit} disabled={busy} className="roblox-btn roblox-btn-blue flex-1 flex items-center justify-center gap-2">
            <Save size={14} /> {busy ? "Saving…" : isNew ? "Create Policy" : "Save Changes"}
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
        <h2 className="font-black text-lg mb-2">Delete Policy?</h2>
        <p className="text-sm text-muted-foreground mb-5">
          Permanently delete <strong className="text-foreground">{label}</strong>? This cannot be undone.
        </p>
        <div className="flex gap-3">
          <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
          <button disabled={busy} className="roblox-btn roblox-btn-red flex-1" onClick={async () => {
            setBusy(true); await onConfirm(); setBusy(false);
          }}>
            {busy ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export function PoliciesPage() {
  const { user } = useAuth();
  const isAdmin   = user?.role === "SUPER_ADMIN";
  const isManager = user?.role === "MANAGER";
  const isEmployee = user?.role === "EMPLOYEE";
  const canManage = isAdmin || isManager || isEmployee;
  const canDelete = isAdmin || isManager;

  const [policies,       setPolicies]       = useState<Policy[]>([]);
  const [loading,        setLoading]        = useState(true);
  const [active,         setActive]         = useState<number | null>(null);
  const [editing,        setEditing]        = useState<Policy | null | "new">(null);
  const [deleting,       setDeleting]       = useState<Policy | null>(null);
  const [deptName,       setDeptName]       = useState<string | null>(null);
  const [allDepartments, setAllDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const [importing,      setImporting]      = useState(false);
  const [importPreview,  setImportPreview]  = useState<{
    filename: string; text: string; sections: Array<{ title: string; content: string }>;
  } | null>(null);
  const [importInitial, setImportInitial] = useState<Partial<Policy> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Fetch all departments (needed for admin dropdown + non-admin dept name)
  useEffect(() => {
    if (!user) return;
    fetch(`${API}/api/departments`, { credentials: "include" })
      .then(r => r.ok ? r.json() : [])
      .then((depts: Array<{ id: number; name: string }>) => {
        setAllDepartments(depts);
        if (!isAdmin && user.departmentId) {
          const dept = depts.find(d => d.id === user.departmentId);
          if (dept) setDeptName(dept.name);
        }
      })
      .catch(() => {});
  }, [user?.departmentId, isAdmin]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/policies`, { credentials: "include" });
      if (res.ok) {
        const data: Policy[] = await res.json();
        setPolicies(data);
        if (data.length > 0 && active === null) setActive(data[0].id);
      }
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function doDelete(p: Policy) {
    await fetch(`${API}/api/policies/${p.id}`, { method: "DELETE", credentials: "include" });
    setDeleting(null);
    if (active === p.id) setActive(null);
    await load();
  }

  async function handleFileImport(file: File) {
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`${API}/api/policies/import`, {
        method: "POST", credentials: "include", body: fd,
      });
      if (!res.ok) {
        const d = await res.json();
        alert(d.message ?? "Import failed");
        return;
      }
      const data = await res.json();
      setImportPreview(data);
    } catch {
      alert("Failed to import file. Please try again.");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function acceptImport() {
    if (!importPreview) return;
    const filename = importPreview.filename.replace(/\.[^.]+$/, "");
    const importedSections: Section[] = importPreview.sections
      .filter(s => s.title || s.content)
      .map(s => ({ title: s.title, content: s.content }));
    setImportPreview(null);
    setImportInitial({
      title: filename,
      doc_id: "",
      category: deptName ?? "General",
      version: "1.0",
      effective_date: "",
      owner: "",
      content: importedSections,
    });
    setEditing("new");
  }

  const categories = Array.from(new Set(policies.map(p => p.category))).sort();
  const activePolicy = policies.find(p => p.id === active) ?? null;

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-foreground">
            <span className="text-primary">Policy</span> & Procedures
          </h1>
          {isAdmin ? (
            <p className="text-muted-foreground text-sm mt-1">All departments — Internal Confidential</p>
          ) : deptName ? (
            <p className="text-muted-foreground text-sm mt-1">
              🏢 <span className="font-bold text-foreground">{deptName}</span> department — Internal Confidential
            </p>
          ) : (
            <p className="text-muted-foreground text-sm mt-1">Official Nextwo internal documents — Internal Confidential</p>
          )}
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.pdf,.docx,.xlsx"
              className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleFileImport(f); }}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              className="roblox-btn roblox-btn-ghost flex items-center gap-2"
            >
              {importing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              {importing ? "Importing…" : "Import"}
            </button>
            <button onClick={() => { setImportInitial(null); setEditing("new"); }} className="roblox-btn roblox-btn-blue flex items-center gap-2">
              <Plus size={15} /> Add Policy
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
      ) : policies.length === 0 ? (
        <div className="roblox-card py-20 text-center">
          <div className="text-4xl mb-3">📋</div>
          {!isAdmin && !deptName ? (
            <>
              <p className="font-black text-muted-foreground">No department assigned</p>
              <p className="text-xs text-muted-foreground mt-1">Ask an administrator to assign you to a department to view its policies.</p>
            </>
          ) : (
            <>
              <p className="font-black text-muted-foreground">No policies yet{deptName ? ` for ${deptName}` : ""}.</p>
              {canManage && (
                <button onClick={() => setEditing("new")} className="roblox-btn roblox-btn-blue mt-4 mx-auto flex items-center gap-2">
                  <Plus size={15} /> Add First Policy
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="flex gap-5 items-start">
          {/* Sidebar — policy list */}
          <div className="w-64 flex-shrink-0 space-y-3 sticky top-4">
            {categories.map(cat => (
              <div key={cat}>
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground px-1 mb-1.5">{cat}</p>
                <div className="space-y-1">
                  {policies.filter(p => p.category === cat).map(p => (
                    <div key={p.id} className={cn(
                      "group flex items-start gap-2 px-3 py-2.5 rounded-xl cursor-pointer border transition-all",
                      active === p.id
                        ? "bg-primary/15 border-primary/30 text-primary"
                        : "bg-card border-border hover:bg-white/[0.04] hover:border-primary/20 text-muted-foreground"
                    )} onClick={() => setActive(p.id)}>
                      <div className="flex-1 min-w-0">
                        <p className={cn("text-xs font-black leading-snug truncate", active === p.id ? "text-primary" : "text-foreground group-hover:text-foreground")}>
                          {p.title}
                        </p>
                        {p.doc_id && <p className="text-[9px] font-mono text-muted-foreground truncate mt-0.5">{p.doc_id}</p>}
                      </div>
                      {canManage && (
                        <div className="flex gap-1 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button onClick={e => { e.stopPropagation(); setEditing(p); }}
                            className="w-5 h-5 rounded bg-white/10 hover:bg-primary/20 flex items-center justify-center text-muted-foreground hover:text-primary">
                            <Edit2 className="w-2.5 h-2.5" />
                          </button>
                          {canDelete && (
                            <button onClick={e => { e.stopPropagation(); setDeleting(p); }}
                              className="w-5 h-5 rounded bg-white/10 hover:bg-destructive/20 flex items-center justify-center text-muted-foreground hover:text-destructive">
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Main — viewer */}
          <div className="flex-1 min-w-0">
            {activePolicy ? (
              <div className="space-y-4">
                {/* Viewer header with actions */}
                {canManage && (
                  <div className="flex items-center justify-end gap-2">
                    <button onClick={() => setEditing(activePolicy)}
                      className="roblox-btn roblox-btn-ghost flex items-center gap-2 text-sm">
                      <Edit2 size={13} /> Edit Policy
                    </button>
                    {canDelete && (
                      <button onClick={() => setDeleting(activePolicy)}
                        className="roblox-btn roblox-btn-red flex items-center gap-2 text-sm">
                        <Trash2 size={13} /> Delete
                      </button>
                    )}
                  </div>
                )}
                <PolicyViewer policy={activePolicy} />
              </div>
            ) : (
              <div className="roblox-card py-20 text-center">
                <div className="text-3xl mb-2">👆</div>
                <p className="text-muted-foreground text-sm font-bold">Select a policy from the left</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      {editing !== null && (
        <PolicyModal
          policy={editing === "new" ? undefined : editing}
          initial={editing === "new" ? (importInitial ?? undefined) : undefined}
          onClose={() => { setEditing(null); setImportInitial(null); }}
          onSaved={async () => { setEditing(null); setImportInitial(null); await load(); }}
          deptName={deptName}
          isAdmin={isAdmin}
          allDepartments={allDepartments}
        />
      )}
      {deleting && (
        <ConfirmDelete
          label={deleting.title}
          onClose={() => setDeleting(null)}
          onConfirm={() => doDelete(deleting)}
        />
      )}

      {/* Import Preview Modal */}
      {importPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => setImportPreview(null)} />
          <div className="roblox-card w-full max-w-2xl z-10 flex flex-col max-h-[85vh] overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
              <div>
                <h2 className="font-black text-base flex items-center gap-2">
                  <FileText className="w-4 h-4 text-primary" /> Import Preview
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">{importPreview.filename} — {importPreview.sections.length} section{importPreview.sections.length !== 1 ? "s" : ""} detected</p>
              </div>
              <button onClick={() => setImportPreview(null)} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
            </div>
            <div className="overflow-y-auto flex-1 p-5 space-y-3">
              <p className="text-xs text-muted-foreground font-bold uppercase tracking-wider">Detected Sections</p>
              {importPreview.sections.slice(0, 15).map((s, i) => (
                <div key={i} className="roblox-card p-3 space-y-1">
                  <p className="text-xs font-black text-foreground">{s.title || <span className="text-muted-foreground italic">Untitled Section</span>}</p>
                  {s.content && (
                    <p className="text-xs text-muted-foreground line-clamp-3 leading-relaxed">{s.content.slice(0, 200)}{s.content.length > 200 ? "…" : ""}</p>
                  )}
                </div>
              ))}
              {importPreview.sections.length > 15 && (
                <p className="text-xs text-muted-foreground text-center">…and {importPreview.sections.length - 15} more sections</p>
              )}
            </div>
            <div className="flex gap-3 px-5 py-4 border-t border-border flex-shrink-0">
              <button onClick={() => setImportPreview(null)} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
              <button onClick={acceptImport} className="roblox-btn roblox-btn-blue flex-1 flex items-center justify-center gap-2">
                <Upload size={14} /> Use This Content
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
