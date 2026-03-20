import { Router, type IRouter } from "express";
import { db, conversations, messages, documentsTable } from "@workspace/db";
import { CreateConversationBody, SendMessageBody } from "@workspace/api-zod";
import { eq, and, or, ilike, type SQL } from "drizzle-orm";
import { openai } from "@workspace/integrations-openai-ai-server";
import { requireAuth } from "../middlewares/auth";
import "../types";

async function findRelevantDocuments(query: string, departmentId?: number | null): Promise<string> {
  try {
    const keywords = query
      .toLowerCase()
      .split(/\s+/)
      .filter(w => w.length > 3 && !["what", "when", "where", "which", "that", "this", "with", "from", "have", "will", "does", "about", "tell", "show", "find", "help"].includes(w))
      .slice(0, 6);

    if (keywords.length === 0) return "";

    const conditions: SQL[] = keywords.map(kw =>
      or(
        ilike(documentsTable.title, `%${kw}%`),
        ilike(documentsTable.content, `%${kw}%`)
      ) as SQL
    );

    const statusCondition = eq(documentsTable.status, "APPROVED");

    const docs = await db.select({
      id: documentsTable.id,
      title: documentsTable.title,
      type: documentsTable.type,
      content: documentsTable.content,
      fileName: documentsTable.fileName,
    })
    .from(documentsTable)
    .where(and(statusCondition, or(...conditions)))
    .limit(5);

    if (docs.length === 0) return "";

    const docContext = docs.map(d =>
      `[${d.type}] "${d.title}"${d.fileName ? ` (file: ${d.fileName})` : ""}: ${(d.content || "").slice(0, 600)}`
    ).join("\n\n");

    return `\n\nRelevant company documents found:\n${docContext}`;
  } catch {
    return "";
  }
}

const router: IRouter = Router();

router.get("/openai/conversations", requireAuth, async (req, res) => {
  try {
    const userId = req.user!.id;
    const convos = await db.select().from(conversations).where(eq(conversations.userId, userId));
    res.json(convos.map(c => ({
      id: c.id,
      title: c.title,
      userId: c.userId,
      createdAt: c.createdAt.toISOString(),
    })));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/openai/conversations", requireAuth, async (req, res) => {
  try {
    const body = CreateConversationBody.parse(req.body);
    const userId = req.user!.id;

    const [convo] = await db.insert(conversations).values({
      title: body.title,
      userId,
    }).returning();

    res.status(201).json({
      id: convo.id,
      title: convo.title,
      userId: convo.userId,
      createdAt: convo.createdAt.toISOString(),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
  }
});

router.get("/openai/conversations/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const userId = req.user!.id;

    const [convo] = await db.select().from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .limit(1);

    if (!convo) {
      res.status(404).json({ message: "Conversation not found" });
      return;
    }

    const msgs = await db.select().from(messages).where(eq(messages.conversationId, id));

    res.json({
      id: convo.id,
      title: convo.title,
      userId: convo.userId,
      createdAt: convo.createdAt.toISOString(),
      messages: msgs.map(m => ({
        id: m.id,
        conversationId: m.conversationId,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt.toISOString(),
      })),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.patch("/openai/conversations/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const userId = req.user!.id;
    const { title } = req.body as { title?: string };

    const [convo] = await db.select().from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .limit(1);

    if (!convo) {
      res.status(404).json({ message: "Conversation not found" });
      return;
    }

    const [updated] = await db.update(conversations)
      .set({ title: title ?? convo.title })
      .where(eq(conversations.id, id))
      .returning();

    res.json({
      id: updated.id,
      title: updated.title,
      userId: updated.userId,
      createdAt: updated.createdAt.toISOString(),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.delete("/openai/conversations/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const userId = req.user!.id;

    const [convo] = await db.select().from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .limit(1);

    if (!convo) {
      res.status(404).json({ message: "Conversation not found" });
      return;
    }

    await db.delete(conversations).where(eq(conversations.id, id));
    res.json({ message: "Conversation deleted" });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/openai/conversations/:id/messages", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const userId = req.user!.id;
    const body = SendMessageBody.parse(req.body);

    const [convo] = await db.select().from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .limit(1);

    if (!convo) {
      res.status(404).json({ message: "Conversation not found" });
      return;
    }

    await db.insert(messages).values({
      conversationId: id,
      role: "user",
      content: body.content,
    });

    const allMsgs = await db.select().from(messages).where(eq(messages.conversationId, id));

    const chatMessages = allMsgs.map(m => ({
      role: m.role as "user" | "assistant" | "system",
      content: m.content,
    }));

    const docContext = await findRelevantDocuments(body.content, req.user!.departmentId);

    chatMessages.unshift({
      role: "system",
      content: `You are a helpful AI assistant for an internal company portal called Nextwo Portal. You help employees with questions about policies, procedures, guides, KPIs, OKRs, and general work-related queries. Be professional, concise, and helpful. When referencing company documents, cite the document title and type clearly.${docContext}`,
    });

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    let fullResponse = "";

    const stream = await openai.chat.completions.create({
      model: "gpt-5.2",
      max_completion_tokens: 8192,
      messages: chatMessages,
      stream: true,
    });

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        fullResponse += content;
        res.write(`data: ${JSON.stringify({ content })}\n\n`);
      }
    }

    await db.insert(messages).values({
      conversationId: id,
      role: "assistant",
      content: fullResponse,
    });

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "AI chat failed";
    console.error("AI chat error:", error);
    if (!res.headersSent) {
      res.status(500).json({ message: errorMessage });
    } else {
      res.write(`data: ${JSON.stringify({ error: errorMessage })}\n\n`);
      res.end();
    }
  }
});

export default router;
