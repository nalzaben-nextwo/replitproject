import { Router, type IRouter } from "express";
import { db, documentsTable, usersTable, objectUploadGrantsTable, type Document } from "@workspace/db";
import { eq, and, sql, type SQL } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import { postAchievementToFeed } from "./feed";
import { logActivity } from "./activityLogs";
import "../types";

const router: IRouter = Router();

type DocumentType = "POLICY" | "PROCEDURE" | "GUIDE" | "KPI" | "OKR";

/**
 * Verify that `fileUrl` was issued via our upload grant system to the caller
 * or a user in the same department. Returns false if the reference is missing
 * or belongs to a different department/user.
 */
async function isAuthorizedFileRef(
  fileUrl: string | undefined | null,
  userId: number,
  departmentId: number | null | undefined,
  role: string,
): Promise<boolean> {
  if (!fileUrl) return true; // no attachment — always fine
  const [grant] = await db
    .select()
    .from(objectUploadGrantsTable)
    .where(eq(objectUploadGrantsTable.objectPath, fileUrl))
    .limit(1);
  if (!grant) return false; // no grant record — not issued by us
  if (role === "SUPER_ADMIN") return true;
  // Authorization is based on the user's *current* department, not uploader identity.
  // This ensures that a user transferred to a new department cannot reuse files that
  // belong to their prior department in new documents or completion submissions.
  if (
    grant.departmentId !== null &&
    departmentId !== null &&
    departmentId !== undefined &&
    grant.departmentId === departmentId
  ) return true;
  return false;
}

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
      // Employees may only see approved documents; managers and above may see all.
      if (currentUser.role === "EMPLOYEE") {
        conditions.push(eq(documentsTable.status, "APPROVED"));
      }
    } else if (departmentId) {
      conditions.push(eq(documentsTable.departmentId, departmentId));
    }

    if (type) {
      conditions.push(eq(documentsTable.type, type as "POLICY" | "PROCEDURE" | "GUIDE"));
    }

    // Only allow status filter for privileged roles; employees are already locked to APPROVED above.
    if (status && currentUser.role !== "EMPLOYEE") {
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
      if (!(await isAuthorizedFileRef(fileUrl, currentUser.id, currentUser.departmentId, currentUser.role))) {
        res.status(403).json({ message: "You are not authorized to attach this file" });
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

    if (!(await isAuthorizedFileRef(fileUrl, currentUser.id, currentUser.departmentId, currentUser.role))) {
      res.status(403).json({ message: "You are not authorized to attach this file" });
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

// ── GET /documents/my-completions ────────────────────────────────────────────
// Employee view: their own completion records across all docs.
// IMPORTANT: Must be placed before /documents/:id to avoid routing conflict.
router.get("/documents/my-completions", requireAuth, async (req, res) => {
  try {
    const userId = req.user!.id;
    const departmentId = req.user!.departmentId;
    const rows = await db.execute(sql`
      SELECT pc.id, pc.document_id, pc.status, pc.file_url, pc.file_name, pc.created_at,
             d.title AS doc_title, d.type AS doc_type
      FROM policy_completions pc
      JOIN documents d ON d.id = pc.document_id
      WHERE pc.user_id = ${userId}
        AND d.department_id = ${departmentId}
      ORDER BY pc.created_at DESC
    `);
    res.json(rows.rows);
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Failed to fetch" });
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

    // Employees may not view draft documents; those are manager/admin-only.
    if (currentUser.role === "EMPLOYEE" && doc.status === "DRAFT") {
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
      if (!(await isAuthorizedFileRef(fileUrl, currentUser.id, currentUser.departmentId, currentUser.role))) {
        res.status(403).json({ message: "You are not authorized to attach this file" });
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

    if (!(await isAuthorizedFileRef(fileUrl, currentUser.id, currentUser.departmentId, currentUser.role))) {
      res.status(403).json({ message: "You are not authorized to attach this file" });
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

// ── POST /documents/:id/submit-completion ────────────────────────────────────
// Employee submits evidence of completing a policy. One record per user per doc.
// Supply file_url + file_name (from object storage) and optional notes.
router.post("/documents/:id/submit-completion", requireAuth, async (req, res) => {
  try {
    const docId = Number(req.params.id);
    const { file_url, file_name, notes } = req.body as {
      file_url?: string; file_name?: string; notes?: string;
    };
    const currentUser = req.user!;
    const userId = currentUser.id;

    const [doc] = await db.select().from(documentsTable).where(eq(documentsTable.id, docId)).limit(1);
    if (!doc) { res.status(404).json({ message: "Document not found" }); return; }

    // Department isolation: non-admin users may only submit to their own department's documents.
    if (currentUser.role !== "SUPER_ADMIN") {
      if (!currentUser.departmentId || doc.departmentId !== currentUser.departmentId) {
        res.status(403).json({ message: "Insufficient permissions" });
        return;
      }
    }

    // Only APPROVED documents may receive completion submissions.
    // Submitting against a DRAFT would reveal unpublished document metadata.
    if (doc.status !== "APPROVED") {
      res.status(403).json({ message: "Completions can only be submitted for approved documents" });
      return;
    }

    // Validate that the attached file was legitimately uploaded by this user / their department.
    if (!(await isAuthorizedFileRef(file_url, currentUser.id, currentUser.departmentId, currentUser.role))) {
      res.status(403).json({ message: "You are not authorized to attach this file" });
      return;
    }

    // Guard: only allow submission if no existing record, or existing record is REJECTED.
    // PENDING and APPROVED records must not be overwritten by the submitting employee.
    const existingRows = await db.execute(sql`
      SELECT status FROM policy_completions
      WHERE document_id = ${docId} AND user_id = ${userId}
      LIMIT 1
    `);
    const existingRecord = existingRows.rows[0] as { status: string } | undefined;
    if (existingRecord) {
      if (existingRecord.status === "APPROVED") {
        res.status(409).json({ message: "This submission has already been approved and cannot be changed" });
        return;
      }
      if (existingRecord.status === "PENDING") {
        res.status(409).json({ message: "A submission is already pending review for this document" });
        return;
      }
    }

    // Upsert — only allowed for a new record or a previously rejected one.
    // The WHERE clause on the conflict target is the atomic guard: if a concurrent request
    // has already advanced the row to PENDING or APPROVED, the conflict predicate will not
    // match and rowCount will be 0, which we detect and surface as a 409.
    const upsertResult = await db.execute(sql`
      INSERT INTO policy_completions (document_id, user_id, file_url, file_name, notes, status, created_at)
      VALUES (${docId}, ${userId}, ${file_url ?? null}, ${file_name ?? null}, ${notes ?? null}, 'PENDING', NOW())
      ON CONFLICT (document_id, user_id)
      DO UPDATE SET file_url = EXCLUDED.file_url, file_name = EXCLUDED.file_name,
                    notes = EXCLUDED.notes, status = 'PENDING', reviewed_by = NULL,
                    reviewed_at = NULL, created_at = NOW()
      WHERE policy_completions.status = 'REJECTED'
    `);

    // rowCount of 0 means the conflict target existed but was not in REJECTED state
    // (e.g., a concurrent request advanced it to PENDING/APPROVED between our pre-check and this write).
    if ((upsertResult as unknown as { rowCount: number }).rowCount === 0) {
      res.status(409).json({ message: "This submission cannot be changed in its current state" });
      return;
    }

    logActivity({ userId, action: "DOC_COMPLETE", entityId: docId, entityTitle: doc.title });
    res.json({ message: "Completion submitted" });
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Failed to submit" });
  }
});

// ── GET /documents/:id/completions ───────────────────────────────────────────
// Manager/admin view: all employee submissions for a document.
router.get("/documents/:id/completions", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const docId = Number(req.params.id);
    const currentUser = req.user!;

    const [doc] = await db.select().from(documentsTable).where(eq(documentsTable.id, docId)).limit(1);
    if (!doc) { res.status(404).json({ message: "Document not found" }); return; }

    if (currentUser.role === "MANAGER" && doc.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" }); return;
    }

    const rows = await db.execute(sql`
      SELECT
        pc.id, pc.document_id, pc.user_id, pc.file_url, pc.file_name, pc.notes,
        pc.status, pc.reviewed_by, pc.reviewed_at, pc.created_at,
        u.username, u."avatarEmoji" AS avatar
      FROM policy_completions pc
      JOIN users u ON u.id = pc.user_id
      WHERE pc.document_id = ${docId}
      ORDER BY pc.created_at DESC
    `);

    res.json(rows.rows);
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Failed to fetch completions" });
  }
});

// ── POST /documents/:id/completions/:cid/approve ─────────────────────────────
router.post("/documents/:id/completions/:cid/approve", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const docId = Number(req.params.id);
    const cid = Number(req.params.cid);
    const currentUser = req.user!;
    const reviewerId = currentUser.id;

    // Load completion and its parent document in one query to verify ownership.
    const rows = await db.execute(sql`
      SELECT pc.id, d.id AS doc_id, d.department_id
      FROM policy_completions pc
      JOIN documents d ON d.id = pc.document_id
      WHERE pc.id = ${cid} AND pc.document_id = ${docId}
      LIMIT 1
    `);
    const record = rows.rows[0] as { id: number; doc_id: number; department_id: number } | undefined;
    if (!record) { res.status(404).json({ message: "Completion not found" }); return; }

    if (currentUser.role === "MANAGER" && record.department_id !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" }); return;
    }

    await db.execute(sql`
      UPDATE policy_completions
      SET status = 'APPROVED', reviewed_by = ${reviewerId}, reviewed_at = NOW()
      WHERE id = ${cid}
    `);

    res.json({ message: "Approved" });
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Failed to approve" });
  }
});

// ── POST /documents/:id/completions/:cid/reject ──────────────────────────────
router.post("/documents/:id/completions/:cid/reject", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const docId = Number(req.params.id);
    const cid = Number(req.params.cid);
    const currentUser = req.user!;
    const reviewerId = currentUser.id;

    // Load completion and its parent document in one query to verify ownership.
    const rows = await db.execute(sql`
      SELECT pc.id, d.id AS doc_id, d.department_id
      FROM policy_completions pc
      JOIN documents d ON d.id = pc.document_id
      WHERE pc.id = ${cid} AND pc.document_id = ${docId}
      LIMIT 1
    `);
    const record = rows.rows[0] as { id: number; doc_id: number; department_id: number } | undefined;
    if (!record) { res.status(404).json({ message: "Completion not found" }); return; }

    if (currentUser.role === "MANAGER" && record.department_id !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" }); return;
    }

    await db.execute(sql`
      UPDATE policy_completions
      SET status = 'REJECTED', reviewed_by = ${reviewerId}, reviewed_at = NOW()
      WHERE id = ${cid}
    `);

    res.json({ message: "Rejected" });
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Failed to reject" });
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
