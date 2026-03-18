import { Router, type IRouter } from "express";
import { db, departmentsTable, type Department } from "@workspace/db";
import { CreateDepartmentBody, UpdateDepartmentBody } from "@workspace/api-zod";
import { eq } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";

const router: IRouter = Router();

function formatDepartment(d: Department) {
  return {
    id: d.id,
    name: d.name,
    description: d.description,
    createdAt: d.createdAt.toISOString(),
  };
}

router.get("/departments", requireAuth, async (_req, res) => {
  try {
    const departments = await db.select().from(departmentsTable);
    res.json(departments.map(formatDepartment));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/departments", requireAuth, requireRole("SUPER_ADMIN"), async (req, res) => {
  try {
    const body = CreateDepartmentBody.parse(req.body);
    const [department] = await db.insert(departmentsTable).values({
      name: body.name,
      description: body.description,
    }).returning();

    res.status(201).json(formatDepartment(department));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
  }
});

router.get("/departments/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [department] = await db.select().from(departmentsTable).where(eq(departmentsTable.id, id)).limit(1);
    if (!department) {
      res.status(404).json({ message: "Department not found" });
      return;
    }
    res.json(formatDepartment(department));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.patch("/departments/:id", requireAuth, requireRole("SUPER_ADMIN"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const body = UpdateDepartmentBody.parse(req.body);

    const updateData: Partial<Pick<Department, "name" | "description">> = {};
    if (body.name !== undefined) updateData.name = body.name;
    if (body.description !== undefined) updateData.description = body.description;

    const [updated] = await db.update(departmentsTable).set(updateData).where(eq(departmentsTable.id, id)).returning();
    if (!updated) {
      res.status(404).json({ message: "Department not found" });
      return;
    }

    res.json(formatDepartment(updated));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
  }
});

router.delete("/departments/:id", requireAuth, requireRole("SUPER_ADMIN"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [deleted] = await db.delete(departmentsTable).where(eq(departmentsTable.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ message: "Department not found" });
      return;
    }
    res.json({ message: "Department deleted" });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

export default router;
