import { Router, type IRouter } from "express";
import { db, documentsTable, usersTable, type Document } from "@workspace/db";
import { eq, and, type SQL } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import { postAchievementToFeed } from "./feed";
import { logActivity } from "./activityLogs";
import "../types";

const router: IRouter = Router();

type DocumentType = "POLICY" | "PROCEDURE" | "GUIDE" | "KPI" | "OKR";

function formatDocument(d: Document) {
  return {
    id: d.id,
    title: d.title,
    content: d.content,
    type: d.type,
    status: d.status,
    departmentId: d.departmentId,
    authorId: d.authorId,
    fileUrl: d.fileUrl ?? null,
    fileName: d.fileName ?? null,
    goldReward: d.goldReward,
    quizQuestions: d.quizQuestions ?? null,
    createdAt: d.createdAt.toISOString(),
  };
}

router.get("/documents", requireAuth, async (req, res) => {
  try {
    const currentUser = req.user!;
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : undefined;
    const type = req.query.type as string | undefined;
    const status = req.query.status as string | undefined;

    const conditions: SQL[] = [];

    if (currentUser.role !== "SUPER_ADMIN") {
      if (currentUser.departmentId) {
        conditions.push(eq(documentsTable.departmentId, currentUser.departmentId));
      } else {
        res.json([]);
        return;
      }
    } else if (departmentId) {
      conditions.push(eq(documentsTable.departmentId, departmentId));
    }

    if (type) {
      conditions.push(eq(documentsTable.type, type as "POLICY" | "PROCEDURE" | "GUIDE"));
    }

    if (status) {
      conditions.push(eq(documentsTable.status, status as "DRAFT" | "APPROVED"));
    }

    let docs;
    if (conditions.length > 0) {
      docs = await db.select().from(documentsTable).where(and(...conditions));
    } else {
      docs = await db.select().from(documentsTable);
    }

    res.json(docs.map(formatDocument));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/documents", requireAuth, async (req, res) => {
  try {
    const { title, content, type, departmentId, status, fileUrl, fileName } = req.body as {
      title: string; content?: string; type: string; departmentId: number; status?: string;
      fileUrl?: string; fileName?: string;
    };
    const currentUser = req.user!;

    if (!title || !type || !departmentId) {
      res.status(400).json({ message: "title, type, and departmentId are required" });
      return;
    }

    const safeContent = content ?? "";

    if (currentUser.role === "EMPLOYEE") {
      if (departmentId !== currentUser.departmentId) {
        res.status(403).json({ message: "Can only create documents for your own department" });
        return;
      }
      const [doc] = await db.insert(documentsTable).values({
        title,
        content: safeContent,
        type: type as DocumentType,
        status: "DRAFT",
        departmentId,
        authorId: currentUser.id,
        fileUrl: fileUrl ?? null,
        fileName: fileName ?? null,
      }).returning();
      logActivity({ userId: currentUser.id, action: "DOC_CREATE", entityId: doc.id, entityTitle: title, metadata: { type, status: "DRAFT" } });
      res.status(201).json(formatDocument(doc));
      return;
    }

    if (currentUser.role === "MANAGER" && departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Can only create documents for your department" });
      return;
    }

    const docStatus = (status === "DRAFT" || status === "APPROVED") ? status : "APPROVED";

    const [doc] = await db.insert(documentsTable).values({
      title,
      content: safeContent,
      type: type as DocumentType,
      status: docStatus,
      departmentId,
      authorId: currentUser.id,
      fileUrl: fileUrl ?? null,
      fileName: fileName ?? null,
    }).returning();

    logActivity({ userId: currentUser.id, action: "DOC_CREATE", entityId: doc.id, entityTitle: title, metadata: { type, status: docStatus } });
    res.status(201).json(formatDocument(doc));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
  }
});

router.get("/documents/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [doc] = await db.select().from(documentsTable).where(eq(documentsTable.id, id)).limit(1);
    if (!doc) {
      res.status(404).json({ message: "Document not found" });
      return;
    }

    const currentUser = req.user!;
    if (currentUser.role !== "SUPER_ADMIN" && doc.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }

    res.json(formatDocument(doc));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/documents/:id/approve", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const currentUser = req.user!;

    const [existing] = await db.select().from(documentsTable).where(eq(documentsTable.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ message: "Document not found" });
      return;
    }

    if (currentUser.role === "MANAGER" && existing.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }

    if (existing.status === "APPROVED") {
      res.status(400).json({ message: "Document is already approved" });
      return;
    }

    const [updated] = await db.update(documentsTable)
      .set({ status: "APPROVED" })
      .where(eq(documentsTable.id, id))
      .returning();

    const author = existing.authorId
      ? (await db.select({ username: usersTable.username }).from(usersTable).where(eq(usersTable.id, existing.authorId)).limit(1))[0]
      : null;

    const authorName = author?.username ?? "Someone";
    await postAchievementToFeed(
      `🎉 ${authorName}'s "${existing.title}" ${existing.type.toLowerCase()} has been approved and is now live! 📋✅`,
      existing.authorId,
      existing.departmentId
    );

    logActivity({ userId: currentUser.id, action: "DOC_APPROVE", entityId: id, entityTitle: existing.title, metadata: { type: existing.type } });
    res.json(formatDocument(updated));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.patch("/documents/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { title, content, type, status, fileUrl, fileName } = req.body as {
      title?: string; content?: string; type?: string; status?: string; fileUrl?: string; fileName?: string;
    };
    const currentUser = req.user!;

    const [existing] = await db.select().from(documentsTable).where(eq(documentsTable.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ message: "Document not found" });
      return;
    }

    if (currentUser.role === "EMPLOYEE") {
      if (existing.authorId !== currentUser.id || existing.status !== "DRAFT") {
        res.status(403).json({ message: "You can only edit your own draft documents" });
        return;
      }
      const updateData: Partial<Pick<Document, "title" | "content" | "type" | "fileUrl" | "fileName">> = {};
      if (title !== undefined) updateData.title = title;
      if (content !== undefined) updateData.content = content;
      if (type !== undefined) updateData.type = type as DocumentType;
      if (fileUrl !== undefined) updateData.fileUrl = fileUrl;
      if (fileName !== undefined) updateData.fileName = fileName;
      const [updated] = await db.update(documentsTable).set(updateData).where(eq(documentsTable.id, id)).returning();
      logActivity({ userId: currentUser.id, action: "DOC_UPDATE", entityId: id, entityTitle: existing.title });
      res.json(formatDocument(updated));
      return;
    }

    if (currentUser.role === "MANAGER" && existing.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }

    const updateData: Partial<Pick<Document, "title" | "content" | "type" | "status" | "fileUrl" | "fileName">> = {};
    if (title !== undefined) updateData.title = title;
    if (content !== undefined) updateData.content = content;
    if (type !== undefined) updateData.type = type as DocumentType;
    if (status !== undefined) updateData.status = status as "DRAFT" | "APPROVED";
    if (fileUrl !== undefined) updateData.fileUrl = fileUrl;
    if (fileName !== undefined) updateData.fileName = fileName;

    const [updated] = await db.update(documentsTable).set(updateData).where(eq(documentsTable.id, id)).returning();
    logActivity({ userId: currentUser.id, action: "DOC_UPDATE", entityId: id, entityTitle: existing.title });
    res.json(formatDocument(updated));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
  }
});

router.delete("/documents/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const currentUser = req.user!;

    const [existing] = await db.select().from(documentsTable).where(eq(documentsTable.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ message: "Document not found" });
      return;
    }

    if (currentUser.role === "MANAGER" && existing.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }

    await db.delete(documentsTable).where(eq(documentsTable.id, id));
    logActivity({ userId: currentUser.id, action: "DOC_DELETE", entityId: id, entityTitle: existing.title, metadata: { type: existing.type } });
    res.json({ message: "Document deleted" });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

export default router;
