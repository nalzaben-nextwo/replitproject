import { pgTable, serial, text, timestamp, integer, pgEnum, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const shopItemCategoryEnum = pgEnum("shop_item_category", ["AVATAR", "BORDER", "PERK", "COSMETIC"]);

export const shopItemsTable = pgTable("shop_items", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  cost: integer("cost").notNull(),
  category: shopItemCategoryEnum("category").notNull(),
  emoji: text("emoji").notNull().default("🎁"),
  isAvailable: boolean("is_available").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertShopItemSchema = createInsertSchema(shopItemsTable).omit({ id: true, createdAt: true });
export type InsertShopItem = z.infer<typeof insertShopItemSchema>;
export type ShopItem = typeof shopItemsTable.$inferSelect;
