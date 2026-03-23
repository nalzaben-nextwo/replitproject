import { Router, type IRouter } from "express";
import { db, usersTable, transactionsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

const SPIN_REWARDS = [
  { gold: 25, label: "Pocket Change", rarity: "common" },
  { gold: 50, label: "Lucky Find", rarity: "common" },
  { gold: 75, label: "Treasure Trove", rarity: "uncommon" },
  { gold: 100, label: "Gold Rush!", rarity: "uncommon" },
  { gold: 150, label: "Epic Loot!", rarity: "rare" },
  { gold: 200, label: "Legendary Haul!", rarity: "rare" },
  { gold: 300, label: "JACKPOT!!!!", rarity: "legendary" },
  { gold: 10, label: "Better luck next time", rarity: "common" },
];

router.post("/spin", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const [currentUser] = await db.select().from(usersTable).where(eq(usersTable.id, user.id));
    if (!currentUser) return void res.status(404).json({ message: "User not found" });

    const today = new Date().toISOString().split("T")[0];
    if (currentUser.lastSpinDate === today) {
      return void res.status(400).json({ message: "Already spun today! Come back tomorrow.", alreadySpun: true });
    }

    const reward = SPIN_REWARDS[Math.floor(Math.random() * SPIN_REWARDS.length)];

    await db.update(usersTable)
      .set({
        goldBalance: sql`${usersTable.goldBalance} + ${reward.gold}`,
        lastSpinDate: today,
      })
      .where(eq(usersTable.id, user.id));

    await db.insert(transactionsTable).values({
      userId: user.id,
      amount: reward.gold,
      type: "EARN",
      description: `Daily Spin Wheel — ${reward.label}`,
    });

    const [updated] = await db.select().from(usersTable).where(eq(usersTable.id, user.id));
    res.json({ gold: reward.gold, label: reward.label, rarity: reward.rarity, newGoldBalance: updated.goldBalance });
  } catch {
    res.status(500).json({ message: "Spin failed" });
  }
});

router.get("/spin/status", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const [currentUser] = await db.select().from(usersTable).where(eq(usersTable.id, user.id));
    if (!currentUser) return void res.status(404).json({ message: "User not found" });
    const today = new Date().toISOString().split("T")[0];
    res.json({ canSpin: currentUser.lastSpinDate !== today });
  } catch {
    res.status(500).json({ message: "Failed to check spin status" });
  }
});

export default router;
