import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import {
  useListDocuments, useCreateDocument, useUpdateDocument, useDeleteDocument, useApproveDocument,
  useListDepartments, DocumentType, DocumentStatus, type Document
} from "@workspace/api-client-react";
import { motion, AnimatePresence } from "framer-motion";
import { Modal } from "@/components/Modal";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { cn } from "@/lib/utils";
import confetti from "canvas-confetti";
import { ObjectUploader } from "@workspace/object-storage-web";
import type { UploadResult } from "@uppy/core";

const BASE = import.meta.env.BASE_URL;

const docSchema = z.object({
  title: z.string().min(1, "Title required"),
  content: z.string().optional(),
  type: z.enum([DocumentType.POLICY, DocumentType.PROCEDURE, DocumentType.GUIDE, DocumentType.KPI, DocumentType.OKR]),
  departmentId: z.coerce.number().min(1, "Department required"),
  fileUrl: z.string().optional().nullable(),
  fileName: z.string().optional().nullable(),
});
type DocForm = z.infer<typeof docSchema>;

const TYPE_META: Record<string, { emoji: string; label: string; color: string }> = {
  POLICY:    { emoji: "📜", label: "Policy",     color: "text-blue-400" },
  PROCEDURE: { emoji: "⚙️",  label: "Procedure",  color: "text-purple-400" },
  GUIDE:     { emoji: "🗺️", label: "Guide",      color: "text-emerald-400" },
  KPI:       { emoji: "📊", label: "KPI Quest",   color: "text-amber-400" },
  OKR:       { emoji: "🎯", label: "OKR Quest",   color: "text-rose-400" },
};

function getDifficultyStars(type: string) {
  const diff: Record<string, number> = { POLICY: 1, GUIDE: 2, PROCEDURE: 3, KPI: 4, OKR: 5 };
  return diff[type] ?? 2;
}

interface QuizQuestion { question: string; options: string[]; answer: string; }

interface Completion {
  id: number;
  document_id: number;
  user_id: number;
  file_url: string | null;
  file_name: string | null;
  notes: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewed_by: number | null;
  reviewed_at: string | null;
  created_at: string;
  username: string;
  avatar: string | null;
}

// ── Request a presigned upload URL ────────────────────────────────────────────
async function requestUploadUrl(fileName: string, fileType: string) {
  const res = await fetch(`${BASE}api/storage/uploads/request-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ fileName, fileType }),
  });
  if (!res.ok) throw new Error("Failed to get upload URL");
  return res.json() as Promise<{ uploadUrl: string; objectPath: string }>;
}

// ── Trivia Modal ──────────────────────────────────────────────────────────────
function TriviaModal({ doc, onClose, onSuccess }: {
  doc: Document & { quizQuestions?: QuizQuestion[]; goldReward?: number };
  onClose: () => void;
  onSuccess: (gold: number) => void;
}) {
  const gold = (doc as unknown as { goldReward?: number }).goldReward ?? 50;
  const questions: QuizQuestion[] = Array.isArray((doc as unknown as { quizQuestions?: unknown }).quizQuestions)
    ? (doc as unknown as { quizQuestions: QuizQuestion[] }).quizQuestions : [];

  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const [completed, setCompleted] = useState(false);

  if (questions.length === 0) {
    return (
      <div className="text-center p-6">
        <div className="text-4xl mb-3">📜</div>
        <p className="text-lg font-bold text-foreground">No trivia available yet</p>
        <p className="text-muted-foreground text-sm mb-4">This quest has no quiz questions.</p>
        <button onClick={onClose} className="roblox-btn roblox-btn-ghost">Close</button>
      </div>
    );
  }

  const q = questions[step];

  function handleAnswer(opt: string) {
    if (selected) return;
    setSelected(opt);
    if (opt === q.answer) {
      setTimeout(async () => {
        if (step + 1 < questions.length) {
          setStep(s => s + 1);
          setSelected(null);
        } else {
          setCompleted(true);
          try {
            await fetch(`${BASE}api/documents/${doc.id}/complete-quest`, {
              method: "POST", credentials: "include",
            });
          } catch { /* best-effort */ }
          confetti({ particleCount: 120, spread: 90, origin: { y: 0.4 } });
          onSuccess(gold);
        }
      }, 700);
    } else {
      setWrong(true);
      setTimeout(() => { setSelected(null); setWrong(false); }, 1200);
    }
  }

  if (completed) {
    return (
      <div className="text-center p-8 space-y-4">
        <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 280 }}>
          <div className="text-6xl mb-3">🏆</div>
          <h3 className="text-3xl text-foreground">Finished Task</h3>
          <p className="text-muted-foreground mt-1">All questions answered correctly!</p>
          <div className="gold-badge text-xl px-8 py-3 mx-auto mt-4 inline-flex">
            🪙 +{gold} Gold Earned!
          </div>
        </motion.div>
        <button onClick={onClose} className="roblox-btn roblox-btn-blue w-full py-3 mt-2">
          ⚔️ Back to Quest Board
        </button>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center gap-3">
        <div className="flex-1 bar-track">
          <div className="bar-fill-blue" style={{ width: `${(step / questions.length) * 100}%` }} />
        </div>
        <span className="text-xs font-bold text-muted-foreground shrink-0">{step + 1}/{questions.length}</span>
      </div>
      <div>
        <div className="text-xs font-black uppercase tracking-widest text-primary mb-2">Question {step + 1}</div>
        <p className="text-lg font-bold text-foreground leading-snug">{q.question}</p>
      </div>
      <div className="space-y-2">
        {q.options.map((opt, i) => {
          const isSelected = selected === opt;
          const isCorrect = isSelected && opt === q.answer;
          const isWrong = isSelected && opt !== q.answer;
          return (
            <button key={i} onClick={() => handleAnswer(opt)} disabled={!!selected}
              className={cn(
                "w-full text-left p-3.5 rounded-xl border-2 font-bold text-sm transition-all duration-200",
                isCorrect && "border-emerald-400 bg-emerald-400/15 text-emerald-300 scale-[1.01]",
                isWrong && "border-red-500 bg-red-500/15 text-red-400 animate-shake",
                !isSelected && !selected && "border-border bg-secondary/50 text-foreground hover:border-primary/50 hover:bg-primary/5 hover:scale-[1.01]",
                !isSelected && selected && "border-border bg-secondary/30 text-muted-foreground opacity-50",
              )}
            >
              <span className="inline-block w-6 opacity-60">{["A", "B", "C", "D"][i]}.</span>
              {opt}
              {isCorrect && " ✅"}
              {isWrong && " ❌"}
            </button>
          );
        })}
      </div>
      {wrong && (
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-red-400 text-sm font-bold text-center">
          ❌ Wrong! Pick the correct answer.
        </motion.p>
      )}
    </div>
  );
}

// ── Submit Evidence Modal ─────────────────────────────────────────────────────
function SubmitEvidenceModal({ doc, onClose, onSuccess }: {
  doc: Document;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const pendingPathRef = React.useRef<string | null>(null);

  async function handleGetUploadParams(file: { name: string; type: string }) {
    const { uploadUrl, objectPath } = await requestUploadUrl(file.name, file.type);
    pendingPathRef.current = objectPath;
    return { method: "PUT" as const, url: uploadUrl };
  }

  function handleUploadComplete(result: UploadResult<Record<string, unknown>, Record<string, unknown>>) {
    if (result.successful.length > 0 && pendingPathRef.current) {
      setUploadedUrl(pendingPathRef.current);
      setUploadedName(result.successful[0].name ?? "uploaded-file");
    }
  }

  async function handleSubmit() {
    setErr(null);
    setSubmitting(true);
    try {
      const res = await fetch(`${BASE}api/documents/${doc.id}/submit-completion`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ file_url: uploadedUrl, file_name: uploadedName, notes }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { message?: string }).message ?? "Submission failed");
      }
      setDone(true);
      confetti({ particleCount: 60, spread: 70, origin: { y: 0.5 } });
      setTimeout(() => { onSuccess(); onClose(); }, 1800);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="text-center p-8">
        <div className="text-5xl mb-3">✅</div>
        <h3 className="text-xl font-black text-foreground">Evidence Submitted!</h3>
        <p className="text-muted-foreground text-sm mt-1">Waiting for manager review…</p>
      </div>
    );
  }

  return (
    <div className="p-5 space-y-4">
      <div className="roblox-card p-3 bg-blue-500/5 border border-blue-500/20">
        <p className="text-xs font-bold text-blue-400">📋 Submitting evidence for:</p>
        <p className="text-sm font-black text-foreground mt-0.5">{doc.title}</p>
      </div>

      {/* File upload */}
      <div>
        <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-2 block">
          Attach Evidence File <span className="text-muted-foreground/50 normal-case font-normal">(optional)</span>
        </label>
        {uploadedUrl ? (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
            <span className="text-lg">📎</span>
            <span className="text-sm font-bold text-emerald-400 flex-1 truncate">{uploadedName}</span>
            <button onClick={() => { setUploadedUrl(null); setUploadedName(null); }} className="text-xs text-muted-foreground hover:text-destructive">✕</button>
          </div>
        ) : (
          <ObjectUploader
            onGetUploadParameters={handleGetUploadParams}
            onComplete={handleUploadComplete}
            maxFileSize={20 * 1024 * 1024}
            buttonClassName="roblox-btn roblox-btn-ghost w-full py-3 text-sm"
          >
            📎 Upload Evidence File
          </ObjectUploader>
        )}
      </div>

      {/* Notes */}
      <div>
        <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Notes</label>
        <textarea
          value={notes}
          onChange={e => setNotes(e.target.value)}
          rows={3}
          placeholder="Add any notes for the reviewer…"
          className="roblox-input resize-none"
        />
      </div>

      {err && <p className="text-destructive text-xs font-bold">{err}</p>}

      <div className="flex gap-3">
        <button onClick={handleSubmit} disabled={submitting} className="roblox-btn roblox-btn-blue flex-1 py-2.5">
          {submitting ? "Submitting…" : "✅ Submit Evidence"}
        </button>
        <button onClick={onClose} className="roblox-btn roblox-btn-ghost py-2.5">Cancel</button>
      </div>
    </div>
  );
}

// ── View Completions Modal (Manager) ──────────────────────────────────────────
function ViewCompletionsModal({ doc, onClose }: { doc: Document; onClose: () => void }) {
  const [completions, setCompletions] = useState<Completion[]>([]);
  const [loading, setLoading] = useState(true);
  const [actioning, setActioning] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${BASE}api/documents/${doc.id}/completions`, { credentials: "include" });
      if (res.ok) setCompletions(await res.json());
    } finally {
      setLoading(false);
    }
  }, [doc.id]);

  useEffect(() => { load(); }, [load]);

  async function handleAction(cid: number, action: "approve" | "reject") {
    setActioning(cid);
    try {
      await fetch(`${BASE}api/documents/${doc.id}/completions/${cid}/${action}`, {
        method: "POST", credentials: "include",
      });
      await load();
    } finally {
      setActioning(null); }
  }

  const statusBadge = (s: string) => {
    if (s === "APPROVED") return <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">✅ APPROVED</span>;
    if (s === "REJECTED") return <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/25">❌ REJECTED</span>;
    return <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/25">⏳ PENDING</span>;
  };

  return (
    <div className="p-5 space-y-4">
      <div className="text-xs font-bold text-muted-foreground">
        {completions.length} submission{completions.length !== 1 ? "s" : ""} for <strong className="text-foreground">{doc.title}</strong>
      </div>

      {loading ? (
        <div className="py-8 text-center text-muted-foreground text-sm">Loading…</div>
      ) : completions.length === 0 ? (
        <div className="py-10 text-center">
          <div className="text-4xl mb-2">📭</div>
          <p className="text-muted-foreground text-sm font-bold">No submissions yet</p>
        </div>
      ) : (
        <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
          {completions.map(c => (
            <div key={c.id} className="roblox-card p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xl">{c.avatar ?? "🧑"}</span>
                  <span className="font-black text-sm text-foreground">{c.username}</span>
                </div>
                {statusBadge(c.status)}
              </div>

              {c.file_url && (
                <a
                  href={`${BASE}api/storage/objects/${c.file_url}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-xs font-bold text-primary hover:underline"
                >
                  📎 {c.file_name ?? "View Attachment"}
                </a>
              )}

              {c.notes && <p className="text-xs text-muted-foreground italic">"{c.notes}"</p>}

              <p className="text-[10px] text-muted-foreground">
                Submitted: {new Date(c.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })}
              </p>

              {c.status === "PENDING" && (
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => handleAction(c.id, "approve")}
                    disabled={actioning === c.id}
                    className="roblox-btn roblox-btn-green flex-1 py-1.5 text-xs"
                  >
                    {actioning === c.id ? "…" : "✅ Approve"}
                  </button>
                  <button
                    onClick={() => handleAction(c.id, "reject")}
                    disabled={actioning === c.id}
                    className="roblox-btn roblox-btn-red flex-1 py-1.5 text-xs"
                  >
                    {actioning === c.id ? "…" : "❌ Reject"}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <button onClick={onClose} className="roblox-btn roblox-btn-ghost w-full py-2.5">Close</button>
    </div>
  );
}

// ── My Completion Badge ───────────────────────────────────────────────────────
function MyCompletionBadge({ docId, myCompletions }: { docId: number; myCompletions: { document_id: number; status: string }[] }) {
  const record = myCompletions.find(c => c.document_id === docId);
  if (!record) return null;
  if (record.status === "APPROVED") return <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">✅ Done</span>;
  if (record.status === "REJECTED") return <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/25">❌ Rejected</span>;
  return <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/25">⏳ Under Review</span>;
}

// ── Main DocumentsPage ────────────────────────────────────────────────────────
export function DocumentsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const isManager = user?.role === "MANAGER";
  const canManage = isAdmin || isManager;

  const { data: documents = [], isLoading, refetch } = useListDocuments({});
  const { data: departments = [] } = useListDepartments();
  const createMutation = useCreateDocument();
  const updateMutation = useUpdateDocument();
  const deleteMutation = useDeleteDocument();
  const approveMutation = useApproveDocument();

  const [showCreate, setShowCreate] = useState(false);
  const [editDoc, setEditDoc] = useState<Document | null>(null);
  const [triviaDoc, setTriviaDoc] = useState<Document | null>(null);
  const [evidenceDoc, setEvidenceDoc] = useState<Document | null>(null);
  const [completionsDoc, setCompletionsDoc] = useState<Document | null>(null);
  const [goldToast, setGoldToast] = useState<number | null>(null);
  const [localGold, setLocalGold] = useState(user?.goldBalance ?? 0);

  // Track my own completions for status badges
  const [myCompletions, setMyCompletions] = useState<{ document_id: number; status: string }[]>([]);

  useEffect(() => {
    fetch(`${BASE}api/documents/my-completions`, { credentials: "include" })
      .then(r => r.ok ? r.json() : [])
      .then((data: { document_id: number; status: string }[]) => setMyCompletions(data))
      .catch(() => {});
  }, []);

  // ── Form state for create/edit ─────────────────────────────────────────────
  const [formFileUrl, setFormFileUrl] = useState<string | null>(null);
  const [formFileName, setFormFileName] = useState<string | null>(null);
  const pendingFormPath = React.useRef<string | null>(null);

  const { register, handleSubmit, reset, setValue, formState: { errors } } = useForm<DocForm>({
    resolver: zodResolver(docSchema),
    defaultValues: { type: DocumentType.POLICY },
  });

  function showGoldToast(gold: number) {
    setLocalGold(g => g + gold);
    setGoldToast(gold);
    setTimeout(() => setGoldToast(null), 3500);
  }

  async function onCreate(data: DocForm) {
    await createMutation.mutateAsync({ data: {
      title: data.title, content: data.content ?? "", type: data.type,
      departmentId: data.departmentId, fileUrl: formFileUrl ?? null, fileName: formFileName ?? null,
    }});
    reset(); setFormFileUrl(null); setFormFileName(null); setShowCreate(false); refetch();
  }

  async function onEdit(data: DocForm) {
    if (!editDoc) return;
    await updateMutation.mutateAsync({ id: editDoc.id, data: {
      title: data.title, content: data.content ?? "", type: data.type,
      fileUrl: formFileUrl ?? editDoc.fileUrl ?? null,
      fileName: formFileName ?? editDoc.fileName ?? null,
    }});
    setEditDoc(null); setFormFileUrl(null); setFormFileName(null); refetch();
  }

  async function onDelete(id: number) {
    if (!confirm("Delete this quest?")) return;
    await deleteMutation.mutateAsync({ id }); refetch();
  }

  async function onApprove(id: number) {
    await approveMutation.mutateAsync({ id }); refetch();
  }

  const approved = documents.filter(d => d.status === DocumentStatus.APPROVED);
  const pending = documents.filter(d => d.status !== DocumentStatus.APPROVED);

  // ── Quest Form ──────────────────────────────────────────────────────────────
  const QuestForm = ({ onSubmit, submitLabel }: { onSubmit: (d: DocForm) => void; submitLabel: string }) => (
    <form onSubmit={handleSubmit(onSubmit)} className="p-5 space-y-4">
      <div>
        <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Quest Title</label>
        <input {...register("title")} placeholder="Enter quest name..." className="roblox-input" />
        {errors.title && <p className="text-destructive text-xs mt-1">{errors.title.message}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Type</label>
          <select {...register("type")} className="roblox-input">
            {Object.entries(TYPE_META).map(([k, v]) => <option key={k} value={k}>{v.emoji} {v.label}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Guild</label>
          <select {...register("departmentId")} className="roblox-input">
            <option value="">Select guild...</option>
            {departments.map((d: { id: number; name: string }) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          {errors.departmentId && <p className="text-destructive text-xs mt-1">{errors.departmentId.message}</p>}
        </div>
      </div>
      <div>
        <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Description</label>
        <textarea {...register("content")} rows={3} placeholder="Quest lore..." className="roblox-input resize-none" />
      </div>

      {/* Attachment for the document itself */}
      <div>
        <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">
          Policy / Procedure File <span className="font-normal normal-case text-muted-foreground/60">(optional)</span>
        </label>
        {formFileUrl ? (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
            <span className="text-lg">📎</span>
            <span className="text-sm font-bold text-emerald-400 flex-1 truncate">{formFileName ?? "Attached file"}</span>
            <button type="button" onClick={() => { setFormFileUrl(null); setFormFileName(null); setValue("fileUrl", null); setValue("fileName", null); }} className="text-xs text-muted-foreground hover:text-destructive">✕</button>
          </div>
        ) : (
          <ObjectUploader
            onGetUploadParameters={async (file) => {
              const { uploadUrl, objectPath } = await requestUploadUrl(file.name, file.type as string);
              pendingFormPath.current = objectPath;
              return { method: "PUT" as const, url: uploadUrl };
            }}
            onComplete={(result) => {
              if (result.successful.length > 0 && pendingFormPath.current) {
                setFormFileUrl(pendingFormPath.current);
                setFormFileName(result.successful[0].name ?? "document");
                setValue("fileUrl", pendingFormPath.current);
                setValue("fileName", result.successful[0].name ?? "document");
              }
            }}
            maxFileSize={25 * 1024 * 1024}
            buttonClassName="roblox-btn roblox-btn-ghost w-full py-2.5 text-sm"
          >
            📎 Attach Policy File
          </ObjectUploader>
        )}
      </div>

      <div className="flex gap-3 pt-1">
        <button type="submit" disabled={createMutation.isPending || updateMutation.isPending} className="roblox-btn roblox-btn-blue flex-1 py-2.5">{submitLabel}</button>
        <button type="button" onClick={() => { setShowCreate(false); setEditDoc(null); reset(); setFormFileUrl(null); setFormFileName(null); }} className="roblox-btn roblox-btn-ghost py-2.5">Cancel</button>
      </div>
    </form>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-4xl text-foreground">📜 Quest Board</h1>
          <p className="text-muted-foreground text-sm mt-1">Complete quests, submit evidence, and earn gold</p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="gold-badge">🪙 {localGold.toLocaleString()}</div>
          {canManage && (
            <button onClick={() => { reset(); setFormFileUrl(null); setFormFileName(null); setShowCreate(true); }} className="roblox-btn roblox-btn-blue">➕ New Quest</button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20"><div className="text-5xl animate-bounce">⚔️</div></div>
      ) : (
        <div className="space-y-8">
          {/* Active Quests */}
          <div>
            <div className="flex items-center gap-2 mb-4">
              <h2 className="text-xl text-foreground">⚔️ Active Quests</h2>
              <span className="bg-emerald-500/15 text-emerald-400 text-xs font-black px-2 py-0.5 rounded-full border border-emerald-500/25">{approved.length} available</span>
            </div>
            {approved.length === 0 ? (
              <div className="text-center py-12 roblox-card">
                <div className="text-4xl mb-3">🏜️</div>
                <p className="font-black text-muted-foreground">No active quests yet</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {approved.map((doc, i) => {
                  const meta = TYPE_META[doc.type] ?? { emoji: "📄", label: doc.type, color: "text-primary" };
                  const stars = getDifficultyStars(doc.type);
                  const gold = (doc as unknown as { goldReward?: number }).goldReward ?? 50;
                  const questions = (doc as unknown as { quizQuestions?: QuizQuestion[] }).quizQuestions ?? [];
                  const hasTrivia = questions.length > 0;
                  const myRecord = myCompletions.find(c => c.document_id === doc.id);
                  const isApproved = myRecord?.status === "APPROVED";
                  return (
                    <motion.div key={doc.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="quest-card group">
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="flex items-center gap-2.5">
                          <span className="text-2xl">{meta.emoji}</span>
                          <div>
                            <div className={`text-[10px] font-black uppercase tracking-widest ${meta.color}`}>{meta.label}</div>
                            <h3 className="font-black text-foreground text-sm leading-tight">{doc.title}</h3>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <div className="gold-badge shrink-0 text-xs">🪙 {gold}</div>
                          <MyCompletionBadge docId={doc.id} myCompletions={myCompletions} />
                        </div>
                      </div>

                      {doc.content && <p className="text-xs text-muted-foreground mb-3 line-clamp-2">{doc.content}</p>}

                      {/* Attached policy file link */}
                      {doc.fileUrl && (
                        <a
                          href={`${BASE}api/storage/objects/${doc.fileUrl}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1.5 text-[11px] font-bold text-primary hover:underline mb-2"
                        >
                          📎 {doc.fileName ?? "View Policy Document"}
                        </a>
                      )}

                      <div className="flex items-center gap-2 mb-3">
                        <span className="text-xs text-muted-foreground">Difficulty:</span>
                        <div className="flex">{Array.from({ length: 5 }).map((_, j) => <span key={j} className={`text-sm ${j < stars ? "text-amber-400" : "text-muted-foreground/25"}`}>★</span>)}</div>
                        <span className="text-xs text-muted-foreground ml-auto">{questions.length} questions</span>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Quiz button */}
                        <button
                          onClick={() => setTriviaDoc(doc)}
                          disabled={!hasTrivia || isApproved}
                          className={`roblox-btn py-2 text-xs ${hasTrivia && !isApproved ? "roblox-btn-gold" : "roblox-btn-ghost opacity-50 cursor-not-allowed"}`}
                        >
                          {isApproved ? "✅ Done" : hasTrivia ? "⚔️ Start Quest" : "🔒 No Quiz"}
                        </button>

                        {/* Submit evidence */}
                        {!isApproved && (
                          <button
                            onClick={() => setEvidenceDoc(doc)}
                            className="roblox-btn roblox-btn-blue py-2 text-xs"
                          >
                            📎 {myRecord ? "Re-submit" : "Submit Evidence"}
                          </button>
                        )}

                        {/* Manager actions */}
                        {canManage && (
                          <>
                            <button
                              onClick={() => setCompletionsDoc(doc)}
                              className="roblox-btn roblox-btn-ghost p-2.5 text-xs"
                              title="View submissions"
                            >
                              👥
                            </button>
                            <button onClick={() => {
                              setEditDoc(doc);
                              setFormFileUrl(doc.fileUrl ?? null);
                              setFormFileName(doc.fileName ?? null);
                              reset({ title: doc.title, content: doc.content ?? "", type: doc.type as DocForm["type"], departmentId: doc.departmentId ?? 0 });
                            }} className="roblox-btn roblox-btn-ghost p-2.5 text-xs">✏️</button>
                            <button onClick={() => onDelete(doc.id)} className="roblox-btn roblox-btn-red p-2.5 text-xs">🗑️</button>
                          </>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Pending (managers/admins only) */}
          {canManage && pending.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-4">
                <h2 className="text-xl text-foreground">🔒 Pending Approval</h2>
                <span className="bg-amber-500/15 text-amber-400 text-xs font-black px-2 py-0.5 rounded-full border border-amber-500/25">{pending.length} waiting</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {pending.map(doc => {
                  const meta = TYPE_META[doc.type] ?? { emoji: "📄", label: doc.type, color: "text-primary" };
                  return (
                    <div key={doc.id} className="roblox-card p-4 opacity-80">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-xl">{meta.emoji}</span>
                        <div className="flex-1">
                          <div className={`text-[10px] font-black uppercase ${meta.color}`}>{meta.label}</div>
                          <h3 className="font-black text-foreground text-sm">{doc.title}</h3>
                        </div>
                        <span className="text-[10px] bg-amber-500/15 text-amber-400 px-2 py-0.5 rounded-full font-black border border-amber-500/25">⏳ PENDING</span>
                      </div>
                      <div className="flex gap-2 mt-3">
                        <button onClick={() => onApprove(doc.id)} className="roblox-btn roblox-btn-green flex-1 py-1.5 text-xs">✅ Approve</button>
                        <button onClick={() => {
                          setEditDoc(doc);
                          setFormFileUrl(doc.fileUrl ?? null);
                          setFormFileName(doc.fileName ?? null);
                          reset({ title: doc.title, content: doc.content ?? "", type: doc.type as DocForm["type"], departmentId: doc.departmentId ?? 0 });
                        }} className="roblox-btn roblox-btn-ghost py-1.5 text-xs">✏️</button>
                        <button onClick={() => onDelete(doc.id)} className="roblox-btn roblox-btn-red py-1.5 text-xs">🗑️</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <Modal isOpen={showCreate} onClose={() => { setShowCreate(false); setFormFileUrl(null); setFormFileName(null); }} title="📜 Create New Quest">
        <QuestForm onSubmit={onCreate} submitLabel="⚔️ Post Quest" />
      </Modal>
      <Modal isOpen={!!editDoc} onClose={() => { setEditDoc(null); setFormFileUrl(null); setFormFileName(null); }} title="✏️ Edit Quest">
        <QuestForm onSubmit={onEdit} submitLabel="💾 Save Changes" />
      </Modal>
      <Modal isOpen={!!evidenceDoc} onClose={() => setEvidenceDoc(null)} title="📎 Submit Evidence">
        {evidenceDoc && (
          <SubmitEvidenceModal
            doc={evidenceDoc}
            onClose={() => setEvidenceDoc(null)}
            onSuccess={() => {
              fetch(`${BASE}api/documents/my-completions`, { credentials: "include" })
                .then(r => r.ok ? r.json() : [])
                .then((data: { document_id: number; status: string }[]) => setMyCompletions(data))
                .catch(() => {});
            }}
          />
        )}
      </Modal>
      <Modal isOpen={!!completionsDoc} onClose={() => setCompletionsDoc(null)} title="👥 Employee Submissions">
        {completionsDoc && <ViewCompletionsModal doc={completionsDoc} onClose={() => setCompletionsDoc(null)} />}
      </Modal>

      {/* Trivia modal */}
      <AnimatePresence>
        {triviaDoc && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => setTriviaDoc(null)} />
            <motion.div className="relative w-full max-w-md bg-card border border-border rounded-3xl overflow-hidden shadow-2xl" initial={{ scale: 0.85, y: 30 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.85 }} transition={{ type: "spring", stiffness: 300, damping: 24 }}>
              <div className="px-5 py-4 border-b border-border flex items-center justify-between">
                <div>
                  <div className="text-xs font-black uppercase tracking-widest text-primary">Quest Challenge</div>
                  <h3 className="font-black text-foreground">{triviaDoc.title}</h3>
                </div>
                <div className="gold-badge">🪙 {(triviaDoc as unknown as { goldReward?: number }).goldReward ?? 50}</div>
              </div>
              <TriviaModal
                doc={triviaDoc as Document & { quizQuestions?: QuizQuestion[]; goldReward?: number }}
                onClose={() => setTriviaDoc(null)}
                onSuccess={(g) => { showGoldToast(g); setTriviaDoc(null); }}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Gold toast */}
      <AnimatePresence>
        {goldToast !== null && (
          <motion.div initial={{ opacity: 0, scale: 0.5, y: -20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.8 }} className="fixed top-6 left-1/2 -translate-x-1/2 z-50 gold-badge text-xl px-8 py-4 shadow-2xl">
            🪙 +{goldToast} Gold Earned!
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
