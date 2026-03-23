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

const VALID_CATEGORIES = ["AVATAR", "BORDER", "PERK", "COSMETIC"] as const;
type ShopCategory = typeof VALID_CATEGORIES[number];

router.post("/shop/items", requireAuth, async (req, res) => {
  const user = req.user!;
  if (user.role !== "SUPER_ADMIN") {
    return void res.status(403).json({ message: "Admin only" });
  }
  const { name, description, emoji, cost, category } = req.body as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim()) {
    return void res.status(400).json({ message: "Item name is required" });
  }
  if (typeof emoji !== "string" || !emoji.trim()) {
    return void res.status(400).json({ message: "Emoji is required" });
  }
  const costNum = typeof cost === "number" ? cost : parseInt(String(cost));
  if (isNaN(costNum) || costNum < 1) {
    return void res.status(400).json({ message: "Price must be at least 1 gold" });
  }
  const cat: ShopCategory = typeof category === "string" && (VALID_CATEGORIES as readonly string[]).includes(category)
    ? (category as ShopCategory)
    : "COSMETIC";
  try {
    const [item] = await db.insert(shopItemsTable).values({
      name: name.trim(),
      description: typeof description === "string" ? description.trim() : "",
      emoji: emoji.trim(),
      cost: costNum,
      category: cat,
      isAvailable: true,
    }).returning();
    res.status(201).json(item);
  } catch {
    res.status(500).json({ message: "Failed to create item" });
  }
});

router.delete("/shop/items/:itemId", requireAuth, async (req, res) => {
  const user = req.user!;
  if (user.role !== "SUPER_ADMIN") {
    return void res.status(403).json({ message: "Admin only" });
  }
  const itemId = parseInt(String(req.params.itemId));
  try {
    await db.update(shopItemsTable)
      .set({ isAvailable: false })
      .where(eq(shopItemsTable.id, itemId));
    res.json({ success: true });
  } catch {
    res.status(500).json({ message: "Failed to remove item" });
  }
});

export default router;
