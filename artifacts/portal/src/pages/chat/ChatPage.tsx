import React, { useState, useEffect, useRef } from "react";
import { 
  useListConversations, useCreateConversation, useDeleteConversation, useGetConversation 
} from "@workspace/api-client-react";
import { useChatStream } from "@/hooks/use-chat-stream";
import { Loader2, MessageSquarePlus, Trash2, Send, Sparkles, User as UserIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function ChatPage() {
  const { data: convos, refetch: refetchConvos } = useListConversations();
  const createMutation = useCreateConversation();
  const deleteMutation = useDeleteConversation();

  const [activeId, setActiveId] = useState<number | null>(null);
  
  const handleCreate = async () => {
    const res = await createMutation.mutateAsync({ data: { title: "New Quest" } });
    refetchConvos();
    setActiveId(res.id);
  };

  const handleDelete = async (id: number) => {
    await deleteMutation.mutateAsync({ id });
    refetchConvos();
    if (activeId === id) setActiveId(null);
  };

  return (
    <div className="h-[calc(100vh-6rem)] md:h-[calc(100vh-4rem)] flex gap-4 animate-in fade-in">
      
      {/* Convo List */}
      <div className="w-64 rpg-panel hidden md:flex flex-col">
        <div className="p-4 border-b border-white/5">
          <button 
            onClick={handleCreate}
            disabled={createMutation.isPending}
            className="w-full rpg-button flex items-center justify-center gap-2 text-primary hover:bg-primary/10"
          >
            <MessageSquarePlus size={16} /> Consult Oracle
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {convos?.map(c => (
            <div 
              key={c.id} 
              className={cn(
                "group flex items-center justify-between p-3 rounded-lg cursor-pointer transition-colors border",
                activeId === c.id 
                  ? "bg-primary/10 border-primary/30 shadow-[inset_0_0_10px_rgba(0,255,255,0.1)] text-white" 
                  : "bg-transparent border-transparent hover:bg-white/5 text-muted-foreground"
              )}
              onClick={() => setActiveId(c.id)}
            >
              <span className="truncate text-sm font-bold tracking-wide">{c.title}</span>
              <button 
                onClick={(e) => { e.stopPropagation(); handleDelete(c.id); }}
                className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive p-1"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Chat Area */}
      <div className="flex-1 rpg-panel flex flex-col relative overflow-hidden bg-gradient-to-b from-card to-background">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-5 pointer-events-none">
          <Sparkles size={300} />
        </div>

        {activeId ? (
          <ChatActiveArea conversationId={activeId} />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground relative z-10">
            <Sparkles className="w-16 h-16 mb-4 text-primary/30" />
            <p className="font-display text-xl uppercase tracking-widest">The Oracle Awaits</p>
            <p className="text-sm mt-2">Select or create a conversation to begin.</p>
            
            {/* Mobile create button */}
            <button 
              onClick={handleCreate}
              className="mt-6 md:hidden rpg-button rpg-button-primary flex items-center gap-2"
            >
              <MessageSquarePlus size={16} /> Consult Oracle
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ChatActiveArea({ conversationId }: { conversationId: number }) {
  const { data: initialData, isLoading } = useGetConversation(conversationId);
  const { messages, isStreaming, error, sendMessage, initMessages } = useChatStream(conversationId);
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialData?.messages) {
      initMessages(initialData.messages);
    }
  }, [initialData, initMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isStreaming) return;
    sendMessage(input);
    setInput("");
  };

  if (isLoading) return <div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin text-primary" /></div>;

  return (
    <>
      <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6 relative z-10 scroll-smooth">
        {messages.length === 0 && (
          <div className="text-center text-muted-foreground mt-10 italic">
            "Ask your questions of the guild's ancient wisdom..."
          </div>
        )}
        
        {messages.map((m, i) => (
          <div key={i} className={cn("flex gap-4 max-w-3xl", m.role === "user" ? "ml-auto flex-row-reverse" : "mr-auto")}>
            <div className={cn(
              "shrink-0 w-10 h-10 rounded-full flex items-center justify-center border shadow-lg",
              m.role === "user" 
                ? "bg-secondary/20 border-secondary/50 text-secondary" 
                : "bg-primary/20 border-primary/50 text-primary"
            )}>
              {m.role === "user" ? <UserIcon size={20} /> : <Sparkles size={20} />}
            </div>
            
            <div className={cn(
              "px-5 py-3 rounded-2xl border",
              m.role === "user"
                ? "bg-secondary/5 border-secondary/20 rounded-tr-sm text-foreground"
                : "bg-black/40 border-primary/20 rounded-tl-sm text-foreground/90 leading-relaxed shadow-[inset_0_0_15px_rgba(0,255,255,0.02)]"
            )}>
              {m.content || (isStreaming && i === messages.length - 1 ? <span className="animate-pulse">...</span> : "")}
            </div>
          </div>
        ))}
        {error && <div className="text-destructive text-center text-sm p-2 bg-destructive/10 rounded">{error}</div>}
        <div ref={endRef} />
      </div>

      <div className="p-4 border-t border-white/5 bg-black/40 relative z-10">
        <form onSubmit={handleSubmit} className="flex gap-2 max-w-4xl mx-auto">
          <input 
            type="text" 
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={isStreaming}
            placeholder="Type your incantation..."
            className="rpg-input rounded-full px-6 flex-1 bg-background/50 backdrop-blur-md"
          />
          <button 
            type="submit" 
            disabled={isStreaming || !input.trim()}
            className="w-12 h-12 rounded-full bg-primary flex items-center justify-center text-black disabled:opacity-50 disabled:cursor-not-allowed hover:bg-primary/80 transition-colors shadow-[0_0_15px_rgba(0,255,255,0.3)]"
          >
            <Send size={20} className={cn(isStreaming && "animate-pulse")} />
          </button>
        </form>
      </div>
    </>
  );
}
