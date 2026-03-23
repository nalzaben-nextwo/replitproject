import React, { useState } from "react";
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
            await fetch(`${import.meta.env.BASE_URL}api/documents/${doc.id}/complete-quest`, {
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
          <h3 className="text-3xl text-foreground">Quest Complete!</h3>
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
  const [goldToast, setGoldToast] = useState<number | null>(null);
  const [localGold, setLocalGold] = useState(user?.goldBalance ?? 0);

  const { register, handleSubmit, reset, formState: { errors } } = useForm<DocForm>({
    resolver: zodResolver(docSchema),
    defaultValues: { type: DocumentType.POLICY },
  });

  function showGoldToast(gold: number) {
    setLocalGold(g => g + gold);
    setGoldToast(gold);
    setTimeout(() => setGoldToast(null), 3500);
  }

  async function onCreate(data: DocForm) {
    await createMutation.mutateAsync({ title: data.title, content: data.content ?? "", type: data.type, departmentId: data.departmentId, fileUrl: data.fileUrl ?? null, fileName: data.fileName ?? null });
    reset(); setShowCreate(false); refetch();
  }

  async function onEdit(data: DocForm) {
    if (!editDoc) return;
    await updateMutation.mutateAsync({ id: editDoc.id, body: { title: data.title, content: data.content ?? "", type: data.type, departmentId: data.departmentId, fileUrl: data.fileUrl ?? null, fileName: data.fileName ?? null } });
    setEditDoc(null); refetch();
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
      <div className="flex gap-3 pt-1">
        <button type="submit" disabled={createMutation.isPending || updateMutation.isPending} className="roblox-btn roblox-btn-blue flex-1 py-2.5">{submitLabel}</button>
        <button type="button" onClick={() => { setShowCreate(false); setEditDoc(null); reset(); }} className="roblox-btn roblox-btn-ghost py-2.5">Cancel</button>
      </div>
    </form>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-4xl text-foreground">📜 Quest Board</h1>
          <p className="text-muted-foreground text-sm mt-1">Answer trivia to complete quests and earn gold</p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="gold-badge">🪙 {localGold.toLocaleString()}</div>
          {canManage && (
            <button onClick={() => { reset(); setShowCreate(true); }} className="roblox-btn roblox-btn-blue">➕ New Quest</button>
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
                        <div className="gold-badge shrink-0 text-xs">🪙 {gold}</div>
                      </div>
                      {doc.content && <p className="text-xs text-muted-foreground mb-3 line-clamp-2">{doc.content}</p>}
                      <div className="flex items-center gap-2 mb-3">
                        <span className="text-xs text-muted-foreground">Difficulty:</span>
                        <div className="flex">{Array.from({ length: 5 }).map((_, j) => <span key={j} className={`text-sm ${j < stars ? "text-amber-400" : "text-muted-foreground/25"}`}>★</span>)}</div>
                        <span className="text-xs text-muted-foreground ml-auto">{questions.length} questions</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button onClick={() => setTriviaDoc(doc)} disabled={!hasTrivia} className={`roblox-btn flex-1 py-2 text-xs ${hasTrivia ? "roblox-btn-gold" : "roblox-btn-ghost opacity-50 cursor-not-allowed"}`}>
                          {hasTrivia ? "⚔️ Start Quest" : "🔒 No Quiz Yet"}
                        </button>
                        {canManage && (
                          <>
                            <button onClick={() => { setEditDoc(doc); reset({ title: doc.title, content: doc.content ?? "", type: doc.type as DocForm["type"], departmentId: doc.departmentId ?? 0 }); }} className="roblox-btn roblox-btn-ghost p-2.5 text-xs">✏️</button>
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
                        <button onClick={() => { setEditDoc(doc); reset({ title: doc.title, content: doc.content ?? "", type: doc.type as DocForm["type"], departmentId: doc.departmentId ?? 0 }); }} className="roblox-btn roblox-btn-ghost py-1.5 text-xs">✏️</button>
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

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="📜 Create New Quest">
        <QuestForm onSubmit={onCreate} submitLabel="⚔️ Post Quest" />
      </Modal>
      <Modal open={!!editDoc} onClose={() => setEditDoc(null)} title="✏️ Edit Quest">
        <QuestForm onSubmit={onEdit} submitLabel="💾 Save Changes" />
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
