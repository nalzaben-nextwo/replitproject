import { Router, type IRouter } from "express";
import { db, usersTable, transactionsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

async function getActivePrizes() {
  const rows = await db.execute(
    sql`SELECT id, gold, label, rarity, color, text_color FROM spin_prizes WHERE is_active = true ORDER BY sort_order ASC`
  );
  return rows.rows as { id: number; gold: number; label: string; rarity: string; color: string; text_color: string }[];
}

// GET /spin/prizes — active prizes for wheel rendering (all logged-in users)
router.get("/spin/prizes", requireAuth, async (_req, res) => {
  try {
    res.json(await getActivePrizes());
  } catch {
    res.status(500).json({ message: "Failed to fetch prizes" });
  }
});

// GET /spin/prizes/all — all prizes incl. inactive (super admin)
router.get("/spin/prizes/all", requireAuth, requireRole("SUPER_ADMIN"), async (_req, res) => {
  try {
    const rows = await db.execute(sql`SELECT * FROM spin_prizes ORDER BY sort_order ASC`);
    res.json(rows.rows);
  } catch {
    res.status(500).json({ message: "Failed to fetch prizes" });
  }
});

// POST /spin/prizes — add new prize (super admin)
router.post("/spin/prizes", requireAuth, requireRole("SUPER_ADMIN"), async (req, res) => {
  try {
    const { gold = 50, label = "New Prize", rarity = "common", color = "#374151", text_color = "#9ca3af" } = req.body;
    const maxOrder = await db.execute(sql`SELECT COALESCE(MAX(sort_order), 0) AS mo FROM spin_prizes`);
    const nextOrder = (Number((maxOrder.rows[0] as { mo: number }).mo) || 0) + 1;
    const result = await db.execute(sql`
      INSERT INTO spin_prizes (gold, label, rarity, color, text_color, is_active, sort_order)
      VALUES (${gold}, ${label}, ${rarity}, ${color}, ${text_color}, true, ${nextOrder})
      RETURNING *
    `);
    res.status(201).json(result.rows[0]);
  } catch {
    res.status(500).json({ message: "Failed to create prize" });
  }
});

// PUT /spin/prizes/:id — edit a prize (super admin)
router.put("/spin/prizes/:id", requireAuth, requireRole("SUPER_ADMIN"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { gold, label, rarity, color, text_color, is_active, sort_order } = req.body;
    if (gold !== undefined && (typeof gold !== "number" || gold < 0)) {
      res.status(400).json({ message: "gold must be a non-negative number" });
      return;
    }
    await db.execute(sql`
      UPDATE spin_prizes SET
        gold       = COALESCE(${gold       ?? null}::int,     gold),
        label      = COALESCE(${label      ?? null}::text,    label),
        rarity     = COALESCE(${rarity     ?? null}::text,    rarity),
        color      = COALESCE(${color      ?? null}::text,    color),
        text_color = COALESCE(${text_color ?? null}::text,    text_color),
        is_active  = COALESCE(${is_active  ?? null}::boolean, is_active),
        sort_order = COALESCE(${sort_order ?? null}::int,     sort_order)
      WHERE id = ${id}
    `);
    const updated = await db.execute(sql`SELECT * FROM spin_prizes WHERE id = ${id}`);
    res.json(updated.rows[0] ?? { message: "Not found" });
  } catch {
    res.status(500).json({ message: "Failed to update prize" });
  }
});

// DELETE /spin/prizes/:id (super admin)
router.delete("/spin/prizes/:id", requireAuth, requireRole("SUPER_ADMIN"), async (req, res) => {
  try {
    await db.execute(sql`DELETE FROM spin_prizes WHERE id = ${Number(req.params.id)}`);
    res.json({ message: "Prize deleted" });
  } catch {
    res.status(500).json({ message: "Failed to delete prize" });
  }
});

// GET /spin/status
router.get("/spin/status", requireAuth, async (req, res) => {
  try {
    const [currentUser] = await db.select().from(usersTable).where(eq(usersTable.id, req.user!.id));
    if (!currentUser) return void res.status(404).json({ message: "User not found" });
    const today = new Date().toISOString().split("T")[0];
    res.json({ canSpin: currentUser.lastSpinDate !== today });
  } catch {
    res.status(500).json({ message: "Failed to check spin status" });
  }
});

// POST /spin — perform the spin
router.post("/spin", requireAuth, async (req, res) => {
  try {
    const [currentUser] = await db.select().from(usersTable).where(eq(usersTable.id, req.user!.id));
    if (!currentUser) return void res.status(404).json({ message: "User not found" });

    const today = new Date().toISOString().split("T")[0];
    if (currentUser.lastSpinDate === today) {
      return void res.status(400).json({ message: "Already spun today! Come back tomorrow.", alreadySpun: true });
    }

    const prizes = await getActivePrizes();
    if (prizes.length === 0) return void res.status(400).json({ message: "No prizes configured" });

    const reward = prizes[Math.floor(Math.random() * prizes.length)];

    await db.update(usersTable)
      .set({ goldBalance: sql`${usersTable.goldBalance} + ${reward.gold}`, lastSpinDate: today })
      .where(eq(usersTable.id, req.user!.id));

    await db.insert(transactionsTable).values({
      userId: req.user!.id,
      amount: reward.gold,
      type: "EARN",
      description: `Daily Spin Wheel — ${reward.label}`,
    });

    const [updated] = await db.select().from(usersTable).where(eq(usersTable.id, req.user!.id));
    res.json({ gold: reward.gold, label: reward.label, rarity: reward.rarity, newGoldBalance: updated.goldBalance });
  } catch {
    res.status(500).json({ message: "Spin failed" });
  }
});

export default router;
