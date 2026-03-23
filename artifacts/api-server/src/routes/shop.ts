import { Router, type IRouter } from "express";
import { db, shopItemsTable, transactionsTable, usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

router.get("/shop/items", requireAuth, async (_req, res) => {
  try {
    const items = await db.select().from(shopItemsTable).where(eq(shopItemsTable.isAvailable, true));
    res.json(items.map(i => ({
      id: i.id,
      name: i.name,
      description: i.description,
      cost: i.cost,
      category: i.category,
      emoji: i.emoji,
      isAvailable: i.isAvailable,
      createdAt: i.createdAt.toISOString(),
    })));
  } catch {
    res.status(500).json({ message: "Failed to load shop items" });
  }
});

router.post("/shop/purchase/:itemId", requireAuth, async (req, res) => {
  try {
    const itemId = parseInt(String(req.params.itemId));
    const user = req.user!;

    const [item] = await db.select().from(shopItemsTable).where(eq(shopItemsTable.id, itemId));
    if (!item) return void res.status(404).json({ message: "Item not found" });

    const [currentUser] = await db.select().from(usersTable).where(eq(usersTable.id, user.id));
    if (!currentUser) return void res.status(404).json({ message: "User not found" });

    if (currentUser.goldBalance < item.cost) {
      return void res.status(400).json({ message: "Not enough gold! Keep clearing quests to earn more." });
    }

    await db.update(usersTable)
      .set({ goldBalance: sql`${usersTable.goldBalance} - ${item.cost}` })
      .where(eq(usersTable.id, user.id));

    await db.insert(transactionsTable).values({
      userId: user.id,
      amount: item.cost,
      type: "SPEND",
      description: `Purchased: ${item.name}`,
    });

    const [updated] = await db.select().from(usersTable).where(eq(usersTable.id, user.id));
    res.json({ success: true, newGoldBalance: updated.goldBalance, item });
  } catch {
    res.status(500).json({ message: "Purchase failed" });
  }
});

export default router;
