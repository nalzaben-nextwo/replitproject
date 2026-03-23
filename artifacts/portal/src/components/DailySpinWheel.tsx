import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import confetti from "canvas-confetti";

const SEGMENTS = [
  { gold: 25,  label: "25 🪙",   color: "#374151", text: "#9ca3af" },
  { gold: 150, label: "150 🪙",  color: "#7c3aed", text: "#e9d5ff" },
  { gold: 50,  label: "50 🪙",   color: "#1d4ed8", text: "#bfdbfe" },
  { gold: 300, label: "JACKPOT", color: "#b45309", text: "#fcd34d" },
  { gold: 75,  label: "75 🪙",   color: "#166534", text: "#86efac" },
  { gold: 10,  label: "10 🪙",   color: "#374151", text: "#9ca3af" },
  { gold: 100, label: "100 🪙",  color: "#0f766e", text: "#99f6e4" },
  { gold: 200, label: "200 🪙",  color: "#9d174d", text: "#fbcfe8" },
];

const SEG_ANGLE = 360 / SEGMENTS.length;

interface Props {
  open: boolean;
  onClose: () => void;
  onGoldEarned: (amount: number) => void;
}

export function DailySpinWheel({ open, onClose, onGoldEarned }: Props) {
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [result, setResult] = useState<{ gold: number; label: string; rarity: string } | null>(null);
  const [alreadySpun, setAlreadySpun] = useState(false);
  const [checking, setChecking] = useState(false);
  const rotRef = useRef(rotation);
  rotRef.current = rotation;

  useEffect(() => {
    if (!open) { setResult(null); return; }
    setChecking(true);
    fetch(`${import.meta.env.BASE_URL}api/spin/status`, { credentials: "include" })
      .then(r => r.json())
      .then(d => { setAlreadySpun(!d.canSpin); })
      .catch(() => {})
      .finally(() => setChecking(false));
  }, [open]);

  async function handleSpin() {
    if (spinning || alreadySpun) return;
    setSpinning(true);
    setResult(null);

    const extraSpins = 5 + Math.floor(Math.random() * 3);
    const targetAngle = Math.floor(Math.random() * 360);
    const total = extraSpins * 360 + targetAngle;
    const final = rotRef.current + total;
    setRotation(final);

    try {
      await new Promise(r => setTimeout(r, 4200));
      const res = await fetch(`${import.meta.env.BASE_URL}api/spin`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        setAlreadySpun(data.alreadySpun ?? false);
      } else {
        setResult(data);
        onGoldEarned(data.gold);
        setAlreadySpun(true);
        if (data.rarity === "legendary") {
          confetti({ particleCount: 200, spread: 120, origin: { y: 0.5 } });
        } else if (data.rarity === "rare") {
          confetti({ particleCount: 100, spread: 80, origin: { y: 0.5 } });
        } else {
          confetti({ particleCount: 40, spread: 60, origin: { y: 0.5 } });
        }
      }
    } catch { /* silent */ }
    setSpinning(false);
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        >
          <div className="absolute inset-0 bg-black/85 backdrop-blur-md" onClick={!spinning ? onClose : undefined} />
          <motion.div
            className="relative w-full max-w-sm bg-card border border-border rounded-3xl overflow-hidden shadow-2xl"
            initial={{ scale: 0.8, y: 40 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.8 }}
            transition={{ type: "spring", stiffness: 280, damping: 22 }}
          >
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h2 className="text-xl text-foreground">🎰 Daily Spin Wheel</h2>
              {!spinning && <button onClick={onClose} className="text-muted-foreground hover:text-foreground w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/5 transition-colors">✕</button>}
            </div>

            <div className="p-6 flex flex-col items-center gap-5">
              {/* Wheel */}
              <div className="relative">
                {/* Pointer */}
                <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-2 z-20 text-2xl drop-shadow-lg">▼</div>

                <motion.div
                  className="relative"
                  style={{ width: 220, height: 220 }}
                  animate={{ rotate: rotation }}
                  transition={{ duration: 4, ease: [0.2, 0.8, 0.3, 1] }}
                >
                  <svg viewBox="0 0 200 200" width="220" height="220">
                    {SEGMENTS.map((seg, i) => {
                      const startAngle = (i * SEG_ANGLE - 90) * (Math.PI / 180);
                      const endAngle = ((i + 1) * SEG_ANGLE - 90) * (Math.PI / 180);
                      const x1 = 100 + 95 * Math.cos(startAngle);
                      const y1 = 100 + 95 * Math.sin(startAngle);
                      const x2 = 100 + 95 * Math.cos(endAngle);
                      const y2 = 100 + 95 * Math.sin(endAngle);
                      const textAngle = (i * SEG_ANGLE + SEG_ANGLE / 2 - 90) * (Math.PI / 180);
                      const tx = 100 + 65 * Math.cos(textAngle);
                      const ty = 100 + 65 * Math.sin(textAngle);
                      const rotDeg = i * SEG_ANGLE + SEG_ANGLE / 2;
                      return (
                        <g key={i}>
                          <path
                            d={`M100,100 L${x1},${y1} A95,95 0 0,1 ${x2},${y2} Z`}
                            fill={seg.color}
                            stroke="rgba(0,0,0,0.3)"
                            strokeWidth="1"
                          />
                          <text
                            x={tx} y={ty}
                            textAnchor="middle"
                            dominantBaseline="middle"
                            transform={`rotate(${rotDeg},${tx},${ty})`}
                            fill={seg.text}
                            fontSize="9"
                            fontWeight="900"
                            fontFamily="Nunito, sans-serif"
                          >
                            {seg.label}
                          </text>
                        </g>
                      );
                    })}
                    <circle cx="100" cy="100" r="12" fill="#0f172a" stroke="rgba(255,255,255,0.2)" strokeWidth="2" />
                    <text x="100" y="100" textAnchor="middle" dominantBaseline="middle" fontSize="10" fill="white">⚡</text>
                  </svg>
                </motion.div>
              </div>

              {/* Result */}
              <AnimatePresence>
                {result && (
                  <motion.div
                    className="text-center"
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: "spring", stiffness: 300, damping: 20 }}
                  >
                    <div className="text-4xl mb-1">🎉</div>
                    <div className="text-2xl font-black text-amber-400">+{result.gold} Gold!</div>
                    <div className="text-sm text-muted-foreground mt-0.5">{result.label}</div>
                  </motion.div>
                )}
              </AnimatePresence>

              {alreadySpun && !spinning && !result && (
                <div className="text-center">
                  <div className="text-3xl mb-1">⏰</div>
                  <p className="text-sm font-bold text-muted-foreground">Already spun today!</p>
                  <p className="text-xs text-muted-foreground">Come back tomorrow for more gold.</p>
                </div>
              )}

              {checking ? (
                <div className="text-sm text-muted-foreground">Checking...</div>
              ) : (
                <button
                  onClick={handleSpin}
                  disabled={spinning || alreadySpun}
                  className={`roblox-btn w-full py-3 text-base ${alreadySpun ? "roblox-btn-ghost opacity-60 cursor-not-allowed" : "roblox-btn-gold"}`}
                >
                  {spinning ? "Spinning..." : alreadySpun ? "⏰ Come Back Tomorrow" : "🎰 SPIN!"}
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
