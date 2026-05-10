import { useState, useRef, useCallback } from "react";
import { type Message } from "@workspace/api-client-react";

/** Per-message structured meta returned by the Ask Me server after the answer stream finishes. */
export interface AskMeMeta {
  actions: string[];
  suggestions: string[];
  citations: { policyId: number; clauseNumber: string }[];
}

/** A chat message that may carry an optional meta payload (assistant only). */
export type MessageWithMeta = Message & { meta?: AskMeMeta };

const API = import.meta.env.VITE_API_BASE_URL ?? "";

export function useChatStream(conversationId: number) {
  const [messages, setMessages]   = useState<MessageWithMeta[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError]         = useState<string | null>(null);
  const [lastLogId, setLastLogId] = useState<number | null>(null);

  const initMessages = useCallback((initialMessages: MessageWithMeta[]) => {
    setMessages(initialMessages);
  }, []);

  const sendMessage = async (content: string) => {
    if (!content.trim() || isStreaming) return;

    setError(null);
    setIsStreaming(true);
    setLastLogId(null);

    const userMsg: Message = {
      id: Date.now(),
      conversationId,
      role: "user",
      content,
      createdAt: new Date().toISOString(),
    };
    const assistantMsg: Message = {
      id: Date.now() + 1,
      conversationId,
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
    };

    setMessages(prev => [...prev, userMsg, assistantMsg]);

    try {
      const response = await fetch(`${API}/api/openai/conversations/${conversationId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ content }),
      });

      if (!response.ok) {
        let msg = "Failed to send message";
        try { const j = await response.json(); msg = j.message ?? msg; } catch {}
        throw new Error(msg);
      }

      if (!response.body) throw new Error("No response body");

      const reader  = response.body.getReader();
      const decoder = new TextDecoder();
      let done = false;

      while (!done) {
        const { value, done: readerDone } = await reader.read();
        done = readerDone;
        if (value) {
          const chunk = decoder.decode(value, { stream: true });
          for (const line of chunk.split("\n\n")) {
            if (!line.startsWith("data: ")) continue;
            try {
              const data = JSON.parse(line.substring(6));
              if (data.done) {
                done = true;
                if (data.logId) setLastLogId(data.logId);
              } else if (data.content) {
                setMessages(prev => {
                  const next = [...prev];
                  const last = next[next.length - 1];
                  if (last?.role === "assistant") last.content += data.content;
                  return next;
                });
              } else if (data.meta) {
              // Final structured meta payload from the server. Replace the streamed
              // content with the cleaned text and attach actions/suggestions/citations.
              setMessages(prev => {
                const next = [...prev];
                const last = next[next.length - 1];
                if (last?.role === "assistant") {
                  next[next.length - 1] = {
                    ...last,
                    content: typeof data.meta.cleanText === "string"
                      ? data.meta.cleanText
                      : last.content,
                    meta: {
                      actions: Array.isArray(data.meta.actions) ? data.meta.actions : [],
                      suggestions: Array.isArray(data.meta.suggestions) ? data.meta.suggestions : [],
                      citations: Array.isArray(data.meta.citations) ? data.meta.citations : [],
                    },
                  };
                }
                return next;
              });
            } else if (data.error) {
              throw new Error(data.error);
            }
            } catch (e) {
              if (e instanceof Error && e.message !== "Failed to parse SSE chunk") throw e;
            }
          }
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to communicate with AI.";
      setError(msg);
      setMessages(prev => prev.filter(m => m.role !== "assistant" || m.content !== ""));
    } finally {
      setIsStreaming(false);
    }
  };

  return { messages, isStreaming, error, sendMessage, initMessages, lastLogId };
}
