import { Router, type IRouter } from "express";
import { db, documentsTable } from "@workspace/db";
import { CreateDocumentBody, UpdateDocumentBody } from "@workspace/api-zod";
import { eq, and } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";

const router: IRouter = Router();

function formatDocument(d: any) {
  return {
    id: d.id,
    title: d.title,
    content: d.content,
    type: d.type,
    departmentId: d.departmentId,
    createdAt: d.createdAt.toISOString(),
  };
}

router.get("/documents", requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user;
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : undefined;
    const type = req.query.type as string | undefined;

    let conditions: any[] = [];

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
      conditions.push(eq(documentsTable.type, type as any));
    }

    let docs;
    if (conditions.length > 0) {
      docs = await db.select().from(documentsTable).where(and(...conditions));
    } else {
      docs = await db.select().from(documentsTable);
    }

    res.json(docs.map(formatDocument));
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

router.post("/documents", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const body = CreateDocumentBody.parse(req.body);
    const currentUser = (req as any).user;

    if (currentUser.role === "MANAGER" && body.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Can only create documents for your department" });
      return;
    }

    const [doc] = await db.insert(documentsTable).values({
      title: body.title,
      content: body.content,
      type: body.type as any,
      departmentId: body.departmentId,
    }).returning();

    res.status(201).json(formatDocument(doc));
  } catch (error: any) {
    res.status(400).json({ message: error.message });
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

    const currentUser = (req as any).user;
    if (currentUser.role !== "SUPER_ADMIN" && doc.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }

    res.json(formatDocument(doc));
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

router.patch("/documents/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const body = UpdateDocumentBody.parse(req.body);
    const currentUser = (req as any).user;

    const [existing] = await db.select().from(documentsTable).where(eq(documentsTable.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ message: "Document not found" });
      return;
    }

    if (currentUser.role === "MANAGER" && existing.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }

    const updateData: any = {};
    if (body.title !== undefined) updateData.title = body.title;
    if (body.content !== undefined) updateData.content = body.content;
    if (body.type !== undefined) updateData.type = body.type;

    const [updated] = await db.update(documentsTable).set(updateData).where(eq(documentsTable.id, id)).returning();
    res.json(formatDocument(updated));
  } catch (error: any) {
    res.status(400).json({ message: error.message });
  }
});

router.delete("/documents/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const currentUser = (req as any).user;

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
    res.json({ message: "Document deleted" });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

export default router;
