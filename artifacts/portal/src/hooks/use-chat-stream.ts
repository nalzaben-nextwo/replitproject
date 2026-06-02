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

export function useChatStream(conversationId: number, deptId?: number | null) {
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
        body: JSON.stringify({ content, ...(deptId != null ? { deptId } : {}) }),
      });

      if (!response.ok) {
        let msg = "Failed to send message";
        try { const j = await response.json(); msg = j.message ?? msg; } catch {}
        throw new Error(msg);
      }

      if (!response.body) throw new Error("No response body");

      const reader  = response.body.getReader();
      const decoder = new TextDecoder();

      // Accumulate raw bytes across reads so SSE events split across network
      // packets are always reassembled before JSON.parse is attempted.
      let buffer = "";
      let streamDone = false;

      while (!streamDone) {
        const { value, done: readerDone } = await reader.read();
        if (readerDone) break;

        // Append the new bytes to the running buffer.
        buffer += decoder.decode(value, { stream: true });

        // SSE events are delimited by a blank line ("\n\n").
        // Split on that delimiter and keep the last (potentially incomplete)
        // piece in the buffer for the next iteration.
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const part of parts) {
          // Each part may span multiple lines; find the "data: ..." line.
          for (const line of part.split("\n")) {
            if (!line.startsWith("data: ")) continue;

            const jsonStr = line.slice(6); // strip "data: " prefix
            let data: Record<string, unknown>;
            try {
              data = JSON.parse(jsonStr) as Record<string, unknown>;
            } catch {
              // Malformed chunk — skip it, do not crash the stream.
              continue;
            }

            if (data.done) {
              streamDone = true;
              if (typeof data.logId === "number") setLastLogId(data.logId);
            } else if (typeof data.content === "string") {
              setMessages(prev => {
                const next = [...prev];
                const last = next[next.length - 1];
                if (last?.role === "assistant") {
                  next[next.length - 1] = { ...last, content: last.content + data.content };
                }
                return next;
              });
            } else if (data.meta && typeof data.meta === "object") {
              // Final structured meta payload — replace streamed content with
              // the server-cleaned text and attach actions/suggestions/citations.
              const meta = data.meta as {
                cleanText?: unknown;
                actions?: unknown;
                suggestions?: unknown;
                citations?: unknown;
              };
              setMessages(prev => {
                const next = [...prev];
                const last = next[next.length - 1];
                if (last?.role === "assistant") {
                  next[next.length - 1] = {
                    ...last,
                    content: typeof meta.cleanText === "string" ? meta.cleanText : last.content,
                    meta: {
                      actions:     Array.isArray(meta.actions)     ? (meta.actions     as string[]) : [],
                      suggestions: Array.isArray(meta.suggestions) ? (meta.suggestions as string[]) : [],
                      citations:   Array.isArray(meta.citations)   ? (meta.citations   as AskMeMeta["citations"]) : [],
                    },
                  };
                }
                return next;
              });
            } else if (typeof data.error === "string") {
              throw new Error(data.error);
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
