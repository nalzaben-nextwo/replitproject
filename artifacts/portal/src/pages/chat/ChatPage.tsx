import React, { useState, useEffect, useRef, useCallback } from "react";
import { 
  useListConversations, useCreateConversation, useDeleteConversation, useGetConversation 
} from "@workspace/api-client-react";
import { useChatStream } from "@/hooks/use-chat-stream";
import { useAuth } from "@/hooks/use-auth-context";
import { Loader2, MessageSquarePlus, Trash2, Send, Bot, User as UserIcon, Building2 } from "lucide-react";
import { cn } from "@/lib/utils";

const API = import.meta.env.VITE_API_BASE_URL ?? "";
const ACTIVE_CONV_KEY = "chat_active_conversation_id";

type Department = { id: number; name: string };

export function ChatPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";

  const { data: convos, refetch: refetchConvos } = useListConversations();
  const createMutation = useCreateConversation();
  const deleteMutation = useDeleteConversation();

  // Department list (only needed for admins)
  const [departments, setDepartments] = useState<Department[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null); // null = All

  useEffect(() => {
    if (!isAdmin) return;
    fetch(`${API}/api/departments`, { credentials: "include" })
      .then(r => r.json())
      .then((rows: Department[]) => setDepartments(rows))
      .catch(() => {});
  }, [isAdmin]);

  const [activeId, setActiveId] = useState<number | null>(() => {
    const stored = localStorage.getItem(ACTIVE_CONV_KEY);
    return stored ? Number(stored) : null;
  });

  useEffect(() => {
    if (activeId !== null) {
      localStorage.setItem(ACTIVE_CONV_KEY, String(activeId));
    }
  }, [activeId]);

  useEffect(() => {
    if (!convos || convos.length === 0) return;
    const ids = convos.map(c => c.id);
    if (activeId !== null && ids.includes(activeId)) return;
    const stored = localStorage.getItem(ACTIVE_CONV_KEY);
    const storedId = stored ? Number(stored) : null;
    if (storedId && ids.includes(storedId)) {
      setActiveId(storedId);
    } else {
      setActiveId(convos[convos.length - 1].id);
    }
  }, [convos]);

  const handleCreate = async () => {
    const data: { title: string; departmentId?: number | null } = { title: "New Chat" };
    if (isAdmin) data.departmentId = selectedDeptId ?? null;
    const res = await createMutation.mutateAsync({ data });
    await refetchConvos();
    setActiveId(res.id);
  };

  const handleDelete = async (id: number) => {
    await deleteMutation.mutateAsync({ id });
    const refreshed = await refetchConvos();
    if (activeId === id) {
      const remaining = refreshed.data ?? [];
      if (remaining.length > 0) {
        setActiveId(remaining[remaining.length - 1].id);
      } else {
        setActiveId(null);
        localStorage.removeItem(ACTIVE_CONV_KEY);
      }
    }
  };

  const handleTitleUpdate = useCallback(async (id: number, title: string) => {
    try {
      await fetch(`${API}/api/openai/conversations/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ title }),
      });
      refetchConvos();
    } catch (_) {}
  }, [refetchConvos]);

  // Lookup helper: dept name from id
  const deptName = (id: number | null) =>
    id === null ? null : (departments.find(d => d.id === id)?.name ?? null);

  return (
    <div className="h-[calc(100vh-6rem)] md:h-[calc(100vh-4rem)] flex gap-4 animate-in fade-in">
      
      {/* ── Sidebar ─────────────────────────────────────────────────── */}
      <div className="w-64 rpg-panel hidden md:flex flex-col">

        {/* Admin dept selector */}
        {isAdmin && (
          <div className="px-3 pt-3 pb-2 border-b border-white/[0.04]">
            <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
              <Building2 size={10} /> Scope new chats to
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setSelectedDeptId(null)}
                className={cn(
                  "px-2.5 py-1 rounded-full text-[10px] font-black border transition-colors",
                  selectedDeptId === null
                    ? "bg-primary/20 border-primary/40 text-primary"
                    : "bg-white/[0.03] border-white/10 text-muted-foreground hover:border-white/20"
                )}
              >
                All Depts
              </button>
              {departments.map(d => (
                <button
                  key={d.id}
                  onClick={() => setSelectedDeptId(d.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-[10px] font-black border transition-colors",
                    selectedDeptId === d.id
                      ? "bg-primary/20 border-primary/40 text-primary"
                      : "bg-white/[0.03] border-white/10 text-muted-foreground hover:border-white/20"
                  )}
                >
                  {d.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="p-3 border-b border-white/[0.04]">
          <button 
            onClick={handleCreate}
            disabled={createMutation.isPending}
            className="w-full rpg-button rpg-button-primary flex items-center justify-center gap-2 text-sm"
          >
            <MessageSquarePlus size={15} /> New Chat
            {isAdmin && selectedDeptId !== null && (
              <span className="text-[9px] opacity-70 font-normal truncate max-w-[60px]">
                · {deptName(selectedDeptId)}
              </span>
            )}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {convos?.length === 0 && (
            <p className="text-xs text-muted-foreground text-center p-4">No conversations yet.</p>
          )}
          {convos?.map(c => {
            const scopeName = isAdmin ? deptName(c.departmentId ?? null) : null;
            return (
              <div 
                key={c.id} 
                className={cn(
                  "group flex items-center justify-between p-3 rounded-xl cursor-pointer transition-colors border",
                  activeId === c.id 
                    ? "bg-primary/10 border-primary/15 text-white" 
                    : "bg-transparent border-transparent hover:bg-white/[0.04] text-muted-foreground"
                )}
                onClick={() => setActiveId(c.id)}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{c.title}</p>
                  {isAdmin && (
                    <p className="text-[9px] mt-0.5 text-muted-foreground/60 truncate">
                      {scopeName ?? "All departments"}
                    </p>
                  )}
                </div>
                <button 
                  onClick={(e) => { e.stopPropagation(); handleDelete(c.id); }}
                  className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive p-1 shrink-0 ml-1"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Main chat area ──────────────────────────────────────────── */}
      <div className="flex-1 rpg-panel flex flex-col relative overflow-hidden bg-gradient-to-b from-card to-background">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-[0.03] pointer-events-none">
          <Bot size={300} />
        </div>

        {activeId ? (
          <ChatActiveArea 
            key={activeId}
            conversationId={activeId}
            departments={departments}
            isAdmin={isAdmin}
            onFirstMessage={handleTitleUpdate}
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground relative z-10">
            <Bot className="w-16 h-16 mb-4 text-primary/30" />
            <p className="font-display text-xl">Ask Me</p>
            <p className="text-sm mt-2">Ask anything about company policies and procedures.</p>
            {isAdmin && (
              <p className="text-xs mt-1 text-muted-foreground/60">
                {selectedDeptId === null
                  ? "Searches across all departments"
                  : `Scoped to ${deptName(selectedDeptId)} department`}
              </p>
            )}
            <button 
              onClick={handleCreate}
              className="mt-6 rpg-button rpg-button-primary flex items-center gap-2"
            >
              <MessageSquarePlus size={16} /> New Chat
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ChatActiveArea({ 
  conversationId,
  departments,
  isAdmin,
  onFirstMessage,
}: { 
  conversationId: number;
  departments: Department[];
  isAdmin: boolean;
  onFirstMessage: (id: number, title: string) => void;
}) {
  const { data: initialData, isLoading } = useGetConversation(conversationId);
  const { messages, isStreaming, error, sendMessage, initMessages } = useChatStream(conversationId);
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const firstMessageSent = useRef(false);

  useEffect(() => {
    if (initialData?.messages) {
      initMessages(initialData.messages);
      if (initialData.messages.length > 0) {
        firstMessageSent.current = true;
      }
    }
  }, [initialData, initMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;

    if (!firstMessageSent.current) {
      firstMessageSent.current = true;
      const words = trimmed.split(/\s+/);
      const title = words.length > 4 ? words.slice(0, 4).join(" ") + "…" : trimmed;
      onFirstMessage(conversationId, title);
    }

    sendMessage(trimmed);
    setInput("");
  };

  if (isLoading) return <div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin text-primary" /></div>;

  // Department scope badge for this conversation
  const convoDeptId = (initialData as { departmentId?: number | null })?.departmentId ?? null;
  const scopeLabel = isAdmin
    ? (convoDeptId !== null
        ? (departments.find(d => d.id === convoDeptId)?.name ?? "Unknown") + " dept"
        : "All departments")
    : null;

  return (
    <>
      {/* Dept scope banner for admins */}
      {isAdmin && scopeLabel && (
        <div className="flex items-center gap-2 px-4 py-2 border-b border-white/[0.04] bg-black/10 relative z-10">
          <Building2 size={12} className="text-muted-foreground shrink-0" />
          <p className="text-[10px] text-muted-foreground">
            Scoped to: <span className="font-black text-foreground">{scopeLabel}</span>
          </p>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6 relative z-10 scroll-smooth">
        {messages.length === 0 && (
          <div className="text-center text-muted-foreground mt-10 space-y-2">
            <p className="font-semibold text-foreground/80">💬 Ask Me — Policy & Procedure Assistant</p>
            <p className="text-sm">Ask about leave policies, HR procedures, compliance rules, or any company guidelines.</p>
            <div className="flex flex-wrap justify-center gap-2 mt-4">
              {["What is the leave policy?","How do I apply for training?","What are the attendance rules?","Who is responsible for compliance?"].map(hint => (
                <button key={hint} onClick={() => setInput(hint)}
                  className="text-xs px-3 py-1.5 rounded-full border border-border bg-white/5 hover:bg-white/10 text-muted-foreground hover:text-foreground transition-colors">
                  {hint}
                </button>
              ))}
            </div>
          </div>
        )}
        
        {messages.map((m, i) => (
          <div key={i} className={cn("flex gap-4 max-w-3xl", m.role === "user" ? "ml-auto flex-row-reverse" : "mr-auto")}>
            <div className={cn(
              "shrink-0 w-10 h-10 rounded-full flex items-center justify-center border",
              m.role === "user" 
                ? "bg-primary/10 border-primary/20 text-primary" 
                : "bg-accent/10 border-accent/20 text-accent"
            )}>
              {m.role === "user" ? <UserIcon size={20} /> : <Bot size={20} />}
            </div>
            
            <div className={cn(
              "px-5 py-3 rounded-2xl border max-w-[75%]",
              m.role === "user"
                ? "bg-primary/5 border-primary/15 rounded-tr-sm text-foreground"
                : "bg-black/20 border-white/[0.06] rounded-tl-sm text-foreground/90 leading-relaxed whitespace-pre-wrap"
            )}>
              {m.content || (isStreaming && i === messages.length - 1 ? <span className="animate-pulse">...</span> : "")}
            </div>
          </div>
        ))}
        {error && <div className="text-destructive text-center text-sm p-2 bg-destructive/10 rounded-lg">{error}</div>}
        <div ref={endRef} />
      </div>

      <div className="p-4 border-t border-white/[0.04] bg-black/20 relative z-10">
        <form onSubmit={handleSubmit} className="flex gap-2 max-w-4xl mx-auto">
          <input 
            type="text" 
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={isStreaming}
            placeholder="Type your message..."
            className="rpg-input rounded-full px-6 flex-1 bg-background/50 backdrop-blur-md"
          />
          <button 
            type="submit" 
            disabled={isStreaming || !input.trim()}
            className="w-12 h-12 rounded-full bg-primary flex items-center justify-center text-white disabled:opacity-50 disabled:cursor-not-allowed hover:bg-primary/80 transition-colors"
          >
            <Send size={20} className={cn(isStreaming && "animate-pulse")} />
          </button>
        </form>
      </div>
    </>
  );
}
