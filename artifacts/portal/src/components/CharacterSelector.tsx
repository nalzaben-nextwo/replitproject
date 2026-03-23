import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/hooks/use-auth-context";
import { cn } from "@/lib/utils";

const AVATARS = ["🧙", "🦸", "🥷", "🧑‍🚀", "🧑‍💻", "🦊", "🐉", "🦄", "🤖", "🧜"];
const CHARACTER_NAMES: Record<string, string> = {
  "🧙": "Wizard", "🦸": "Hero", "🥷": "Ninja", "🧑‍🚀": "Astronaut",
  "🧑‍💻": "Hacker", "🦊": "Fox Spirit", "🐉": "Dragon Knight",
  "🦄": "Unicorn", "🤖": "Robo", "🧜": "Siren",
};
const CHARACTER_DESC: Record<string, string> = {
  "🧙": "Master of Spells", "🦸": "Guild Protector", "🥷": "Shadow Operative",
  "🧑‍🚀": "Cosmic Explorer", "🧑‍💻": "Code Wizard", "🦊": "Cunning Trickster",
  "🐉": "Fire Breather", "🦄": "The Legendary One", "🤖": "Digital Entity", "🧜": "Deep Sea Oracle",
};

const SKINS = [
  { key: "shadow", label: "Shadow",  accent: "#7b8dd8", grad: "from-[#1a1a2e] via-[#16213e] to-[#0f3460]" },
  { key: "fire",   label: "Fire",    accent: "#f97316", grad: "from-[#7f1d1d] via-[#dc2626] to-[#f97316]" },
  { key: "ice",    label: "Ice",     accent: "#7dd3fc", grad: "from-[#1e3a5f] via-[#0ea5e9] to-[#7dd3fc]" },
  { key: "nature", label: "Nature",  accent: "#4ade80", grad: "from-[#14532d] via-[#16a34a] to-[#4ade80]" },
  { key: "gold",   label: "Gold",    accent: "#fcd34d", grad: "from-[#78350f] via-[#d97706] to-[#fcd34d]" },
  { key: "royal",  label: "Royal",   accent: "#c084fc", grad: "from-[#3b0764] via-[#7c3aed] to-[#c084fc]" },
  { key: "storm",  label: "Storm",   accent: "#93c5fd", grad: "from-[#0c4a6e] via-[#2563eb] to-[#93c5fd]" },
  { key: "void",   label: "Void",    accent: "#94a3b8", grad: "from-[#0f172a] via-[#1e293b] to-[#334155]" },
];

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: (emoji: string, style: string) => void;
}

export function CharacterSelector({ open, onClose, onSaved }: Props) {
  const { user } = useAuth();
  const [selectedAvatar, setSelectedAvatar] = useState(user?.avatarEmoji ?? "🧙‍♂️");
  const [selectedSkin, setSelectedSkin] = useState((user as unknown as { avatarStyle?: string })?.avatarStyle ?? "shadow");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const currentSkin = SKINS.find(s => s.key === selectedSkin) ?? SKINS[0];

  async function handleSave() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/users/me/profile`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ avatarEmoji: selectedAvatar, avatarStyle: selectedSkin }),
      });
      if (!res.ok) throw new Error("Save failed");
      onSaved(selectedAvatar, selectedSkin);
      onClose();
    } catch {
      setError("Could not save — try again");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            className="relative w-full max-w-lg bg-card border border-border rounded-3xl overflow-hidden shadow-2xl"
            initial={{ scale: 0.85, y: 40 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.85, y: 40 }}
            transition={{ type: "spring", stiffness: 300, damping: 24 }}
          >
            {/* Header */}
            <div className="relative p-6 pb-4 border-b border-border">
              <button onClick={onClose} className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors">✕</button>
              <h2 className="text-2xl text-foreground">🎮 Choose Your Character</h2>
              <p className="text-sm text-muted-foreground mt-0.5">Select your class and skin theme</p>
            </div>

            <div className="p-6 space-y-6">
              {/* Live preview */}
              <div className="flex items-center gap-5">
                <div className={cn(
                  "relative w-24 h-24 rounded-2xl border-2 flex items-center justify-center text-5xl shrink-0 bg-gradient-to-br shadow-2xl transition-all duration-500",
                  currentSkin.grad
                )}
                  style={{ borderColor: currentSkin.accent, boxShadow: `0 0 24px ${currentSkin.accent}55` }}
                >
                  <span className="animate-float">{selectedAvatar}</span>
                  <div className="absolute -bottom-2 -right-2 bg-amber-500 text-black text-[10px] font-black px-2 py-0.5 rounded-full border-2 border-card">
                    LVL {user?.level ?? 1}
                  </div>
                </div>
                <div>
                  <div className="text-xl font-bold text-foreground">{CHARACTER_NAMES[selectedAvatar] ?? "Hero"}</div>
                  <div className="text-sm text-muted-foreground">{CHARACTER_DESC[selectedAvatar] ?? ""}</div>
                  <div className="mt-2 text-xs font-bold uppercase tracking-widest" style={{ color: currentSkin.accent }}>
                    {currentSkin.label} Skin
                  </div>
                </div>
              </div>

              {/* Avatar grid */}
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3">Character Class</p>
                <div className="grid grid-cols-5 gap-2">
                  {AVATARS.map(av => (
                    <button
                      key={av}
                      onClick={() => setSelectedAvatar(av)}
                      className={cn(
                        "h-14 rounded-xl text-3xl flex items-center justify-center border-2 transition-all duration-150",
                        selectedAvatar === av
                          ? "border-primary bg-primary/15 scale-105 shadow-lg"
                          : "border-border bg-secondary/50 hover:border-primary/40 hover:scale-105"
                      )}
                      title={CHARACTER_NAMES[av]}
                    >{av}</button>
                  ))}
                </div>
              </div>

              {/* Skin grid */}
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3">Skin Theme</p>
                <div className="grid grid-cols-4 gap-2">
                  {SKINS.map(skin => (
                    <button
                      key={skin.key}
                      onClick={() => setSelectedSkin(skin.key)}
                      className={cn(
                        "h-12 rounded-xl border-2 flex items-center justify-center gap-1.5 text-xs font-bold transition-all duration-150 bg-gradient-to-br",
                        skin.grad,
                        selectedSkin === skin.key
                          ? "scale-105 shadow-lg"
                          : "opacity-70 hover:opacity-100 hover:scale-105"
                      )}
                      style={{
                        borderColor: selectedSkin === skin.key ? skin.accent : "transparent",
                        boxShadow: selectedSkin === skin.key ? `0 0 12px ${skin.accent}66` : undefined,
                        color: skin.accent,
                      }}
                    >
                      {skin.label}
                    </button>
                  ))}
                </div>
              </div>

              {error && <p className="text-destructive text-sm text-center">{error}</p>}

              <button
                onClick={handleSave}
                disabled={saving}
                className="roblox-btn roblox-btn-blue w-full py-3 text-base"
              >
                {saving ? "Saving..." : "⚔️ Save Character"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
