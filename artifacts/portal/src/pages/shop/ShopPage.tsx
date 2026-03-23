import React, { useState, useEffect } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";

interface ShopItem {
  id: number;
  name: string;
  description: string;
  cost: number;
  category: string;
  emoji: string;
}

const CATEGORY_ICONS: Record<string, string> = {
  AVATAR: "🎭", COSMETIC: "✨", BOOST: "⚡", TITLE: "🏷️", OTHER: "📦",
};

export function ShopPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<ShopItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [gold, setGold] = useState(user?.goldBalance ?? 0);
  const [purchasing, setPurchasing] = useState<number | null>(null);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [filter, setFilter] = useState("ALL");

  useEffect(() => {
    setGold(user?.goldBalance ?? 0);
  }, [user?.goldBalance]);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}api/shop/items`, { credentials: "include" })
      .then(r => r.json())
      .then(setItems)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function handleBuy(item: ShopItem) {
    if (purchasing) return;
    setPurchasing(item.id);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/shop/purchase/${item.id}`, {
        method: "POST", credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        setToast({ msg: data.message ?? "Purchase failed", ok: false });
      } else {
        setGold(data.newGoldBalance);
        setToast({ msg: `Purchased ${item.name}! 🎉`, ok: true });
      }
    } catch {
      setToast({ msg: "Network error", ok: false });
    } finally {
      setPurchasing(null);
      setTimeout(() => setToast(null), 3000);
    }
  }

  const categories = ["ALL", ...Array.from(new Set(items.map(i => i.category)))];
  const filtered = filter === "ALL" ? items : items.filter(i => i.category === filter);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-4xl text-foreground">🛒 Loot Shop</h1>
          <p className="text-muted-foreground text-sm mt-1">Spend your gold on sweet rewards</p>
        </div>
        <div className="gold-badge text-lg px-4 py-2">
          🪙 {gold.toLocaleString()} gold
        </div>
      </div>

      {/* Category filter */}
      <div className="flex gap-2 flex-wrap">
        {categories.map(cat => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            className={`roblox-btn text-sm py-1.5 px-4 ${filter === cat ? "roblox-btn-blue" : "roblox-btn-ghost"}`}
          >
            {cat === "ALL" ? "🗂️ All" : `${CATEGORY_ICONS[cat] ?? "📦"} ${cat}`}
          </button>
        ))}
      </div>

      {/* Items grid */}
      {loading ? (
        <div className="flex justify-center py-20">
          <div className="text-4xl animate-bounce">🛒</div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 text-muted-foreground">
          <div className="text-5xl mb-3">📦</div>
          <p className="font-bold">No items available</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {filtered.map((item, i) => {
            const canAfford = gold >= item.cost;
            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                className="shop-item"
              >
                <div className="shop-item-thumb" style={{
                  background: canAfford ? "linear-gradient(135deg, hsl(232 22% 16%), hsl(232 22% 12%))" : "hsl(232 22% 10%)",
                  borderColor: canAfford ? "hsl(38 95% 40% / 0.3)" : "hsl(var(--border))",
                }}>
                  <span className={canAfford ? "" : "grayscale opacity-50"}>{item.emoji}</span>
                </div>

                <div className="font-black text-sm text-foreground leading-tight mb-1">{item.name}</div>
                <div className="text-xs text-muted-foreground mb-3 leading-tight">{item.description}</div>

                <div className="w-full mt-auto space-y-2">
                  <div className={`gold-badge justify-center w-full ${!canAfford ? "opacity-50" : ""}`}>
                    🪙 {item.cost.toLocaleString()}
                  </div>
                  <button
                    onClick={() => canAfford && handleBuy(item)}
                    disabled={!canAfford || purchasing === item.id}
                    className={`roblox-btn w-full text-xs py-2 ${canAfford ? "roblox-btn-blue" : "roblox-btn-ghost opacity-50 cursor-not-allowed"}`}
                  >
                    {purchasing === item.id ? "..." : canAfford ? "🛒 Buy Now" : "💸 Need More Gold"}
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            className={`fixed bottom-6 left-1/2 -translate-x-1/2 px-6 py-3 rounded-2xl font-bold text-sm shadow-xl z-50 ${
              toast.ok ? "bg-emerald-600 text-white" : "bg-destructive text-white"
            }`}
          >
            {toast.msg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
