import { Router, type IRouter } from "express";
import { db, usersTable } from "@workspace/db";
import { eq, and, gte, lte, sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

function parseMonth(monthStr: string): { year: number; month: number } | null {
  const match = monthStr.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  return { year: parseInt(match[1]), month: parseInt(match[2]) };
}

function monthKey(dateStr: string | null): string | null {
  if (!dateStr) return null;
  const m = dateStr.match(/^(\d{4}-\d{2})/);
  return m ? m[1] : null;
}

// GET /hr/metrics?month=YYYY-MM
router.get("/hr/metrics", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const monthParam = (req.query.month as string) || new Date().toISOString().slice(0, 7);
    const parsed = parseMonth(monthParam);
    if (!parsed) return void res.status(400).json({ message: "Invalid month format. Use YYYY-MM" });

    const allUsers = await db.select().from(usersTable);

    // New hires this month (workStartDate starts with YYYY-MM)
    const newHires = allUsers.filter(u => monthKey(u.workStartDate) === monthParam);

    // Resignations this month (resignedAt starts with YYYY-MM)
    const resignations = allUsers.filter(u => monthKey((u as any).resignedAt) === monthParam);

    // Active headcount now
    const totalActive = allUsers.filter(u => (u as any).employmentStatus !== "RESIGNED").length;

    // New hires by client
    const hiresByClient: Record<string, number> = {};
    for (const u of newHires) {
      const client = (u as any).clientName || "Unassigned";
      hiresByClient[client] = (hiresByClient[client] || 0) + 1;
    }

    // Turnover rate: resignations / avg headcount * 100
    // Avg headcount approximation: total active + resignations this month (= start of month headcount)
    const startHeadcount = totalActive + resignations.length;
    const avgHeadcount = (startHeadcount + totalActive) / 2;
    const turnoverRate = avgHeadcount > 0
      ? Math.round((resignations.length / avgHeadcount) * 100 * 10) / 10
      : 0;

    // Last 6 months history for chart
    const history: { month: string; hires: number; resignations: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(parsed.year, parsed.month - 1 - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const hires = allUsers.filter(u => monthKey(u.workStartDate) === key).length;
      const resigns = allUsers.filter(u => monthKey((u as any).resignedAt) === key).length;
      const label = d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
      history.push({ month: label, hires, resignations: resigns });
    }

    // Resignation details for this month
    const resignationDetails = resignations.map(u => ({
      id: u.id,
      username: u.username,
      email: u.email,
      departmentId: u.departmentId,
      resignedAt: (u as any).resignedAt,
      clientName: (u as any).clientName || null,
    }));

    // New hire details for this month
    const newHireDetails = newHires.map(u => ({
      id: u.id,
      username: u.username,
      email: u.email,
      departmentId: u.departmentId,
      workStartDate: u.workStartDate,
      clientName: (u as any).clientName || null,
      employmentStatus: (u as any).employmentStatus,
    }));

    res.json({
      month: monthParam,
      newHiresCount: newHires.length,
      resignationsCount: resignations.length,
      totalActive,
      turnoverRate,
      hiresByClient: Object.entries(hiresByClient).map(([client, count]) => ({ client, count })),
      history,
      newHireDetails,
      resignationDetails,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to load HR metrics" });
  }
});

// PATCH /hr/users/:id  — admin/manager: update HR fields (status, resignedAt, clientName, workStartDate)
router.patch("/hr/users/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const userId = Number(req.params["id"]);
    const { employmentStatus, resignedAt, clientName, workStartDate } = req.body as Record<string, unknown>;

    const [target] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
    if (!target) return void res.status(404).json({ message: "User not found" });

    const updates: Record<string, unknown> = {};
    if (typeof employmentStatus === "string" && ["ACTIVE", "RESIGNED", "ON_LEAVE"].includes(employmentStatus)) {
      updates["employmentStatus"] = employmentStatus;
    }
    if (resignedAt !== undefined) updates["resignedAt"] = resignedAt || null;
    if (clientName !== undefined) updates["clientName"] = clientName || null;
    if (typeof workStartDate === "string") updates["workStartDate"] = workStartDate || null;

    const [updated] = await db.update(usersTable)
      .set(updates as any)
      .where(eq(usersTable.id, userId))
      .returning();

    res.json({
      id: updated.id,
      username: updated.username,
      email: updated.email,
      employmentStatus: (updated as any).employmentStatus,
      resignedAt: (updated as any).resignedAt,
      clientName: (updated as any).clientName,
      workStartDate: updated.workStartDate,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to update HR data" });
  }
});

export default router;
