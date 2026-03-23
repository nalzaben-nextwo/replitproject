import React, { useState, useEffect } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Trash2, X } from "lucide-react";

interface ShopItem {
  id: number;
  name: string;
  description: string;
  cost: number;
  category: string;
  emoji: string;
}

const CATEGORY_ICONS: Record<string, string> = {
  AVATAR: "🎭", BORDER: "🖼️", PERK: "⚡", COSMETIC: "✨",
};

const CATEGORIES = ["AVATAR", "BORDER", "PERK", "COSMETIC"];

const EMOJI_SUGGESTIONS = ["🐉", "🎩", "✨", "🏖️", "☕", "⚔️", "🛡️", "🪄", "👑", "💎", "🌟", "🎯", "🦋", "🔮", "🎪", "📦"];

interface AddItemForm {
  name: string;
  description: string;
  emoji: string;
  cost: string;
  category: string;
}

const BLANK_FORM: AddItemForm = { name: "", description: "", emoji: "📦", cost: "", category: "OTHER" };

export function ShopPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";

  const [items, setItems] = useState<ShopItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [gold, setGold] = useState(user?.goldBalance ?? 0);
  const [purchasing, setPurchasing] = useState<number | null>(null);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [filter, setFilter] = useState("ALL");

  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState<AddItemForm>(BLANK_FORM);
  const [addError, setAddError] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);

  useEffect(() => { setGold(user?.goldBalance ?? 0); }, [user?.goldBalance]);

  function loadItems() {
    setLoading(true);
    fetch(`${import.meta.env.BASE_URL}api/shop/items`, { credentials: "include" })
      .then(r => r.json())
      .then(setItems)
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  useEffect(() => { loadItems(); }, []);

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 3000);
  }

  async function handleBuy(item: ShopItem) {
    if (purchasing) return;
    setPurchasing(item.id);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/shop/purchase/${item.id}`, {
        method: "POST", credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.message ?? "Purchase failed", false);
      } else {
        setGold(data.newGoldBalance);
        showToast(`Purchased ${item.name}! 🎉`, true);
      }
    } catch {
      showToast("Network error", false);
    } finally {
      setPurchasing(null);
    }
  }

  async function handleAdd() {
    setAddError("");
    const cost = parseInt(addForm.cost);
    if (!addForm.name.trim()) return setAddError("Name is required");
    if (!addForm.emoji.trim()) return setAddError("Emoji is required");
    if (isNaN(cost) || cost < 1) return setAddError("Price must be at least 1");

    setAdding(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/shop/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: addForm.name.trim(),
          description: addForm.description.trim(),
          emoji: addForm.emoji.trim(),
          cost,
          category: addForm.category,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAddError(data.message ?? "Failed to create item");
      } else {
        setAddForm(BLANK_FORM);
        setShowAddModal(false);
        loadItems();
        showToast(`"${data.name}" added to shop!`, true);
      }
    } catch {
      setAddError("Network error");
    } finally {
      setAdding(false);
    }
  }

  async function handleRemove(item: ShopItem) {
    if (!confirm(`Remove "${item.name}" from the shop?`)) return;
    setRemoving(item.id);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/shop/items/${item.id}`, {
        method: "DELETE", credentials: "include",
      });
      if (res.ok) {
        loadItems();
        showToast(`"${item.name}" removed`, true);
      } else {
        showToast("Failed to remove item", false);
      }
    } catch {
      showToast("Network error", false);
    } finally {
      setRemoving(null);
    }
  }

  const categories = ["ALL", ...Array.from(new Set(items.map(i => i.category)))];
  const filtered = filter === "ALL" ? items : items.filter(i => i.category === filter);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground">🛒 Loot Shop</h1>
          <p className="text-muted-foreground text-sm mt-1">Spend your gold on sweet rewards</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="gold-badge text-lg px-4 py-2">
            🪙 {gold.toLocaleString()} gold
          </div>
          {isAdmin && (
            <button
              onClick={() => { setAddForm(BLANK_FORM); setAddError(""); setShowAddModal(true); }}
              className="roblox-btn roblox-btn-green flex items-center gap-2"
            >
              <Plus size={16} /> Add Item
            </button>
          )}
        </div>
      </div>

      {isAdmin && (
        <div className="roblox-card p-3 border-amber-500/30 bg-amber-500/5">
          <p className="text-amber-400 text-xs font-bold flex items-center gap-2">
            🛡️ Admin Mode — You can add new items and remove existing ones from the shop.
          </p>
        </div>
      )}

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
          {isAdmin && <p className="text-sm mt-2">Click "Add Item" to add the first item to the shop.</p>}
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
                className="shop-item relative"
              >
                {isAdmin && (
                  <button
                    onClick={() => handleRemove(item)}
                    disabled={removing === item.id}
                    className="absolute top-2 right-2 z-10 w-6 h-6 rounded-full bg-black/60 border border-destructive/40 flex items-center justify-center text-destructive hover:bg-destructive/20 transition-colors"
                    title="Remove item"
                  >
                    {removing === item.id ? (
                      <span className="text-[8px]">...</span>
                    ) : (
                      <Trash2 size={11} />
                    )}
                  </button>
                )}

                <div className="shop-item-thumb" style={{
                  background: canAfford ? "linear-gradient(135deg, hsl(232 22% 16%), hsl(232 22% 12%))" : "hsl(232 22% 10%)",
                  borderColor: canAfford ? "hsl(38 95% 40% / 0.3)" : "hsl(var(--border))",
                }}>
                  <span className={canAfford ? "" : "grayscale opacity-50"}>{item.emoji}</span>
                </div>

                <div className="font-black text-sm text-foreground leading-tight mb-1">{item.name}</div>
                <div className="text-xs text-muted-foreground mb-3 leading-tight">{item.description}</div>
                <div className="text-[10px] text-muted-foreground/60 font-bold uppercase mb-2">
                  {CATEGORY_ICONS[item.category] ?? "📦"} {item.category}
                </div>

                <div className="w-full mt-auto space-y-2">
                  <div className={`gold-badge justify-center w-full ${!canAfford ? "opacity-50" : ""}`}>
                    🪙 {item.cost.toLocaleString()}
                  </div>
                  {!isAdmin && (
                    <button
                      onClick={() => canAfford && handleBuy(item)}
                      disabled={!canAfford || purchasing === item.id}
                      className={`roblox-btn w-full text-xs py-2 ${canAfford ? "roblox-btn-blue" : "roblox-btn-ghost opacity-50 cursor-not-allowed"}`}
                    >
                      {purchasing === item.id ? "..." : canAfford ? "🛒 Buy Now" : "💸 Need More Gold"}
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Add Item Modal */}
      <AnimatePresence>
        {showAddModal && (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          >
            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => setShowAddModal(false)} />
            <motion.div
              className="roblox-card w-full max-w-md z-10 overflow-hidden"
              initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }}
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-border">
                <h2 className="font-display text-lg font-black text-foreground">➕ Add Shop Item</h2>
                <button onClick={() => setShowAddModal(false)} className="text-muted-foreground hover:text-foreground transition-colors">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                {/* Emoji picker */}
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-2 block">Emoji Icon</label>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {EMOJI_SUGGESTIONS.map(e => (
                      <button
                        key={e}
                        onClick={() => setAddForm(f => ({ ...f, emoji: e }))}
                        className={`w-9 h-9 rounded-xl text-xl flex items-center justify-center transition-all border-2 ${
                          addForm.emoji === e ? "border-primary bg-primary/20 scale-110" : "border-border bg-card hover:border-primary/50"
                        }`}
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                  <input
                    className="rpg-input text-center text-xl"
                    placeholder="Or type any emoji…"
                    value={addForm.emoji}
                    onChange={e => setAddForm(f => ({ ...f, emoji: e.target.value }))}
                    maxLength={4}
                  />
                </div>

                {/* Name */}
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Item Name *</label>
                  <input
                    className="rpg-input"
                    placeholder="e.g. Dragon Wing Cape"
                    value={addForm.name}
                    onChange={e => setAddForm(f => ({ ...f, name: e.target.value }))}
                  />
                </div>

                {/* Description */}
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Description</label>
                  <input
                    className="rpg-input"
                    placeholder="A short description of the item"
                    value={addForm.description}
                    onChange={e => setAddForm(f => ({ ...f, description: e.target.value }))}
                  />
                </div>

                {/* Price + Category row */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Price (Gold) *</label>
                    <input
                      className="rpg-input"
                      type="number"
                      min={1}
                      placeholder="e.g. 500"
                      value={addForm.cost}
                      onChange={e => setAddForm(f => ({ ...f, cost: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Category</label>
                    <select
                      className="rpg-input"
                      value={addForm.category}
                      onChange={e => setAddForm(f => ({ ...f, category: e.target.value }))}
                    >
                      {CATEGORIES.map(c => (
                        <option key={c} value={c}>{CATEGORY_ICONS[c]} {c}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Preview */}
                <div className="roblox-card p-3 flex items-center gap-3 bg-card/50">
                  <div className="text-4xl">{addForm.emoji || "📦"}</div>
                  <div>
                    <div className="font-black text-sm text-foreground">{addForm.name || "Item Name"}</div>
                    <div className="text-xs text-muted-foreground">{addForm.description || "No description"}</div>
                    <div className="gold-badge mt-1 text-xs">🪙 {addForm.cost ? parseInt(addForm.cost).toLocaleString() : "0"}</div>
                  </div>
                </div>

                {addError && (
                  <p className="text-destructive text-sm font-bold">{addError}</p>
                )}

                <button
                  onClick={handleAdd}
                  disabled={adding}
                  className="roblox-btn roblox-btn-green w-full"
                >
                  {adding ? "Adding…" : "✅ Add to Shop"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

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
