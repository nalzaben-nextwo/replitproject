import React, { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/hooks/use-auth-context";
import { Plus, Trash2, Save, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import confetti from "canvas-confetti";

interface Prize {
  id: number;
  gold: number;
  label: string;
  rarity: string;
  color: string;
  text_color: string;
  is_active: boolean;
  sort_order: number;
}

const RARITY_COLORS: Record<string, { bg: string; text: string; badge: string }> = {
  common:    { bg: "#374151", text: "#9ca3af", badge: "bg-zinc-700 text-zinc-300" },
  uncommon:  { bg: "#166534", text: "#86efac", badge: "bg-emerald-900 text-emerald-300" },
  rare:      { bg: "#7c3aed", text: "#e9d5ff", badge: "bg-violet-900 text-violet-300" },
  legendary: { bg: "#b45309", text: "#fcd34d", badge: "bg-amber-900 text-amber-300" },
};

// ── Wheel SVG ─────────────────────────────────────────────────────────────────
function SpinWheel({ segments, rotation }: { segments: Prize[]; rotation: number }) {
  const n = segments.length;
  if (n === 0) return null;
  const segAngle = 360 / n;
  return (
    <svg viewBox="0 0 200 200" width="280" height="280">
      {segments.map((seg, i) => {
        const startAngle = (i * segAngle - 90) * (Math.PI / 180);
        const endAngle   = ((i + 1) * segAngle - 90) * (Math.PI / 180);
        const x1 = 100 + 95 * Math.cos(startAngle);
        const y1 = 100 + 95 * Math.sin(startAngle);
        const x2 = 100 + 95 * Math.cos(endAngle);
        const y2 = 100 + 95 * Math.sin(endAngle);
        const textAngle = (i * segAngle + segAngle / 2 - 90) * (Math.PI / 180);
        const tx = 100 + 65 * Math.cos(textAngle);
        const ty = 100 + 65 * Math.sin(textAngle);
        const rotDeg = i * segAngle + segAngle / 2;
        const shortLabel = seg.gold >= 1000 ? `${Math.round(seg.gold / 1000)}k 🪙` : `${seg.gold} 🪙`;
        return (
          <g key={seg.id}>
            <path
              d={`M100,100 L${x1},${y1} A95,95 0 0,1 ${x2},${y2} Z`}
              fill={seg.color}
              stroke="rgba(0,0,0,0.35)"
              strokeWidth="1.2"
            />
            <text
              x={tx} y={ty - 4}
              textAnchor="middle" dominantBaseline="middle"
              transform={`rotate(${rotDeg},${tx},${ty})`}
              fill={seg.text_color} fontSize="8.5" fontWeight="900" fontFamily="Nunito, sans-serif"
            >
              {shortLabel}
            </text>
            <text
              x={tx} y={ty + 6}
              textAnchor="middle" dominantBaseline="middle"
              transform={`rotate(${rotDeg},${tx},${ty})`}
              fill={seg.text_color} fontSize="6" fontWeight="700" fontFamily="Nunito, sans-serif"
              opacity="0.8"
            >
              {seg.label.length > 12 ? seg.label.slice(0, 11) + "…" : seg.label}
            </text>
          </g>
        );
      })}
      <circle cx="100" cy="100" r="13" fill="#0f172a" stroke="rgba(255,255,255,0.2)" strokeWidth="2" />
      <text x="100" y="100" textAnchor="middle" dominantBaseline="middle" fontSize="11" fill="white">⚡</text>
    </svg>
  );
}

// ── Admin Prize Editor ────────────────────────────────────────────────────────
function PrizeEditor({ onRefresh }: { onRefresh: () => void }) {
  const base = import.meta.env.BASE_URL;
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [edits, setEdits] = useState<Record<number, Partial<Prize>>>({});
  const [saving, setSaving] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`${base}api/spin/prizes/all`, { credentials: "include" });
    if (res.ok) setPrizes(await res.json());
  }, [base]);

  useEffect(() => { load(); }, [load]);

  function setEdit(id: number, field: keyof Prize, value: string | number | boolean) {
    setEdits(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  }

  async function save(id: number) {
    setSaving(id);
    try {
      const patch = edits[id] ?? {};
      const body: Record<string, unknown> = { ...patch };
      if (body.gold !== undefined) body.gold = Number(body.gold);
      await fetch(`${base}api/spin/prizes/${id}`, {
        method: "PUT", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setEdits(prev => { const n = { ...prev }; delete n[id]; return n; });
      await load();
      onRefresh();
    } finally { setSaving(null); }
  }

  async function del(id: number) {
    if (!confirm("Delete this prize?")) return;
    setDeleting(id);
    try {
      await fetch(`${base}api/spin/prizes/${id}`, { method: "DELETE", credentials: "include" });
      await load();
      onRefresh();
    } finally { setDeleting(null); }
  }

  async function addPrize() {
    setAdding(true);
    try {
      await fetch(`${base}api/spin/prizes`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gold: 50, label: "New Prize", rarity: "common", color: "#374151", text_color: "#9ca3af" }),
      });
      await load();
      onRefresh();
    } finally { setAdding(false); }
  }

  function applyRarityColors(id: number, rarity: string) {
    const def = RARITY_COLORS[rarity] ?? RARITY_COLORS.common;
    setEdits(prev => ({
      ...prev,
      [id]: { ...prev[id], rarity, color: def.bg, text_color: def.text },
    }));
  }

  return (
    <div className="roblox-card overflow-hidden">
      <div className="px-5 py-3 border-b border-border flex items-center justify-between">
        <div>
          <h2 className="text-base font-black text-foreground">🎰 Prize Editor</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Edit gold amounts, labels, and rarities. Changes apply to the spin wheel immediately.</p>
        </div>
        <button onClick={addPrize} disabled={adding}
          className="roblox-btn roblox-btn-primary flex items-center gap-1.5 text-xs px-3 py-2">
          <Plus size={13} /> Add Prize
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-white/3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              <th className="px-4 py-3 text-left">Active</th>
              <th className="px-4 py-3 text-left">Gold 🪙</th>
              <th className="px-4 py-3 text-left">Label</th>
              <th className="px-4 py-3 text-left">Rarity</th>
              <th className="px-4 py-3 text-left">Wheel Color</th>
              <th className="px-4 py-3 text-left">Text Color</th>
              <th className="px-4 py-3 text-left">Order</th>
              <th className="px-4 py-3 text-left">Actions</th>
            </tr>
          </thead>
          <tbody>
            {prizes.map((prize) => {
              const e = edits[prize.id] ?? {};
              const isDirty = Object.keys(e).length > 0;
              const rarity = (e.rarity ?? prize.rarity) as string;
              const rarityMeta = RARITY_COLORS[rarity] ?? RARITY_COLORS.common;
              return (
                <tr key={prize.id} className={cn("border-b border-border transition-colors", isDirty ? "bg-primary/5" : "hover:bg-white/2")}>
                  <td className="px-4 py-2.5">
                    <input type="checkbox"
                      checked={e.is_active !== undefined ? Boolean(e.is_active) : prize.is_active}
                      onChange={ev => setEdit(prize.id, "is_active", ev.target.checked)}
                      className="w-4 h-4 accent-primary cursor-pointer"
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <input type="number" min={0} max={9999}
                      value={e.gold !== undefined ? String(e.gold) : String(prize.gold)}
                      onChange={ev => setEdit(prize.id, "gold", Number(ev.target.value))}
                      className="rpg-input w-20 text-sm text-amber-400 font-black"
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <input type="text" maxLength={30}
                      value={e.label !== undefined ? String(e.label) : prize.label}
                      onChange={ev => setEdit(prize.id, "label", ev.target.value)}
                      className="rpg-input w-36 text-sm"
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <select
                      value={rarity}
                      onChange={ev => applyRarityColors(prize.id, ev.target.value)}
                      className="rpg-input w-28 text-xs"
                    >
                      <option value="common">Common</option>
                      <option value="uncommon">Uncommon</option>
                      <option value="rare">Rare</option>
                      <option value="legendary">Legendary</option>
                    </select>
                    <span className={cn("ml-2 text-[9px] font-black px-1.5 py-0.5 rounded-full", rarityMeta.badge)}>
                      {rarity}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <input type="color"
                        value={e.color !== undefined ? String(e.color) : prize.color}
                        onChange={ev => setEdit(prize.id, "color", ev.target.value)}
                        className="w-8 h-7 rounded cursor-pointer border border-border bg-transparent"
                      />
                      <span className="text-xs text-muted-foreground font-mono">
                        {e.color ?? prize.color}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <input type="color"
                        value={e.text_color !== undefined ? String(e.text_color) : prize.text_color}
                        onChange={ev => setEdit(prize.id, "text_color", ev.target.value)}
                        className="w-8 h-7 rounded cursor-pointer border border-border bg-transparent"
                      />
                      <span className="text-xs text-muted-foreground font-mono">
                        {e.text_color ?? prize.text_color}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <input type="number" min={1} max={99}
                      value={e.sort_order !== undefined ? String(e.sort_order) : String(prize.sort_order)}
                      onChange={ev => setEdit(prize.id, "sort_order", Number(ev.target.value))}
                      className="rpg-input w-16 text-sm"
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => save(prize.id)}
                        disabled={!isDirty || saving === prize.id}
                        className={cn("flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg font-bold transition-colors",
                          isDirty
                            ? "bg-primary/20 text-primary hover:bg-primary/30 border border-primary/30"
                            : "opacity-30 cursor-not-allowed text-muted-foreground bg-white/5 border border-border"
                        )}
                      >
                        <Save size={11} /> {saving === prize.id ? "…" : "Save"}
                      </button>
                      {isDirty && (
                        <button onClick={() => setEdits(prev => { const n = { ...prev }; delete n[prize.id]; return n; })}
                          className="text-muted-foreground hover:text-foreground p-1.5 rounded-lg hover:bg-white/5 transition-colors">
                          <RotateCcw size={11} />
                        </button>
                      )}
                      <button onClick={() => del(prize.id)} disabled={deleting === prize.id}
                        className="text-red-400 hover:text-red-300 p-1.5 rounded-lg hover:bg-red-500/10 transition-colors">
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="px-5 py-3 border-t border-border">
        <p className="text-xs text-muted-foreground">
          💡 <strong>Rarity</strong> auto-fills wheel colors but you can override them manually. Inactive prizes are hidden from the wheel. <strong>Order</strong> controls wheel segment positions.
        </p>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export function SpinPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const base = import.meta.env.BASE_URL;

  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [rotation, setRotation] = useState(0);
  const rotRef = useRef(0);
  const [spinning, setSpinning] = useState(false);
  const [alreadySpun, setAlreadySpun] = useState(false);
  const [checking, setChecking] = useState(true);
  const [result, setResult] = useState<{ gold: number; label: string; rarity: string } | null>(null);
  const [gold, setGold] = useState(user?.goldBalance ?? 0);

  const loadPrizes = useCallback(async () => {
    const res = await fetch(`${base}api/spin/prizes`, { credentials: "include" });
    if (res.ok) setPrizes(await res.json());
  }, [base]);

  useEffect(() => {
    loadPrizes();
    setChecking(true);
    fetch(`${base}api/spin/status`, { credentials: "include" })
      .then(r => r.json())
      .then(d => setAlreadySpun(!d.canSpin))
      .finally(() => setChecking(false));
  }, [base, loadPrizes]);

  async function handleSpin() {
    if (spinning || alreadySpun || prizes.length === 0) return;
    setSpinning(true);
    setResult(null);

    const extraSpins = 5 + Math.floor(Math.random() * 3);
    const targetAngle = Math.floor(Math.random() * 360);
    const total = extraSpins * 360 + targetAngle;
    const final = rotRef.current + total;
    rotRef.current = final;
    setRotation(final);

    await new Promise(r => setTimeout(r, 4200));

    try {
      const res = await fetch(`${base}api/spin`, { method: "POST", credentials: "include" });
      const data = await res.json();
      if (!res.ok) {
        setAlreadySpun(data.alreadySpun ?? false);
      } else {
        setResult(data);
        setGold(data.newGoldBalance);
        setAlreadySpun(true);
        if (data.rarity === "legendary") {
          confetti({ particleCount: 250, spread: 140, origin: { y: 0.4 } });
        } else if (data.rarity === "rare") {
          confetti({ particleCount: 120, spread: 90, origin: { y: 0.4 } });
        } else {
          confetti({ particleCount: 50, spread: 65, origin: { y: 0.4 } });
        }
      }
    } catch { /* silent */ }
    setSpinning(false);
  }

  const rarityGlow: Record<string, string> = {
    legendary: "0 0 40px #fcd34d88",
    rare: "0 0 30px #7c3aed66",
    uncommon: "0 0 20px #16a34a44",
    common: "none",
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-4xl text-foreground">🎰 Daily Spin Wheel</h1>
        <p className="text-muted-foreground text-sm mt-1">Spin once per day to win gold coins.</p>
      </div>

      {/* Spin area */}
      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Wheel card */}
        <div className="roblox-card p-8 flex flex-col items-center gap-6 flex-shrink-0 w-full lg:w-auto">
          {/* Gold display */}
          <div className="flex items-center gap-2 text-amber-400 font-black text-lg">
            <span>🪙</span>
            <span>{gold.toLocaleString()} Gold</span>
          </div>

          {/* Wheel with pointer */}
          <div className="relative">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-3 z-20 text-3xl drop-shadow-xl select-none">▼</div>
            <motion.div
              animate={{ rotate: rotation }}
              transition={{ duration: 4, ease: [0.2, 0.8, 0.3, 1] }}
              style={{ filter: result ? `drop-shadow(${rarityGlow[result.rarity] ?? "none"})` : undefined }}
            >
              {prizes.length > 0
                ? <SpinWheel segments={prizes} rotation={rotation} />
                : <div className="w-[280px] h-[280px] rounded-full bg-white/5 border border-border flex items-center justify-center text-muted-foreground text-sm">Loading…</div>
              }
            </motion.div>
          </div>

          {/* Result */}
          <AnimatePresence>
            {result && (
              <motion.div className="text-center" initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 300, damping: 20 }}>
                <div className="text-5xl mb-2">🎉</div>
                <div className="text-3xl font-black text-amber-400">+{result.gold} Gold!</div>
                <div className="text-sm text-muted-foreground mt-1">{result.label}</div>
              </motion.div>
            )}
          </AnimatePresence>

          {alreadySpun && !spinning && !result && (
            <div className="text-center">
              <div className="text-4xl mb-2">⏰</div>
              <p className="font-black text-muted-foreground">Already spun today!</p>
              <p className="text-xs text-muted-foreground mt-1">Come back tomorrow for more gold.</p>
            </div>
          )}

          {checking ? (
            <div className="text-sm text-muted-foreground">Checking…</div>
          ) : (
            <button
              onClick={handleSpin}
              disabled={spinning || alreadySpun}
              className={cn("roblox-btn w-full py-3.5 text-base", alreadySpun ? "roblox-btn-ghost opacity-60 cursor-not-allowed" : "roblox-btn-gold")}
            >
              {spinning ? "⚡ Spinning…" : alreadySpun ? "⏰ Come Back Tomorrow" : "🎰 SPIN!"}
            </button>
          )}
        </div>

        {/* Prize list */}
        <div className="flex-1 w-full">
          <h2 className="text-lg font-black text-foreground mb-3">🏆 Possible Prizes</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {prizes.map((prize) => {
              const meta = RARITY_COLORS[prize.rarity] ?? RARITY_COLORS.common;
              return (
                <div key={prize.id} className="roblox-card px-4 py-3 flex items-center gap-3"
                  style={{ borderColor: prize.color + "55" }}>
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-black shrink-0"
                    style={{ backgroundColor: prize.color + "33", color: prize.text_color }}>
                    🪙
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-black text-foreground text-sm">{prize.gold.toLocaleString()} Gold</div>
                    <div className="text-xs text-muted-foreground truncate">{prize.label}</div>
                  </div>
                  <span className={cn("text-[9px] font-black px-1.5 py-0.5 rounded-full shrink-0", meta.badge)}>
                    {prize.rarity}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Admin Prize Editor */}
      {isAdmin && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-border" />
            <span className="text-xs font-black uppercase tracking-widest text-muted-foreground px-3">⚙️ Admin — Prize Configuration</span>
            <div className="h-px flex-1 bg-border" />
          </div>
          <PrizeEditor onRefresh={loadPrizes} />
        </div>
      )}
    </div>
  );
}
