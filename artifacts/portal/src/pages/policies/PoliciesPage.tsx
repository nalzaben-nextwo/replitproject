import React, { useState, useCallback, useEffect, useRef } from "react";
import { useSearch, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth-context";
import {
  Loader2, Plus, Edit2, Trash2, Save, X, ChevronDown, ChevronUp,
  AlertTriangle, Upload, FileText, Tag, BookOpen, Users, ShieldCheck,
  Link, Clock, ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

// ─── Types ────────────────────────────────────────────────────────────────────
interface LegacySubsection { heading: string; body: string; }
interface LegacySection { title: string; content?: string; subsections?: LegacySubsection[]; }
interface Definition    { term: string; definition: string; }
interface ProcedureStep { step: string; description?: string; }
interface PolicyReference { title: string; url?: string; }
interface RevisionEntry  { version: string; date: string; author: string; changes: string; }

interface Policy {
  id: number;
  title: string;
  doc_id: string;
  category: string;
  department_id: number | null;
  department_name: string | null;
  version: string;
  effective_date: string;
  review_date: string | null;
  owner: string;
  status: "draft" | "published" | "archived" | null;
  content: LegacySection[] | null;
  purpose: string | null;
  scope: string | null;
  definitions: Definition[] | null;
  policy_statement: string | null;
  procedures: ProcedureStep[] | null;
  roles_responsibilities: string | null;
  compliance_exceptions: string | null;
  references: PolicyReference[] | null;
  revision_history: RevisionEntry[] | null;
  tags: string[] | null;
  created_at: string;
  updated_at: string;
}

// ─── Status helpers ───────────────────────────────────────────────────────────
const STATUS_LABEL: Record<string, string> = {
  draft: "Draft", published: "Published", archived: "Archived",
};
const STATUS_COLOR: Record<string, string> = {
  draft:     "bg-amber-500/15 text-amber-400 border-amber-500/30",
  published: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  archived:  "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
};


// ─── Department icons & display labels ────────────────────────────────────────
const DEPT_CONFIG: Record<string, { icon: string; label: string }> = {
  "HR":                 { icon: "👥", label: "HR Policies & Procedures" },
  "Account Management": { icon: "🤝", label: "Account Management Policies & Procedures" },
  "Finance":            { icon: "💰", label: "Finance Policies & Procedures" },
  "Commercial":         { icon: "🏢", label: "Commercial Policies & Procedures" },
  "IT Operations":      { icon: "💻", label: "IT Operations Policies & Procedures" },
  "HR Operations":      { icon: "🛠️", label: "HR Operations Policies & Procedures" },
  "Sales":              { icon: "🎯", label: "Sales Policies & Procedures" },
};
function getDeptConfig(name: string): { icon: string; label: string } {
  return DEPT_CONFIG[name] ?? { icon: "📋", label: `${name} Policies & Procedures` };
}

function DeptSectionHeader({
  dept, count, isOpen = true, onToggle,
}: {
  dept: string; count?: number; isOpen?: boolean; onToggle?: () => void;
}) {
  const { icon, label } = getDeptConfig(dept);
  const Tag = onToggle ? "button" : "div";
  return (
    <Tag
      {...(onToggle ? { type: "button" as const, onClick: onToggle } : {})}
      className={cn(
        "w-full flex items-center gap-2.5 pt-3 pb-2 border-b border-border/40 transition-colors",
        onToggle && "cursor-pointer hover:border-border/70 group",
      )}
    >
      <span className="text-lg leading-none">{icon}</span>
      <span className="flex-1 text-left text-[10px] font-black uppercase tracking-widest text-muted-foreground leading-none">
        {label}
      </span>
      {count !== undefined && (
        <span className="text-[10px] font-black tabular-nums px-2 py-0.5 rounded-full bg-white/5 border border-border/60 text-muted-foreground">
          {count}
        </span>
      )}
      {onToggle && (
        <ChevronDown className={cn(
          "w-3 h-3 text-muted-foreground/60 transition-transform duration-200 group-hover:text-muted-foreground",
          !isOpen && "-rotate-90",
        )} />
      )}
    </Tag>
  );
}

function StatusBadge({ status }: { status: string | null }) {
  const s = status ?? "draft";
  return (
    <span className={cn("text-[10px] font-black px-2.5 py-1 rounded-full border whitespace-nowrap", STATUS_COLOR[s] ?? STATUS_COLOR.draft)}>
      {STATUS_LABEL[s] ?? s.toUpperCase()}
    </span>
  );
}

// ─── Tab bar ──────────────────────────────────────────────────────────────────
interface Tab { id: string; label: string; icon?: React.ReactNode }
function TabBar({ tabs, active, onChange }: { tabs: Tab[]; active: string; onChange: (id: string) => void }) {
  return (
    <div className="flex gap-1 flex-wrap border-b border-border pb-0 mb-4">
      {tabs.map(t => (
        <button key={t.id} onClick={() => onChange(t.id)}
          className={cn("flex items-center gap-1.5 px-3 py-2 text-xs font-black rounded-t-lg border-b-2 transition-all",
            active === t.id
              ? "border-primary text-primary bg-primary/5"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-border")}>
          {t.icon}{t.label}
        </button>
      ))}
    </div>
  );
}

// ─── Policy Viewer ────────────────────────────────────────────────────────────
const VIEWER_TABS: Tab[] = [
  { id: "overview",   label: "Overview",    icon: <BookOpen className="w-3 h-3" /> },
  { id: "statement",  label: "Policy",      icon: <FileText className="w-3 h-3" /> },
  { id: "procedures", label: "Procedures",  icon: <ChevronRight className="w-3 h-3" /> },
  { id: "roles",      label: "Roles",       icon: <Users className="w-3 h-3" /> },
  { id: "compliance", label: "Compliance",  icon: <ShieldCheck className="w-3 h-3" /> },
  { id: "refs",       label: "References",  icon: <Link className="w-3 h-3" /> },
  { id: "history",    label: "History",     icon: <Clock className="w-3 h-3" /> },
];

function SectionBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="roblox-card overflow-hidden">
      <div className="px-5 py-3 border-b border-border bg-white/[0.02]">
        <h3 className="font-black text-sm text-foreground">{title}</h3>
      </div>
      <div className="px-5 py-4">{children}</div>
    </div>
  );
}

function PolicyViewer({ policy, highlightClause }: { policy: Policy; highlightClause?: string | null }) {
  const [tab, setTab] = useState(highlightClause ? "statement" : "overview");

  const dept = policy.department_name ?? policy.category ?? "—";
  const defs = policy.definitions ?? [];
  const procs = policy.procedures ?? [];
  const refs = policy.references ?? [];
  const revs = policy.revision_history ?? [];
  const tags = policy.tags ?? [];
  const legacySections = policy.content ?? [];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="roblox-card px-6 py-5">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="flex-1 min-w-0">
            <h2 className="font-black text-xl text-foreground leading-tight">{policy.title}</h2>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-2.5 text-xs text-muted-foreground">
              {policy.doc_id        && <span>📄 {policy.doc_id}</span>}
              <span>🏢 {dept}</span>
              {policy.effective_date && <span>📅 Effective: {policy.effective_date}</span>}
              {policy.review_date   && <span>🔄 Review: {policy.review_date}</span>}
              {policy.owner         && <span>👤 {policy.owner}</span>}
              {policy.version       && <span>🔖 v{policy.version}</span>}
            </div>
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-3">
                {tags.map(t => (
                  <span key={t} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-col items-end gap-2 flex-shrink-0">
            <StatusBadge status={policy.status} />
            <span className="text-[10px] font-black px-3 py-1.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 whitespace-nowrap">
              INTERNAL — CONFIDENTIAL
            </span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="roblox-card p-5">
        <TabBar tabs={VIEWER_TABS} active={tab} onChange={setTab} />

        {/* Overview */}
        {tab === "overview" && (
          <div className="space-y-4">
            {policy.purpose && (
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1.5">Purpose</p>
                <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">{policy.purpose}</p>
              </div>
            )}
            {policy.scope && (
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1.5">Scope</p>
                <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">{policy.scope}</p>
              </div>
            )}
            {defs.length > 0 && (
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">Definitions</p>
                <div className="space-y-2">
                  {defs.map((d, i) => (
                    <div key={i} className="flex gap-3 bg-white/[0.02] rounded-xl p-3">
                      <span className="font-black text-xs text-foreground w-32 flex-shrink-0">{d.term}</span>
                      <span className="text-xs text-muted-foreground leading-relaxed">{d.definition}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {!policy.purpose && !policy.scope && defs.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-8">No overview content yet.</p>
            )}
          </div>
        )}

        {/* Policy Statement */}
        {tab === "statement" && (
          <div>
            {policy.policy_statement ? (
              <div className="prose prose-sm prose-invert max-w-none">
                <div className="space-y-2">
                  {policy.policy_statement.split(/\n/).map((line, i) => {
                    const trimmed = line.trim();
                    if (!trimmed) return <div key={i} className="h-2" />;
                    const clauseMatch = trimmed.match(/^(\d+(?:\.\d+)*)\.?\s+(.+)/);
                    if (clauseMatch) {
                      const depth = clauseMatch[1].split(".").length;
                      const isHighlighted = highlightClause === clauseMatch[1];
                      return (
                        <div key={i}
                          data-clause={clauseMatch[1]}
                          className={cn(
                            "flex gap-3 rounded-lg transition-colors duration-300",
                            depth === 1 && "mt-4 first:mt-0",
                            isHighlighted && "bg-primary/10 ring-1 ring-primary/30 px-3 py-1.5 -mx-3"
                          )}
                        >
                          <span className={cn(
                            "font-black flex-shrink-0 text-primary",
                            depth === 1 ? "text-sm w-8" : depth === 2 ? "text-xs w-8 pl-4" : "text-xs w-12 pl-8"
                          )}>
                            {clauseMatch[1]}
                          </span>
                          <p className={cn("leading-relaxed flex-1",
                            depth === 1 ? "text-sm font-bold text-foreground" : "text-sm text-muted-foreground",
                            isHighlighted && "text-foreground"
                          )}>
                            {clauseMatch[2]}
                          </p>
                        </div>
                      );
                    }
                    return <p key={i} className="text-sm text-muted-foreground leading-relaxed pl-3">{trimmed}</p>;
                  })}
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No policy statement yet.</p>
            )}
          </div>
        )}

        {/* Procedures */}
        {tab === "procedures" && (
          <div>
            {procs.length > 0 ? (
              <div className="space-y-3">
                {procs.map((p, i) => (
                  <div key={i} className="flex gap-4 bg-white/[0.02] rounded-xl p-3">
                    <div className="w-7 h-7 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center flex-shrink-0">
                      <span className="text-[11px] font-black text-primary">{i + 1}</span>
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-black text-foreground">{p.step}</p>
                      {p.description && <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{p.description}</p>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No procedures defined.</p>
            )}
          </div>
        )}

        {/* Roles */}
        {tab === "roles" && (() => {
          const raw = policy.roles_responsibilities;
          if (!raw) return <p className="text-sm text-muted-foreground text-center py-8">No roles & responsibilities defined.</p>;
          // Try to parse as a JSON array of {role, responsibilities}
          let roleList: Array<{ role: string; responsibilities: string }> | null = null;
          if (raw.trimStart().startsWith("[")) {
            try { roleList = JSON.parse(raw); } catch { /* fallback to text */ }
          }
          return roleList && roleList.length > 0 ? (
            <div className="space-y-2">
              {roleList.map((r, i) => (
                <div key={i} className="flex gap-4 bg-white/[0.02] rounded-xl p-3">
                  <span className="font-black text-xs text-foreground w-40 flex-shrink-0 pt-0.5">{r.role}</span>
                  <span className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">{r.responsibilities}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">{raw}</p>
          );
        })()}

        {/* Compliance */}
        {tab === "compliance" && (
          <div>
            {policy.compliance_exceptions ? (
              <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">{policy.compliance_exceptions}</p>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No compliance exceptions defined.</p>
            )}
          </div>
        )}

        {/* References */}
        {tab === "refs" && (
          <div>
            {refs.length > 0 ? (
              <div className="space-y-2">
                {refs.map((r, i) => (
                  <div key={i} className="flex items-center gap-3 bg-white/[0.02] rounded-xl px-4 py-3">
                    <Link className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                    {r.url ? (
                      <a href={r.url} target="_blank" rel="noopener noreferrer"
                        className="text-sm text-primary hover:underline flex-1 truncate">{r.title}</a>
                    ) : (
                      <span className="text-sm text-foreground flex-1">{r.title}</span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No references added.</p>
            )}
          </div>
        )}

        {/* Revision History */}
        {tab === "history" && (
          <div>
            {revs.length > 0 ? (
              <div className="space-y-3">
                {[...revs].reverse().map((r, i) => (
                  <div key={i} className="bg-white/[0.02] rounded-xl p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-black text-xs text-primary">v{r.version}</span>
                      <span className="text-[10px] text-muted-foreground">{r.date}</span>
                    </div>
                    {r.author  && <p className="text-[10px] text-muted-foreground">👤 {r.author}</p>}
                    {r.changes && <p className="text-xs text-muted-foreground leading-relaxed mt-1">{r.changes}</p>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No revision history recorded.</p>
            )}
          </div>
        )}
      </div>

      {/* Legacy content sections fallback */}
      {legacySections.length > 0 && (
        <details className="roblox-card">
          <summary className="px-5 py-3 cursor-pointer text-xs font-black text-muted-foreground hover:text-foreground list-none flex items-center gap-2">
            <ChevronDown className="w-3 h-3" /> Legacy Sections ({legacySections.length})
          </summary>
          <div className="px-5 pb-5 space-y-3 pt-2">
            {legacySections.map((sec, i) => (
              <div key={i} className="bg-white/[0.02] rounded-xl overflow-hidden">
                <div className="px-4 py-2 border-b border-border">
                  <h3 className="font-black text-xs text-foreground">{sec.title}</h3>
                </div>
                <div className="px-4 py-3 space-y-2">
                  {sec.content && <p className="text-xs text-muted-foreground leading-relaxed">{sec.content}</p>}
                  {sec.subsections?.map((sub, j) => (
                    <div key={j} className="flex gap-2">
                      <div className="w-1 rounded-full bg-primary/30 flex-shrink-0 mt-1" />
                      <div>
                        <p className="text-xs font-black text-foreground">{sub.heading}</p>
                        <p className="text-xs text-muted-foreground leading-relaxed">{sub.body}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

// ─── Dynamic list editors ─────────────────────────────────────────────────────
function DefinitionsEditor({ value, onChange }: { value: Definition[]; onChange: (v: Definition[]) => void }) {
  return (
    <div className="space-y-2">
      {value.map((d, i) => (
        <div key={i} className="flex gap-2 items-start">
          <input className="rpg-input text-xs w-28 flex-shrink-0" placeholder="Term" value={d.term}
            onChange={e => onChange(value.map((x, j) => j === i ? { ...x, term: e.target.value } : x))} />
          <input className="rpg-input text-xs flex-1" placeholder="Definition" value={d.definition}
            onChange={e => onChange(value.map((x, j) => j === i ? { ...x, definition: e.target.value } : x))} />
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))}
            className="w-6 h-6 flex-shrink-0 rounded bg-destructive/10 hover:bg-destructive/20 flex items-center justify-center text-destructive mt-0.5">
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, { term: "", definition: "" }])}
        className="text-[10px] font-black text-primary hover:text-primary/80 flex items-center gap-1">
        <Plus className="w-3 h-3" /> Add Definition
      </button>
    </div>
  );
}

function ProceduresEditor({ value, onChange }: { value: ProcedureStep[]; onChange: (v: ProcedureStep[]) => void }) {
  return (
    <div className="space-y-2">
      {value.map((p, i) => (
        <div key={i} className="flex gap-2 items-start">
          <div className="w-6 h-6 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center flex-shrink-0 mt-1">
            <span className="text-[10px] font-black text-primary">{i + 1}</span>
          </div>
          <div className="flex-1 space-y-1">
            <input className="rpg-input text-xs w-full" placeholder="Step title" value={p.step}
              onChange={e => onChange(value.map((x, j) => j === i ? { ...x, step: e.target.value } : x))} />
            <textarea className="rpg-input text-xs w-full min-h-[50px] resize-none" placeholder="Step details (optional)"
              value={p.description ?? ""}
              onChange={e => onChange(value.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} />
          </div>
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))}
            className="w-6 h-6 flex-shrink-0 rounded bg-destructive/10 hover:bg-destructive/20 flex items-center justify-center text-destructive mt-1">
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, { step: "", description: "" }])}
        className="text-[10px] font-black text-primary hover:text-primary/80 flex items-center gap-1">
        <Plus className="w-3 h-3" /> Add Step
      </button>
    </div>
  );
}

function ReferencesEditor({ value, onChange }: { value: PolicyReference[]; onChange: (v: PolicyReference[]) => void }) {
  return (
    <div className="space-y-2">
      {value.map((r, i) => (
        <div key={i} className="flex gap-2 items-center">
          <input className="rpg-input text-xs flex-1" placeholder="Title" value={r.title}
            onChange={e => onChange(value.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} />
          <input className="rpg-input text-xs flex-1" placeholder="URL (optional)" value={r.url ?? ""}
            onChange={e => onChange(value.map((x, j) => j === i ? { ...x, url: e.target.value || undefined } : x))} />
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))}
            className="w-6 h-6 flex-shrink-0 rounded bg-destructive/10 hover:bg-destructive/20 flex items-center justify-center text-destructive">
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, { title: "" }])}
        className="text-[10px] font-black text-primary hover:text-primary/80 flex items-center gap-1">
        <Plus className="w-3 h-3" /> Add Reference
      </button>
    </div>
  );
}

function RevisionHistoryEditor({ value, onChange }: { value: RevisionEntry[]; onChange: (v: RevisionEntry[]) => void }) {
  const upd = (i: number, patch: Partial<RevisionEntry>) =>
    onChange(value.map((x, j) => j === i ? { ...x, ...patch } : x));
  return (
    <div className="space-y-3">
      {value.map((r, i) => (
        <div key={i} className="bg-white/[0.02] rounded-xl p-3 space-y-2">
          <div className="flex gap-2 items-center justify-between">
            <span className="text-[10px] font-black text-muted-foreground">Entry {i + 1}</span>
            <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))}
              className="w-5 h-5 rounded bg-destructive/10 hover:bg-destructive/20 flex items-center justify-center text-destructive">
              <X className="w-2.5 h-2.5" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input className="rpg-input text-xs" placeholder="Version" value={r.version}
              onChange={e => upd(i, { version: e.target.value })} />
            <input className="rpg-input text-xs" placeholder="Date" value={r.date}
              onChange={e => upd(i, { date: e.target.value })} />
            <input className="rpg-input text-xs" placeholder="Author" value={r.author}
              onChange={e => upd(i, { author: e.target.value })} />
          </div>
          <textarea className="rpg-input text-xs w-full min-h-[48px] resize-none" placeholder="Changes made…"
            value={r.changes} onChange={e => upd(i, { changes: e.target.value })} />
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, { version: "", date: "", author: "", changes: "" }])}
        className="text-[10px] font-black text-primary hover:text-primary/80 flex items-center gap-1">
        <Plus className="w-3 h-3" /> Add Revision Entry
      </button>
    </div>
  );
}

function TagsEditor({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [input, setInput] = useState("");
  function addTag() {
    const t = input.trim();
    if (t && !value.includes(t)) onChange([...value, t]);
    setInput("");
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map(t => (
          <span key={t} className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
            {t}
            <button type="button" onClick={() => onChange(value.filter(x => x !== t))}
              className="hover:text-destructive"><X className="w-2.5 h-2.5" /></button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input className="rpg-input text-xs flex-1" placeholder="Add tag…" value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }} />
        <button type="button" onClick={addTag}
          className="roblox-btn roblox-btn-ghost text-xs px-3 py-1.5">Add</button>
      </div>
    </div>
  );
}

// ─── Policy Form Data & Modal ─────────────────────────────────────────────────
interface PolicyFormData {
  title: string;
  doc_id: string;
  department_id: number | null;
  version: string;
  effective_date: string;
  review_date: string;
  owner: string;
  status: "draft" | "published" | "archived";
  purpose: string;
  scope: string;
  definitions: Definition[];
  policy_statement: string;
  procedures: ProcedureStep[];
  roles_responsibilities: string;
  compliance_exceptions: string;
  references: PolicyReference[];
  revision_history: RevisionEntry[];
  tags: string[];
}

// ─── Form Section ─────────────────────────────────────────────────────────────
function FormSection({
  number, title, hint, children,
}: {
  number: string; title: string; hint?: string; children: React.ReactNode;
}) {
  return (
    <div className="pb-6 mb-2 border-b border-border/60 last:border-0 last:pb-0">
      <div className="flex items-baseline gap-2.5 mb-3">
        <span className="text-[11px] font-black text-primary/60 w-6 text-right flex-shrink-0">§{number}</span>
        <div>
          <h3 className="font-black text-sm text-foreground">{title}</h3>
          {hint && <p className="text-[10px] text-muted-foreground mt-0.5">{hint}</p>}
        </div>
      </div>
      <div className="pl-8">{children}</div>
    </div>
  );
}

function PolicyModal({
  policy, onClose, onSaved, deptName, isAdmin, initial, allDepartments,
}: {
  policy?: Policy; onClose: () => void; onSaved: () => void;
  deptName: string | null; isAdmin: boolean;
  initial?: Partial<Policy>;
  allDepartments: Array<{ id: number; name: string }>;
}) {
  const isNew = !policy;

  const defaultDeptId = policy?.department_id
    ?? initial?.department_id
    ?? (allDepartments.find(d => d.name === (deptName ?? ""))?.id ?? allDepartments[0]?.id ?? null);

  const [form, setForm] = useState<PolicyFormData>({
    title:                  policy?.title                  ?? initial?.title                  ?? "",
    doc_id:                 policy?.doc_id                 ?? initial?.doc_id                 ?? "",
    department_id:          defaultDeptId,
    version:                policy?.version                ?? initial?.version                ?? "1.0",
    effective_date:         policy?.effective_date         ?? initial?.effective_date         ?? "",
    review_date:            policy?.review_date            ?? initial?.review_date            ?? "",
    owner:                  policy?.owner                  ?? initial?.owner                  ?? "",
    status:                 (policy?.status as PolicyFormData["status"]) ?? "draft",
    purpose:                policy?.purpose                ?? initial?.purpose                ?? "",
    scope:                  policy?.scope                  ?? initial?.scope                  ?? "",
    definitions:            policy?.definitions            ?? initial?.definitions            ?? [],
    policy_statement:       policy?.policy_statement       ?? initial?.policy_statement       ?? "",
    procedures:             policy?.procedures             ?? initial?.procedures             ?? [],
    roles_responsibilities: policy?.roles_responsibilities ?? initial?.roles_responsibilities ?? "",
    compliance_exceptions:  policy?.compliance_exceptions  ?? initial?.compliance_exceptions  ?? "",
    references:             policy?.references             ?? initial?.references             ?? [],
    revision_history:       policy?.revision_history       ?? initial?.revision_history       ?? [],
    tags:                   policy?.tags                   ?? initial?.tags                   ?? [],
  });

  const [busy,  setBusy]  = useState(false);
  const [error, setError] = useState("");

  function set<K extends keyof PolicyFormData>(k: K, v: PolicyFormData[K]) {
    setForm(f => ({ ...f, [k]: v }));
  }

  async function submit() {
    if (!form.title.trim()) return setError("Title is required — see Document Information above.");
    setBusy(true); setError("");
    try {
      const url    = isNew ? `${API}/api/policies` : `${API}/api/policies/${policy!.id}`;
      const method = isNew ? "POST" : "PATCH";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ...form }),
      });
      if (!res.ok) { const d = await res.json(); setError(d.message ?? "Failed"); return; }
      onSaved();
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-3xl z-10 flex flex-col max-h-[92vh] overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-base text-foreground">
              {isNew ? "New Policy" : "Edit Policy"}
            </h2>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              Fill in the sections below — only Title is required
            </p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        {/* Scrollable sectioned body */}
        <div className="overflow-y-auto flex-1 px-6 py-5 space-y-0">

          {/* ── § 1  Document Information ───────────────────────────────── */}
          <FormSection number="1" title="Document Information">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="rpg-label">Title *</label>
                <input className="rpg-input text-sm w-full" value={form.title}
                  onChange={e => set("title", e.target.value)} placeholder="e.g. HR Leave Policy" />
              </div>
              <div>
                <label className="rpg-label">Document ID</label>
                <input className="rpg-input text-sm w-full" value={form.doc_id}
                  onChange={e => set("doc_id", e.target.value)} placeholder="POL-HR-001" />
              </div>
              <div>
                <label className="rpg-label">
                  Department {!isAdmin && <span className="text-primary/60 normal-case font-normal">(your dept)</span>}
                </label>
                {isAdmin ? (
                  <select className="rpg-input text-sm w-full" value={form.department_id ?? ""}
                    onChange={e => set("department_id", e.target.value ? Number(e.target.value) : null)}>
                    <option value="">— Unassigned —</option>
                    {allDepartments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                ) : (
                  <div className="rpg-input text-sm opacity-60 cursor-not-allowed select-none">🏢 {deptName}</div>
                )}
              </div>
              <div>
                <label className="rpg-label">Owner / Responsible Party</label>
                <input className="rpg-input text-sm w-full" value={form.owner}
                  onChange={e => set("owner", e.target.value)} placeholder="e.g. HR Manager" />
              </div>
              <div>
                <label className="rpg-label">Version</label>
                <input className="rpg-input text-sm w-full" value={form.version}
                  onChange={e => set("version", e.target.value)} placeholder="1.0" />
              </div>
              <div>
                <label className="rpg-label">Effective Date</label>
                <input className="rpg-input text-sm w-full" value={form.effective_date}
                  onChange={e => set("effective_date", e.target.value)} placeholder="e.g. January 2026" />
              </div>
              <div>
                <label className="rpg-label">Review Date</label>
                <input className="rpg-input text-sm w-full" value={form.review_date}
                  onChange={e => set("review_date", e.target.value)} placeholder="e.g. January 2027" />
              </div>
              <div>
                <label className="rpg-label">Status</label>
                <select className="rpg-input text-sm w-full" value={form.status}
                  onChange={e => set("status", e.target.value as PolicyFormData["status"])}>
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="rpg-label flex items-center gap-1.5"><Tag className="w-3 h-3" /> Tags</label>
                <TagsEditor value={form.tags} onChange={v => set("tags", v)} />
              </div>
            </div>
          </FormSection>

          {/* ── § 2  Purpose ────────────────────────────────────────────── */}
          <FormSection number="2" title="Purpose" hint="Why this policy exists">
            <textarea className="rpg-input text-sm w-full min-h-[80px] resize-none"
              value={form.purpose} onChange={e => set("purpose", e.target.value)}
              placeholder="This policy exists to establish clear guidelines for…" />
          </FormSection>

          {/* ── § 3  Scope ──────────────────────────────────────────────── */}
          <FormSection number="3" title="Scope" hint="Who and what this policy applies to">
            <textarea className="rpg-input text-sm w-full min-h-[70px] resize-none"
              value={form.scope} onChange={e => set("scope", e.target.value)}
              placeholder="This policy applies to all full-time and part-time employees of…" />
          </FormSection>

          {/* ── § 4  Definitions ────────────────────────────────────────── */}
          <FormSection number="4" title="Definitions" hint="Key terms used in this policy">
            <DefinitionsEditor value={form.definitions} onChange={v => set("definitions", v)} />
          </FormSection>

          {/* ── § 5  Policy Statement ───────────────────────────────────── */}
          <FormSection number="5" title="Policy Statement"
            hint="Use numbered clauses (1., 1.1, 4.2.3) — each clause becomes individually searchable">
            <textarea className="rpg-input text-sm w-full min-h-[220px] resize-y font-mono leading-relaxed"
              value={form.policy_statement} onChange={e => set("policy_statement", e.target.value)}
              placeholder={"1 General Provisions\n1.1 This policy applies to all employees of Nextwo.\n1.2 All exceptions must be approved in writing by a director.\n\n2 Leave Entitlements\n2.1 Full-time employees are entitled to 20 days annual leave per year.\n2.2 Leave accrues from the employee's start date."} />
          </FormSection>

          {/* ── § 6  Procedures ─────────────────────────────────────────── */}
          <FormSection number="6" title="Procedures" hint="Step-by-step process for following this policy">
            <ProceduresEditor value={form.procedures} onChange={v => set("procedures", v)} />
          </FormSection>

          {/* ── § 7  Roles & Responsibilities ───────────────────────────── */}
          <FormSection number="7" title="Roles & Responsibilities"
            hint="Who is responsible for what under this policy">
            <textarea className="rpg-input text-sm w-full min-h-[100px] resize-none"
              value={form.roles_responsibilities}
              onChange={e => set("roles_responsibilities", e.target.value)}
              placeholder={"HR Manager — Owns and reviews this policy annually.\nLine Managers — Ensure team members are aware of and comply with this policy.\nEmployees — Responsible for following the procedures outlined."} />
          </FormSection>

          {/* ── § 8  Compliance & Exceptions ────────────────────────────── */}
          <FormSection number="8" title="Compliance & Exceptions"
            hint="Consequences of non-compliance and how exceptions are handled">
            <textarea className="rpg-input text-sm w-full min-h-[100px] resize-none"
              value={form.compliance_exceptions}
              onChange={e => set("compliance_exceptions", e.target.value)}
              placeholder={"Non-compliance may result in disciplinary action up to and including termination.\nException requests must be submitted in writing to HR and approved by a director."} />
          </FormSection>

          {/* ── § 9  References ─────────────────────────────────────────── */}
          <FormSection number="9" title="References" hint="Related documents, legislation, or external links">
            <ReferencesEditor value={form.references} onChange={v => set("references", v)} />
          </FormSection>

          {/* ── § 10  Revision History ──────────────────────────────────── */}
          <FormSection number="10" title="Revision History" hint="Record of changes made to this policy">
            <RevisionHistoryEditor value={form.revision_history} onChange={v => set("revision_history", v)} />
          </FormSection>

          {error && (
            <div className="flex items-center gap-2 text-destructive text-sm font-bold bg-destructive/10 rounded-xl px-3 py-3 mt-4">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex gap-3 px-6 py-4 border-t border-border flex-shrink-0">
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
function ConfirmDelete({ label, onClose, onConfirm }: {
  label: string; onClose: () => void; onConfirm: () => Promise<void>;
}) {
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

// ─── Import Preview ───────────────────────────────────────────────────────────
type ImportParsed = {
  title?: string; purpose?: string; scope?: string;
  definitions?: Array<{ term: string; definition: string }>;
  policy_statement?: string;
  procedures?: Array<{ step: string; description?: string }>;
  roles_responsibilities?: string; compliance_exceptions?: string;
  references?: Array<{ title: string; url?: string }>;
  revision_history?: Array<{ version: string; date: string; author: string; changes: string }>;
  tags?: string[];
};

function ImportPreviewModal({ preview, onAccept, onClose }: {
  preview: { filename: string; parsed: ImportParsed };
  onAccept: () => void;
  onClose: () => void;
}) {
  const { filename, parsed } = preview;

  // Build a summary of which template sections were found
  const found: Array<{ label: string; snippet: string }> = [];
  if (parsed.title)                  found.push({ label: "Title",                  snippet: parsed.title });
  if (parsed.purpose)                found.push({ label: "Purpose",                snippet: parsed.purpose.slice(0, 120) });
  if (parsed.scope)                  found.push({ label: "Scope",                  snippet: parsed.scope.slice(0, 120) });
  if (parsed.definitions?.length)    found.push({ label: "Definitions",            snippet: `${parsed.definitions.length} term(s): ${parsed.definitions.map(d => d.term).join(", ")}` });
  if (parsed.policy_statement)       found.push({ label: "Policy Statement",       snippet: parsed.policy_statement.slice(0, 200) });
  if (parsed.procedures?.length)     found.push({ label: "Procedures",             snippet: `${parsed.procedures.length} step(s): ${parsed.procedures.map(p => p.step).join(", ")}` });
  if (parsed.roles_responsibilities) found.push({ label: "Roles & Responsibilities", snippet: parsed.roles_responsibilities.slice(0, 120) });
  if (parsed.compliance_exceptions)  found.push({ label: "Compliance & Exceptions", snippet: parsed.compliance_exceptions.slice(0, 120) });
  if (parsed.references?.length)     found.push({ label: "References",             snippet: parsed.references.map(r => r.title).join(", ") });
  if (parsed.revision_history?.length) found.push({ label: "Revision History",    snippet: `${parsed.revision_history.length} entr${parsed.revision_history.length === 1 ? "y" : "ies"}` });
  if (parsed.tags?.length)           found.push({ label: "Tags",                   snippet: parsed.tags.join(", ") });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="roblox-card w-full max-w-lg z-10 flex flex-col max-h-[82vh] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-base">📄 Import Preview</h2>
            <p className="text-[10px] text-muted-foreground mt-0.5">AI extracted {found.length} template section{found.length !== 1 ? "s" : ""} from this document</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        <div className="overflow-y-auto flex-1 p-5 space-y-2">
          <p className="text-[10px] font-black text-muted-foreground uppercase tracking-wider mb-3">
            📎 {filename}
          </p>

          {found.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">
              No structured content could be extracted. The raw text will be placed in the Policy Statement field.
            </p>
          ) : (
            found.map((f, i) => (
              <div key={i} className="flex gap-3 bg-white/[0.02] rounded-xl px-4 py-3">
                <div className="flex-shrink-0 w-1 rounded-full bg-emerald-500/50 my-0.5" />
                <div className="min-w-0">
                  <p className="font-black text-[10px] text-emerald-400 uppercase tracking-wider mb-0.5">{f.label}</p>
                  <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">{f.snippet}</p>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-5 py-3 bg-white/[0.02] border-t border-border flex-shrink-0">
          <p className="text-[10px] text-muted-foreground">
            All extracted fields will be pre-filled in the editor. You can review and adjust them before saving.
          </p>
        </div>
        <div className="flex gap-3 px-5 py-4 border-t border-border flex-shrink-0">
          <button onClick={onClose} className="roblox-btn roblox-btn-ghost flex-1">Cancel</button>
          <button onClick={onAccept} className="roblox-btn roblox-btn-blue flex-1 flex items-center justify-center gap-2">
            <FileText size={14} /> Open in Editor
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
  const canDelete = isAdmin || user?.role === "MANAGER";
  const canManage = isAdmin || user?.role === "MANAGER";

  const [policies,        setPolicies]       = useState<Policy[]>([]);
  const [loading,         setLoading]        = useState(true);
  const [active,          setActive]         = useState<number | null>(null);
  const [highlightClause, setHighlightClause] = useState<string | null>(null);
  const [editing,         setEditing]        = useState<Policy | null | "new">(null);
  const [deleting,        setDeleting]       = useState<Policy | null>(null);
  const [deptName,        setDeptName]       = useState<string | null>(null);
  const [allDepartments,  setAllDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const [importing,       setImporting]      = useState(false);
  const [reparseLoading,  setReparseLoading] = useState(false);
  const [importPreview,   setImportPreview]  = useState<{
    filename: string;
    parsed: {
      title?: string; purpose?: string; scope?: string;
      definitions?: Array<{ term: string; definition: string }>;
      policy_statement?: string;
      procedures?: Array<{ step: string; description?: string }>;
      roles_responsibilities?: string; compliance_exceptions?: string;
      references?: Array<{ title: string; url?: string }>;
      revision_history?: Array<{ version: string; date: string; author: string; changes: string }>;
      tags?: string[];
    };
  } | null>(null);
  const [importInitial,   setImportInitial]  = useState<Partial<Policy> | null>(null);
  const [filterStatus,    setFilterStatus]   = useState<string>("all");
  const [collapsedDepts,  setCollapsedDepts] = useState<Set<string>>(new Set());
  const fileInputRef    = useRef<HTMLInputElement>(null);
  const reparseInputRef = useRef<HTMLInputElement>(null);

  // filterDept is derived directly from the URL — always in sync with navigation,
  // no separate state means no sync lag. Chip clicks call navigate() to update the
  // URL; this derived value updates on the same render cycle automatically.
  const __searchString = useSearch();
  const [, navigate]   = useLocation();
  const filterDept = React.useMemo(() => {
    const params = new URLSearchParams(__searchString);
    const d = params.get("dept");
    return d ? decodeURIComponent(d) : "all";
  }, [__searchString]);

  const toggleDept = (dept: string) =>
    setCollapsedDepts(prev => {
      const next = new Set(prev);
      next.has(dept) ? next.delete(dept) : next.add(dept);
      return next;
    });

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

  // Keep deptName in sync with the URL-derived filterDept for admin users.
  // Non-admin: deptName comes from the departments fetch above.
  React.useEffect(() => {
    if (!isAdmin) return;
    setDeptName(filterDept === "all" ? null : filterDept);
    setActive(null);
  }, [filterDept, isAdmin]);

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

  // Deep-link: /policies?policyId=7&clause=3.2 — navigated from Ask Me citation cards
  useEffect(() => {
    if (policies.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const policyId = params.get("policyId");
    const clause   = params.get("clause");
    if (!policyId) return;
    const id = parseInt(policyId, 10);
    if (isNaN(id)) return;
    const found = policies.find(p => p.id === id);
    if (!found) return;
    setActive(id);
    if (clause) {
      setHighlightClause(clause);
      // Scroll to clause after render — needs a short delay for the tab to mount
      setTimeout(() => {
        const el = document.querySelector(`[data-clause="${CSS.escape(clause)}"]`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        // Clear highlight after 3 s
        setTimeout(() => setHighlightClause(null), 3000);
      }, 400);
    }
    // Remove params from URL without reloading so back-nav works cleanly
    window.history.replaceState({}, "", window.location.pathname);
  }, [policies]);

  async function doDelete(p: Policy) {
    const res = await fetch(`${API}/api/policies/${p.id}`, { method: "DELETE", credentials: "include" });
    if (!res.ok) {
      let msg = `Delete failed (HTTP ${res.status})`;
      try {
        const ct = res.headers.get("content-type") ?? "";
        if (ct.includes("json")) { const e = await res.json(); msg = e.error ?? e.message ?? msg; }
        else { const t = await res.text(); if (t && t.length < 200) msg = t; }
      } catch { /* unparseable body — keep HTTP status message */ }
      toast({ title: "Error", description: msg, variant: "destructive" });
      setDeleting(null);
      return;
    }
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
      if (!res.ok) { const d = await res.json(); alert(d.message ?? "Import failed"); return; }
      const data = await res.json();
      setImportPreview(data);
    } catch { alert("Failed to import file. Please try again."); }
    finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleReparse(policyId: number, file: File) {
    setReparseLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`${API}/api/policies/${policyId}/reparse`, {
        method: "POST", credentials: "include", body: fd,
      });
      if (!res.ok) {
        const ct = res.headers.get("content-type") ?? "";
        let msg = `Reparse failed (HTTP ${res.status})`;
        try {
          if (ct.includes("json")) { const d = await res.json(); msg = d.message ?? msg; }
          else { const t = await res.text(); if (t && t.length < 200) msg = t; }
        } catch {}
        alert(msg);
        return;
      }
      await load();
    } catch { alert("Failed to reparse. Please try again."); }
    finally {
      setReparseLoading(false);
      if (reparseInputRef.current) reparseInputRef.current.value = "";
    }
  }

  function acceptImport() {
    if (!importPreview) return;
    const { parsed, filename } = importPreview;
    const deptId = allDepartments.find(d => d.name === (deptName ?? ""))?.id ?? allDepartments[0]?.id ?? null;
    setImportPreview(null);
    setImportInitial({
      title:                  parsed.title ?? filename.replace(/\.[^.]+$/, ""),
      doc_id:                 "",
      department_id:          deptId,
      version:                "1.0",
      effective_date:         "",
      owner:                  "",
      purpose:                parsed.purpose ?? "",
      scope:                  parsed.scope ?? "",
      definitions:            parsed.definitions ?? [],
      policy_statement:       parsed.policy_statement ?? "",
      procedures:             parsed.procedures ?? [],
      roles_responsibilities: parsed.roles_responsibilities ?? "",
      compliance_exceptions:  parsed.compliance_exceptions ?? "",
      references:             parsed.references ?? [],
      revision_history:       parsed.revision_history ?? [],
      tags:                   parsed.tags ?? [],
    } as Partial<Policy>);
    setEditing("new");
  }

  // ── Filter & group ────────────────────────────────────────────────────────
  // Defence-in-depth: non-admin users are locked to their own department even
  // if the API somehow returns extra policies. SUPER_ADMIN gets full access
  // with an optional per-department chip filter.
  const filteredByDept = isAdmin
    ? (filterDept !== "all"
        ? policies.filter(p => (p.department_name ?? p.category ?? "General") === filterDept)
        : policies)
    : policies.filter(p =>
        user?.departmentId != null
          ? p.department_id === user.departmentId
          : false
      );

  const filtered = filterStatus === "all"
    ? filteredByDept
    : filteredByDept.filter(p => (p.status ?? "draft") === filterStatus);

  // Auto-reset active policy when it falls outside the current filter.
  // Without this, clicking a dept chip or navigating via /policies?dept=XX leaves
  // the previously-selected policy visible in the detail panel even though it
  // belongs to a different department.
  React.useEffect(() => {
    if (active === null) return;
    const stillVisible = filtered.some(p => p.id === active);
    if (!stillVisible) {
      setActive(filtered[0]?.id ?? null);
    }
  }, [filterDept, filterStatus, filtered, active]);

  // Group by department for admin (only when showing "All")
  const grouped: Record<string, Policy[]> = {};
  for (const p of filtered) {
    const key = p.department_name ?? p.category ?? "General";
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(p);
  }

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
            <p className="text-muted-foreground text-sm mt-1">Official Nextwo internal documents</p>
          )}
        </div>
        {canManage && (
          <div className="flex items-center gap-2 flex-wrap">
            <input ref={fileInputRef} type="file" accept=".txt,.pdf,.docx,.xlsx" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleFileImport(f); }} />
            <button onClick={() => fileInputRef.current?.click()} disabled={importing}
              className="roblox-btn roblox-btn-ghost flex items-center gap-2">
              {importing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              {importing ? "Importing…" : "Import"}
            </button>
            <button onClick={() => { setImportInitial(null); setEditing("new"); }}
              className="roblox-btn roblox-btn-blue flex items-center gap-2">
              <Plus size={15} /> Add Policy
            </button>
          </div>
        )}
      </div>

      {/* Department chips — admin: fixed short-label chips; non-admin: their dept locked */}
      {!loading && (isAdmin ? (
        <div className="flex items-center gap-1.5 flex-wrap">
          {[{ label: "All", value: "all" }, ...allDepartments.map(d => ({ label: d.name, value: d.name }))].map(({ label, value }) => (
            <button key={value} onClick={() => {
              navigate(value === "all" ? "/policies" : `/policies?dept=${encodeURIComponent(value)}`);
              const first = value === "all"
                ? policies[0]?.id ?? null
                : (policies.find(p => (p.department_name ?? p.category ?? "General") === value)?.id ?? null);
              setActive(first);
            }}
              className={cn(
                "text-[11px] font-black px-3 py-1.5 rounded-full border transition-all",
                filterDept === value
                  ? "bg-primary text-primary-foreground border-primary shadow-[0_0_12px_rgba(99,102,241,0.35)]"
                  : "bg-white/5 text-muted-foreground border-border hover:bg-white/10 hover:text-foreground"
              )}>
              {label}
            </button>
          ))}
        </div>
      ) : deptName ? (
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground pr-1">Department</span>
          <span className="text-xs font-black px-3 py-1.5 rounded-full border bg-primary/10 text-primary border-primary/40">
            🏢 {deptName}
          </span>
        </div>
      ) : null)}

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
      ) : policies.length === 0 ? (
        <div className="roblox-card py-20 text-center">
          <div className="text-4xl mb-3">📋</div>
          {!isAdmin && !deptName ? (
            <>
              <p className="font-black text-muted-foreground">No department assigned</p>
              <p className="text-xs text-muted-foreground mt-1">Ask an administrator to assign you to a department.</p>
            </>
          ) : (
            <>
              <p className="font-black text-muted-foreground">No policies yet{deptName ? ` for ${deptName}` : ""}.</p>
              {canManage && (
                <button onClick={() => setEditing("new")}
                  className="roblox-btn roblox-btn-blue mt-4 mx-auto flex items-center gap-2">
                  <Plus size={15} /> Add First Policy
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-5 items-start">
          {/* Sidebar list */}
          <div className="space-y-3">
            {/* Status filter */}
            <div className="flex gap-1 flex-wrap">
              {(canManage
                ? ["all", "published", "draft", "archived"]
                : ["all", "published"]
              ).map(s => (
                <button key={s} onClick={() => setFilterStatus(s)}
                  className={cn("text-[10px] font-black px-2.5 py-1 rounded-full border transition-all",
                    filterStatus === s
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-white/5 text-muted-foreground border-border hover:bg-white/10")}>
                  {s === "all" ? "All" : STATUS_LABEL[s]}
                </button>
              ))}
            </div>

            {/* Policy groups */}
            {isAdmin ? (
              filterDept !== "all" ? (
                // Single-dept mode: collapsible section header + flat list
                <div className="space-y-1">
                  <DeptSectionHeader
                    dept={filterDept}
                    count={filtered.length}
                    isOpen={!collapsedDepts.has(filterDept)}
                    onToggle={() => toggleDept(filterDept)}
                  />
                  {!collapsedDepts.has(filterDept) && filtered.map(p => (
                    <PolicyListItem key={p.id} policy={p} isActive={active === p.id}
                      canDelete={canDelete} canManage={canManage}
                      onClick={() => setActive(p.id)}
                      onEdit={() => setEditing(p)}
                      onDelete={() => setDeleting(p)} />
                  ))}
                </div>
              ) : (
                // All-dept mode: collapsible section headers with policy counts
                Object.entries(grouped).sort(([a], [b]) => a.localeCompare(b)).map(([dept, deptPolicies]) => (
                  <div key={dept} className="space-y-1">
                    <DeptSectionHeader
                      dept={dept}
                      count={deptPolicies.length}
                      isOpen={!collapsedDepts.has(dept)}
                      onToggle={() => toggleDept(dept)}
                    />
                    {!collapsedDepts.has(dept) && deptPolicies.map(p => (
                      <PolicyListItem key={p.id} policy={p} isActive={active === p.id}
                        canDelete={canDelete} canManage={canManage}
                        onClick={() => setActive(p.id)}
                        onEdit={() => setEditing(p)}
                        onDelete={() => setDeleting(p)} />
                    ))}
                  </div>
                ))
              )
            ) : (
              // Non-admin: collapsible section header for their own department
              <div className="space-y-1">
                {deptName && (
                  <DeptSectionHeader
                    dept={deptName}
                    count={filtered.length}
                    isOpen={!collapsedDepts.has(deptName)}
                    onToggle={() => toggleDept(deptName)}
                  />
                )}
                {(!deptName || !collapsedDepts.has(deptName)) && filtered.map(p => (
                  <PolicyListItem key={p.id} policy={p} isActive={active === p.id}
                    canDelete={canDelete} canManage={canManage}
                    onClick={() => setActive(p.id)}
                    onEdit={() => setEditing(p)}
                    onDelete={() => setDeleting(p)} />
                ))}
              </div>
            )}

            {filtered.length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-6">
                No {filterStatus !== "all" ? filterStatus : ""} policies.
              </p>
            )}
          </div>

          {/* Viewer */}
          <div>
            {activePolicy ? (
              <div className="space-y-3">
                {canManage && (
                  <div className="flex gap-2 justify-end flex-wrap">
                    <input ref={reparseInputRef} type="file" accept=".txt,.pdf,.docx,.xlsx" className="hidden"
                      onChange={e => {
                        const f = e.target.files?.[0];
                        if (f && activePolicy) handleReparse(activePolicy.id, f);
                      }} />
                    <button onClick={() => reparseInputRef.current?.click()} disabled={reparseLoading}
                      className="roblox-btn roblox-btn-ghost text-xs flex items-center gap-1.5"
                      title="Re-upload source file to re-parse this policy">
                      {reparseLoading
                        ? <Loader2 size={12} className="animate-spin" />
                        : <Upload size={12} />}
                      Reupload
                    </button>
                    <button onClick={() => setEditing(activePolicy)}
                      className="roblox-btn roblox-btn-ghost text-xs flex items-center gap-1.5">
                      <Edit2 size={12} /> Edit
                    </button>
                    {canDelete && (
                      <button onClick={() => setDeleting(activePolicy)}
                        className="roblox-btn roblox-btn-ghost text-xs flex items-center gap-1.5 text-destructive hover:text-destructive">
                        <Trash2 size={12} /> Delete
                      </button>
                    )}
                  </div>
                )}
                <PolicyViewer policy={activePolicy} highlightClause={highlightClause} />
              </div>
            ) : (
              <div className="roblox-card py-16 text-center text-muted-foreground text-sm">
                Select a policy from the list to view it.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      {importPreview && (
        <ImportPreviewModal preview={importPreview}
          onAccept={acceptImport} onClose={() => setImportPreview(null)} />
      )}

      {editing && (
        <PolicyModal
          policy={editing === "new" ? undefined : editing}
          initial={editing === "new" ? (importInitial ?? undefined) : undefined}
          onClose={() => { setEditing(null); setImportInitial(null); }}
          onSaved={() => { setEditing(null); setImportInitial(null); load(); }}
          deptName={deptName}
          isAdmin={isAdmin}
          allDepartments={allDepartments}
        />
      )}

      {deleting && (
        <ConfirmDelete label={deleting.title} onClose={() => setDeleting(null)}
          onConfirm={() => doDelete(deleting)} />
      )}
    </div>
  );
}

// ─── Policy List Item ─────────────────────────────────────────────────────────
function PolicyListItem({ policy, isActive, canDelete, canManage, onClick, onEdit, onDelete }: {
  policy: Policy; isActive: boolean; canDelete: boolean; canManage: boolean;
  onClick: () => void; onEdit: () => void; onDelete: () => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") onClick(); }}
      className={cn(
        "w-full text-left rounded-xl border transition-all px-3 py-2.5 group cursor-pointer",
        isActive
          ? "bg-primary/10 border-primary/40 text-foreground"
          : "bg-white/[0.02] border-border hover:bg-white/5 hover:border-border/80"
      )}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <p className={cn("font-black text-xs leading-snug truncate", isActive ? "text-foreground" : "text-foreground/80")}>
            {policy.title}
          </p>
          {policy.doc_id && (
            <p className="text-[10px] text-muted-foreground mt-0.5">{policy.doc_id}</p>
          )}
          <div className="flex items-center gap-2 mt-1">
            <StatusBadge status={policy.status} />
            {policy.version && (
              <span className="text-[10px] text-muted-foreground">v{policy.version}</span>
            )}
          </div>
        </div>
        {canManage && isActive && (
          <div className="flex gap-1 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
            <button type="button" onClick={e => { e.stopPropagation(); onEdit(); }}
              className="w-5 h-5 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center text-muted-foreground">
              <Edit2 className="w-2.5 h-2.5" />
            </button>
            {canDelete && (
              <button type="button" onClick={e => { e.stopPropagation(); onDelete(); }}
                className="w-5 h-5 rounded bg-destructive/10 hover:bg-destructive/20 flex items-center justify-center text-destructive">
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
