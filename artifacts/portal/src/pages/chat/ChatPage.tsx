import React, { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  useListConversations, useCreateConversation, useDeleteConversation, useGetConversation
} from "@workspace/api-client-react";
import { useChatStream } from "@/hooks/use-chat-stream";
import { useAuth } from "@/hooks/use-auth-context";
import {
  Loader2, MessageSquarePlus, Trash2, Send, Bot, User as UserIcon,
  Building2, Copy, Check, ExternalLink, FileText, ChevronDown,
  ThumbsUp, ThumbsDown, AlertTriangle, ArrowUpRight, Mail,
  CheckSquare, Square, Lightbulb,
} from "lucide-react";
import { cn } from "@/lib/utils";

const API = import.meta.env.VITE_API_BASE_URL ?? "";
const ACTIVE_CONV_KEY = "chat_active_conversation_id";

type Department = { id: number; name: string };
type Citation   = { policyId: number; clauseNumber: string };

function parseCitations(text: string): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  const re = /Policy\s+(\d+)\s+§\s+([\d.]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const key = `${m[1]}-${m[2]}`;
    if (!seen.has(key)) { seen.add(key); out.push({ policyId: parseInt(m[1], 10), clauseNumber: m[2] }); }
  }
  return out;
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// ─── Main page ────────────────────────────────────────────────────────────────
export function ChatPage() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const isAdmin = user?.role === "SUPER_ADMIN";

  const { data: convos, refetch: refetchConvos } = useListConversations();
  const createMutation = useCreateConversation();
  const deleteMutation = useDeleteConversation();

  const [departments,    setDepartments]    = useState<Department[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [suggestedQs,    setSuggestedQs]    = useState<string[]>([]);

  // Default the department picker to the employee's own department.
  const deptInitRef = useRef(false);
  useEffect(() => {
    if (deptInitRef.current) return;
    if (user?.departmentId != null) {
      setSelectedDeptId(user.departmentId);
      deptInitRef.current = true;
    }
  }, [user?.departmentId]);

  useEffect(() => {
    // departments loaded for all employees (company-wide policy access)
    fetch(`${API}/api/departments`, { credentials: "include" })
      .then(r => r.json()).then((rows: Department[]) => setDepartments(rows)).catch(() => {});
  }, [isAdmin]);

  // Fetch suggested questions from the API, re-fetch when selected dept changes
  const fetchSuggested = useCallback((deptId: number | null) => {
    const qs = deptId != null ? `?deptId=${deptId}` : "";
    fetch(`${API}/api/openai/suggested-questions${qs}`, { credentials: "include" })
      .then(r => r.json()).then(setSuggestedQs).catch(() => setSuggestedQs([]));
  }, []);

  useEffect(() => {
    fetchSuggested(selectedDeptId);
  }, [isAdmin, selectedDeptId, fetchSuggested]);

  const [activeId, setActiveId] = useState<number | null>(() => {
    const s = localStorage.getItem(ACTIVE_CONV_KEY);
    return s ? Number(s) : null;
  });
  useEffect(() => {
    if (activeId !== null) localStorage.setItem(ACTIVE_CONV_KEY, String(activeId));
  }, [activeId]);
  useEffect(() => {
    if (!convos || convos.length === 0) return;
    const ids = convos.map(c => c.id);
    if (activeId !== null && ids.includes(activeId)) return;
    const s = localStorage.getItem(ACTIVE_CONV_KEY);
    const sid = s ? Number(s) : null;
    if (sid && ids.includes(sid)) setActiveId(sid);
    else setActiveId(convos[convos.length - 1].id);
  }, [convos]);

  const handleCreate = async (prefill?: string) => {
    const data: { title: string; departmentId?: number | null } = {
      title: prefill ? (prefill.slice(0, 40) + (prefill.length > 40 ? "…" : "")) : "New Chat",
    };
    data.departmentId = selectedDeptId ?? null;
    const res = await createMutation.mutateAsync({ data });
    await refetchConvos();
    setActiveId(res.id);
    return { id: res.id, prefill };
  };

  const handleDelete = async (id: number) => {
    await deleteMutation.mutateAsync({ id });
    const refreshed = await refetchConvos();
    if (activeId === id) {
      const remaining = refreshed.data ?? [];
      setActiveId(remaining.length > 0 ? remaining[remaining.length - 1].id : null);
      if (remaining.length === 0) localStorage.removeItem(ACTIVE_CONV_KEY);
    }
  };

  const handleTitleUpdate = useCallback(async (id: number, title: string) => {
    try {
      await fetch(`${API}/api/openai/conversations/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        credentials: "include", body: JSON.stringify({ title }),
      });
      refetchConvos();
    } catch {}
  }, [refetchConvos]);

  const deptName = (id: number | null) =>
    id === null ? "All departments" : (departments.find(d => d.id === id)?.name ?? null);

  const userDeptLabel = isAdmin ? null
    : departments.find(d => d.id === user?.departmentId)?.name
      ?? (user?.departmentId ? null : null);

  // Non-admin: fetch their own dept name
  useEffect(() => {
    return; // superseded: departments loaded for all users above
    fetch(`${API}/api/departments`, { credentials: "include" })
      .then(r => r.json()).then((rows: Department[]) => {
        setDepartments(rows);
        fetchSuggested(user?.departmentId ?? null);
      }).catch(() => {});
  }, [isAdmin, user?.departmentId]);

  const [pendingPrefill, setPendingPrefill] = useState<{ id: number; text: string } | null>(null);

  const handleSuggest = async (q: string) => {
    if (activeId) setPendingPrefill({ id: activeId, text: q });
    else { const r = await handleCreate(q); if (r) setPendingPrefill({ id: r.id, text: q }); }
  };

  const currentDeptLabel = isAdmin
    ? (selectedDeptId === null ? "All Departments" : (departments.find(d => d.id === selectedDeptId)?.name ?? "All Departments"))
    : (departments.find(d => d.id === user?.departmentId)?.name ?? null);

  return (
    <div className="h-[calc(100vh-6rem)] md:h-[calc(100vh-4rem)] flex gap-4 animate-in fade-in">

      {/* ── Sidebar ─────────────────────────────────────────────────── */}
      <div className="w-64 rpg-panel hidden md:flex flex-col">

        {/* New chat button */}
        <div className="p-3 border-b border-white/[0.04]">
          <button onClick={() => handleCreate()} disabled={createMutation.isPending}
            className="w-full rpg-button rpg-button-primary flex items-center justify-center gap-2 text-sm">
            <MessageSquarePlus size={15} /> New Chat
          </button>
        </div>

        {/* Conversation list */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {convos?.length === 0 && (
            <p className="text-xs text-muted-foreground text-center p-4">No conversations yet.</p>
          )}
          {convos?.map(c => {
            const scopeName = deptName((c as { departmentId?: number | null }).departmentId ?? null);
            return (
              <div key={c.id}
                className={cn(
                  "group flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-colors border",
                  activeId === c.id
                    ? "bg-primary/10 border-primary/15 text-white"
                    : "bg-transparent border-transparent hover:bg-white/[0.04] text-muted-foreground"
                )}
                onClick={() => setActiveId(c.id)}>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{c.title}</p>
                  {scopeName && (
                    <p className="text-[9px] mt-0.5 text-muted-foreground/60 truncate">{scopeName}</p>
                  )}
                </div>
                <button onClick={e => { e.stopPropagation(); handleDelete(c.id); }}
                  className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive p-1 shrink-0 ml-1">
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Main chat area ──────────────────────────────────────────── */}
      <div className="flex-1 rpg-panel flex flex-col relative overflow-hidden bg-gradient-to-b from-card to-background">

        {/* ── Chat header ─────────────────────────────────────────────── */}
        <div className="relative z-10 flex items-center justify-between px-4 py-3 border-b border-white/[0.04] bg-black/[0.10] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
              <Bot size={16} className="text-primary/60" />
            </div>
            <div>
              <p className="text-sm font-black text-foreground leading-none">Ask Me</p>
              <p className="text-[10px] text-muted-foreground leading-none mt-0.5">Policy & procedure assistant</p>
            </div>
          </div>

          {true ? (
            <div className="relative flex items-center">
              <Building2 size={11} className="absolute left-3 text-primary/50 pointer-events-none" />
              <select
                value={selectedDeptId ?? ""}
              style={{ colorScheme: "dark" }}
                onChange={e => {
                  const v = e.target.value === "" ? null : Number(e.target.value);
                  setSelectedDeptId(v);
                  fetchSuggested(v);
                }}
                className="text-[11px] font-black pl-8 pr-7 py-1.5 rounded-full border bg-white/[0.05] border-white/[0.12] text-foreground appearance-none cursor-pointer hover:bg-white/[0.10] transition-colors focus:outline-none focus:border-primary/40">
                <option value="" style={{ backgroundColor: "#111827", color: "#f9fafb" }}>All Departments</option>
                {departments.filter(d => ["HR", "HRBP", "Account Management", "Sales"].includes(d.name)).map(d => <option key={d.id} value={d.id} style={{ backgroundColor: "#111827", color: "#f9fafb" }}>{d.name}</option>)}
              </select>
              <ChevronDown size={10} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            </div>
          ) : currentDeptLabel ? (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border bg-white/[0.04] border-white/[0.08]">
              <Building2 size={11} className="text-primary/60 shrink-0" />
              <span className="text-[11px] font-black text-foreground">{currentDeptLabel}</span>
            </div>
          ) : null}
        </div>

        {/* Watermark */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-[0.03] pointer-events-none">
          <Bot size={300} />
        </div>

        {activeId ? (
          <ChatActiveArea
            key={activeId}
            conversationId={activeId}
            departments={departments}
            isAdmin={isAdmin}
            userDeptLabel={userDeptLabel}
            suggestedQs={suggestedQs}
            pendingPrefill={pendingPrefill?.id === activeId ? pendingPrefill.text : null}
            onPrefillConsumed={() => setPendingPrefill(null)}
            onFirstMessage={handleTitleUpdate}
            onCitationClick={(policyId, clauseNumber) =>
              setLocation(`/policies?policyId=${policyId}&clause=${clauseNumber}`)
            }
          />
        ) : (
          <EmptyState
            isAdmin={isAdmin}
            selectedDeptId={selectedDeptId}
            deptName={deptName}
            userDeptLabel={userDeptLabel}
            suggestedQs={suggestedQs}
            onCreate={() => handleCreate()}
            onSuggest={handleSuggest}
          />
        )}
      </div>
    </div>
  );
}

// ─── Empty state ──────────────────────────────────────────────────────────────
function EmptyState({ isAdmin, selectedDeptId, deptName, userDeptLabel, suggestedQs, onCreate, onSuggest }: {
  isAdmin: boolean; selectedDeptId: number | null;
  deptName: (id: number | null) => string | null;
  userDeptLabel: string | null; suggestedQs: string[];
  onCreate: () => void; onSuggest: (q: string) => void;
}) {
  const scopeLabel = selectedDeptId === null ? "all departments" : `${deptName(selectedDeptId)} dept`;

  return (
    <div className="flex-1 flex flex-col items-center justify-center relative z-10 px-4 py-10">
      <div className="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mb-5">
        <Bot className="w-8 h-8 text-primary/60" />
      </div>
      <h2 className="font-display text-2xl font-black text-foreground">Ask Me</h2>
      <p className="text-sm text-muted-foreground mt-1.5 text-center max-w-xs">
        Your policy and procedure assistant — answers sourced directly from official documents.
      </p>
      {scopeLabel && (
        <div className="flex items-center gap-1.5 mt-3 px-3 py-1.5 rounded-full bg-white/[0.04] border border-white/[0.08]">
          <Building2 size={11} className="text-primary/60" />
          <span className="text-[11px] text-muted-foreground">Scoped to <span className="font-black text-foreground">{scopeLabel}</span></span>
        </div>
      )}
      <button onClick={onCreate} className="mt-6 rpg-button rpg-button-primary flex items-center gap-2 px-5">
        <MessageSquarePlus size={16} /> Start a Chat
      </button>
      <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mt-8 mb-3">Suggested questions</p>
      <div className="flex flex-wrap justify-center gap-2 max-w-lg">
        {(suggestedQs.length > 0 ? suggestedQs : [
          "What is the leave policy?", "How do I apply for training?",
          "What are the attendance rules?", "How do I report a grievance?",
        ]).map(q => (
          <button key={q} onClick={() => onSuggest(q)}
            className="text-xs px-3.5 py-2 rounded-full border border-border bg-white/[0.03] hover:bg-white/[0.07] text-muted-foreground hover:text-foreground transition-colors">
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── Active conversation area ─────────────────────────────────────────────────
function ChatActiveArea({
  conversationId, departments, isAdmin, userDeptLabel, suggestedQs,
  pendingPrefill, onPrefillConsumed, onFirstMessage, onCitationClick,
}: {
  conversationId: number; departments: Department[]; isAdmin: boolean;
  userDeptLabel: string | null; suggestedQs: string[];
  pendingPrefill: string | null; onPrefillConsumed: () => void;
  onFirstMessage: (id: number, title: string) => void;
  onCitationClick: (policyId: number, clauseNumber: string) => void;
}) {
  const { data: initialData, isLoading } = useGetConversation(conversationId);
  const { messages, isStreaming, error, sendMessage, initMessages, lastLogId } = useChatStream(conversationId);
  const [input, setInput]   = useState("");
  const endRef  = useRef<HTMLDivElement>(null);
  const firstMessageSent = useRef(false);

  // feedback: keyed by message index → 1 | -1 | null
  const [feedback, setFeedback] = useState<Record<number, 1 | -1>>({});
  // logIds: keyed by message index (assistant message position)
  const [logIds, setLogIds] = useState<Record<number, number>>({});

  useEffect(() => {
    if (initialData?.messages) {
      initMessages(initialData.messages);
      if (initialData.messages.length > 0) firstMessageSent.current = true;
    }
  }, [initialData, initMessages]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  // When stream completes and we get a logId, attach it to the last assistant message
  useEffect(() => {
    if (!lastLogId || isStreaming) return;
    const lastAssistantIdx = messages.reduceRight((acc, m, i) =>
      acc === -1 && m.role === "assistant" ? i : acc, -1);
    if (lastAssistantIdx !== -1) {
      setLogIds(prev => ({ ...prev, [lastAssistantIdx]: lastLogId }));
    }
  }, [lastLogId, isStreaming]);

  useEffect(() => {
    if (!pendingPrefill) return;
    onPrefillConsumed();
    setInput(pendingPrefill);
  }, [pendingPrefill]);

  const doSend = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;
    if (!firstMessageSent.current) {
      firstMessageSent.current = true;
      const words = trimmed.split(/\s+/);
      onFirstMessage(conversationId, words.length > 4 ? words.slice(0, 4).join(" ") + "…" : trimmed);
    }
    sendMessage(trimmed);
    setInput("");
  };

  const handleFeedback = async (msgIdx: number, val: 1 | -1) => {
    const logId = logIds[msgIdx];
    if (!logId) return;
    setFeedback(prev => ({ ...prev, [msgIdx]: val }));
    try {
      await fetch(`${API}/api/openai/logs/${logId}/feedback`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "include", body: JSON.stringify({ feedback: val }),
      });
    } catch {}
  };

  if (isLoading) return (
    <div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin text-primary" /></div>
  );

  return (
    <>
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-6 space-y-5 relative z-10 scroll-smooth">
        {messages.length === 0 && <EmptyConversationHint suggestedQs={suggestedQs} onSuggest={q => doSend(q)} />}

        {messages.map((m, i) => {
          const isUser = m.role === "user";
          const isLastStreaming = isStreaming && i === messages.length - 1 && !isUser;
          // Prefer server-extracted citations (more reliable) and fall back to client-side parse.
          const serverCitations = !isUser ? m.meta?.citations : undefined;
          const citations = !isUser
            ? (serverCitations && serverCitations.length > 0 ? serverCitations : parseCitations(m.content))
            : [];
          const actionItems = !isUser ? m.meta?.actions ?? [] : [];
          const suggestionItems = !isUser ? m.meta?.suggestions ?? [] : [];
          const msgFeedback = feedback[i] ?? null;
          const hasLogId = logIds[i] != null;

          return (
            <div key={i} className={cn("flex gap-3", isUser ? "flex-row-reverse ml-auto max-w-[85%]" : "mr-auto max-w-[92%] flex-col")}>
              <div className={cn("flex gap-3", isUser ? "flex-row-reverse" : "")}>
                {/* Avatar */}
                <div className={cn(
                  "shrink-0 w-9 h-9 rounded-full flex items-center justify-center border mt-0.5",
                  isUser
                    ? "bg-primary/10 border-primary/20 text-primary"
                    : "bg-white/[0.05] border-white/10 text-muted-foreground"
                )}>
                  {isUser ? <UserIcon size={17} /> : <Bot size={17} />}
                </div>

                {/* Bubble + timestamp */}
                <div className="flex flex-col gap-1">
                  <div className={cn(
                    "px-4 py-3 rounded-2xl border text-sm leading-relaxed",
                    isUser
                      ? "bg-primary/8 border-primary/15 rounded-tr-sm text-foreground"
                      : "bg-black/20 border-white/[0.06] rounded-tl-sm text-foreground/90"
                  )}>
                    {isLastStreaming && !m.content
                      ? <span className="inline-flex gap-2 items-center text-muted-foreground/70">
                          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce [animation-delay:0ms]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce [animation-delay:150ms]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce [animation-delay:300ms]" />
                          <span className="text-[11px] ml-1">Thinking…</span>
                        </span>
                      : isUser
                        ? m.content
                        : <div className="prose prose-sm prose-invert max-w-none prose-p:my-1 prose-p:leading-relaxed prose-headings:font-bold prose-headings:text-foreground prose-h2:text-sm prose-h3:text-xs prose-ul:my-1 prose-ol:my-1 prose-li:my-0.5 prose-strong:text-foreground prose-a:text-primary prose-a:no-underline hover:prose-a:underline prose-code:bg-white/[0.08] prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-code:text-xs prose-pre:bg-white/[0.05] prose-pre:border prose-pre:border-white/[0.08] prose-blockquote:border-primary/40 prose-blockquote:text-muted-foreground prose-hr:border-white/[0.08]">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                              {m.content}
                            </ReactMarkdown>
                          </div>
                    }
                  </div>
                  {/* Timestamp on hover */}
                  {m.createdAt && (
                    <span className={cn(
                      "text-[9px] text-muted-foreground/40 opacity-0 group-hover:opacity-100 transition-opacity px-1",
                      isUser ? "text-right" : "text-left"
                    )}>
                      {formatTime(m.createdAt)}
                    </span>
                  )}
                </div>
              </div>

              {/* Under assistant messages: citations + action buttons + feedback */}
              {!isUser && m.content && !isLastStreaming && (
                <div className="pl-12 flex flex-col gap-2">
                  {/* Citation cards */}
                  {citations.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {citations.map((c, ci) => (
                        <CitationCard key={ci} citation={c} onClick={() => onCitationClick(c.policyId, c.clauseNumber)} />
                      ))}
                    </div>
                  )}

                  {/* Recommended action items (checklist) */}
              {actionItems.length > 0 && (
                <div className="flex flex-col gap-1.5 rounded-lg border border-border/40 bg-muted-foreground/[0.03] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    <CheckSquare size={12} />
                    <span>Recommended actions</span>
                  </div>
                  <ul className="flex flex-col gap-1">
                    {actionItems.map((a, i) => (
                      <li key={i} className="flex items-start gap-2 text-[13px] leading-relaxed">
                        <Square size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
                        <span>{a}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Suggested follow-up questions */}
              {suggestionItems.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    <Lightbulb size={12} />
                    <span>You might also ask</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {suggestionItems.map((q, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => sendMessage(q)}
                        disabled={isStreaming}
                        className="text-left text-[12px] px-2.5 py-1.5 rounded-full border border-border/60 bg-background hover:bg-muted-foreground/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Action buttons */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <CopyButton text={m.content} />
                    {citations.length > 0 && (
                      <ActionButton icon={<FileText size={11} />} label="Open Policy"
                        onClick={() => onCitationClick(citations[0].policyId, citations[0].clauseNumber)} />
                    )}
                    <ActionButton icon={<Mail size={11} />} label="Contact HR"
                      onClick={() => window.open("mailto:l.hdeib@nextwo.com?subject=Policy%20Question", "_blank")} />
                    <ActionButton icon={<ArrowUpRight size={11} />} label="Escalate"
                      onClick={() => window.open("mailto:l.hdeib@nextwo.com?subject=Policy%20Escalation", "_blank")} />
                  </div>

                  {/* Thumbs feedback */}
                  {hasLogId && (
                    <div className="flex items-center gap-1">
                      <span className="text-[9px] text-muted-foreground/50 mr-1">Helpful?</span>
                      <button
                        onClick={() => handleFeedback(i, 1)}
                        className={cn("p-1 rounded transition-colors", msgFeedback === 1 ? "text-emerald-400" : "text-muted-foreground/40 hover:text-emerald-400")}>
                        <ThumbsUp size={12} />
                      </button>
                      <button
                        onClick={() => handleFeedback(i, -1)}
                        className={cn("p-1 rounded transition-colors", msgFeedback === -1 ? "text-red-400" : "text-muted-foreground/40 hover:text-red-400")}>
                        <ThumbsDown size={12} />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {error && (
          <div className="flex items-start gap-2 text-destructive text-sm p-3 bg-destructive/10 rounded-xl border border-destructive/20">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input */}
      <div className="px-4 pb-4 pt-2 border-t border-white/[0.04] bg-black/20 relative z-10 shrink-0">
        <form onSubmit={e => { e.preventDefault(); doSend(input); }} className="flex gap-2 max-w-4xl mx-auto">
          <input
            type="text" value={input} onChange={e => setInput(e.target.value)}
            disabled={isStreaming}
            placeholder="Ask about a policy or procedure…"
            className="rpg-input rounded-full px-5 flex-1 bg-background/50 backdrop-blur-md text-sm"
          />
          <button type="submit" disabled={isStreaming || !input.trim()}
            className="w-11 h-11 rounded-full bg-primary flex items-center justify-center text-white disabled:opacity-40 hover:bg-primary/80 transition-colors shrink-0">
            <Send size={18} className={cn(isStreaming && "animate-pulse")} />
          </button>
        </form>
      </div>
    </>
  );
}

// ─── Empty conversation hint ───────────────────────────────────────────────────
function EmptyConversationHint({ suggestedQs, onSuggest }: { suggestedQs: string[]; onSuggest: (q: string) => void }) {
  const questions = suggestedQs.length > 0 ? suggestedQs : [
    "What is the leave policy?", "How do I apply for training?",
    "What are the attendance rules?", "How do I report a grievance?",
  ];
  return (
    <div className="text-center text-muted-foreground mt-8 space-y-3">
      <p className="font-semibold text-foreground/80 text-sm">💬 What would you like to know?</p>
      <p className="text-xs text-muted-foreground/70">Answers are sourced exclusively from official policy documents.</p>
      <div className="flex flex-wrap justify-center gap-2 mt-4">
        {questions.map(q => (
          <button key={q} onClick={() => onSuggest(q)}
            className="text-xs px-3.5 py-2 rounded-full border border-border bg-white/[0.03] hover:bg-white/[0.07] text-muted-foreground hover:text-foreground transition-colors">
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── Citation card ────────────────────────────────────────────────────────────
function CitationCard({ citation, onClick }: { citation: Citation; onClick: () => void }) {
  return (
    <button onClick={onClick}
      className="group flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-primary/20 bg-primary/[0.06] hover:bg-primary/[0.12] hover:border-primary/40 transition-colors text-left"
      title={`Open Policy ${citation.policyId} § ${citation.clauseNumber}`}>
      <FileText size={11} className="text-primary/60 shrink-0" />
      <span className="text-[11px] font-black text-primary/80 group-hover:text-primary">
        Policy {citation.policyId} § {citation.clauseNumber}
      </span>
      <ExternalLink size={10} className="text-primary/40 group-hover:text-primary/70 shrink-0" />
    </button>
  );
}

// ─── Action button ────────────────────────────────────────────────────────────
function ActionButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick}
      className="flex items-center gap-1.5 text-[10px] text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded-md hover:bg-white/[0.06] border border-transparent hover:border-white/[0.08]">
      {icon} {label}
    </button>
  );
}

// ─── Copy button ──────────────────────────────────────────────────────────────
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {}
  };
  return (
    <button onClick={copy}
      className="flex items-center gap-1.5 text-[10px] text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded-md hover:bg-white/[0.05]">
      {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
