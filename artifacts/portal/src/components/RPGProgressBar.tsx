import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import confetti from "canvas-confetti";
import { cn } from "@/lib/utils";

interface RPGProgressBarProps {
  current: number;
  target: number;
  type?: "health" | "mana" | "xp";
  label?: string;
  showConfettiOnComplete?: boolean;
}

export function RPGProgressBar({
  current,
  target,
  type = "xp",
  label,
  showConfettiOnComplete = true
}: RPGProgressBarProps) {
  const [prevPercent, setPrevPercent] = useState(0);
  const percent = Math.min(100, Math.max(0, (current / target) * 100)) || 0;
  const isComplete = percent >= 100;

  useEffect(() => {
    if (isComplete && prevPercent < 100 && showConfettiOnComplete) {
      // Fire confetti!
      const end = Date.now() + 2 * 1000;
      const colors = ['#00e5ff', '#ff0055', '#ffd700'];

      (function frame() {
        confetti({
          particleCount: 5,
          angle: 60,
          spread: 55,
          origin: { x: 0 },
          colors: colors
        });
        confetti({
          particleCount: 5,
          angle: 120,
          spread: 55,
          origin: { x: 1 },
          colors: colors
        });

        if (Date.now() < end) {
          requestAnimationFrame(frame);
        }
      }());
    }
    setPrevPercent(percent);
  }, [percent, isComplete, prevPercent, showConfettiOnComplete]);

  const typeClass = type === "health" ? "health-bar" : type === "mana" ? "mana-bar" : "xp-bar";
  const glowColor = type === "health" ? "text-secondary" : type === "mana" ? "text-primary" : "text-accent";

  return (
    <div className="w-full space-y-2">
      <div className="flex justify-between items-end">
        {label && <span className="font-display font-bold text-sm tracking-widest text-foreground/80">{label}</span>}
        <div className="flex items-center gap-2">
          <AnimatePresence>
            {isComplete && (
              <motion.span 
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className={cn("font-display font-bold text-xs uppercase tracking-widest px-2 py-0.5 rounded-full border shadow-[0_0_10px_rgba(0,0,0,0.5)]", 
                  type === "health" ? "border-secondary/50 text-secondary bg-secondary/10" : 
                  type === "mana" ? "border-primary/50 text-primary bg-primary/10" : 
                  "border-accent/50 text-accent bg-accent/10"
                )}
              >
                Max Level
              </motion.span>
            )}
          </AnimatePresence>
          <span className={cn("font-mono text-sm font-bold", glowColor)}>
            {current} / {target}
          </span>
        </div>
      </div>
      
      <div className="bar-container h-6 p-0.5">
        <motion.div 
          className={cn("bar-fill rounded-full", typeClass)}
          initial={{ width: 0 }}
          animate={{ width: `${percent}%` }}
          transition={{ duration: 1, ease: "easeOut" }}
        />
        
        {/* Notches for visual texture */}
        <div className="absolute inset-0 flex justify-between pointer-events-none px-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="w-[1px] h-full bg-black/40 shadow-[1px_0_0_rgba(255,255,255,0.1)]" />
          ))}
        </div>
      </div>
    </div>
  );
}
