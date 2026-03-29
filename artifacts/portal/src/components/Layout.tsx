import React, { useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth-context";
import { Loader2, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { CharacterSelector } from "./CharacterSelector";

const SKIN_GRAD: Record<string, string> = {
  shadow: "from-[#1a1a2e] via-[#16213e] to-[#0f3460]",
  fire:   "from-[#7f1d1d] via-[#dc2626] to-[#f97316]",
  ice:    "from-[#1e3a5f] via-[#0ea5e9] to-[#7dd3fc]",
  nature: "from-[#14532d] via-[#16a34a] to-[#4ade80]",
  gold:   "from-[#78350f] via-[#d97706] to-[#fcd34d]",
  royal:  "from-[#3b0764] via-[#7c3aed] to-[#c084fc]",
  storm:  "from-[#0c4a6e] via-[#2563eb] to-[#93c5fd]",
  void:   "from-[#0f172a] via-[#1e293b] to-[#334155]",
};

const SKIN_ACCENT: Record<string, string> = {
  shadow: "#7b8dd8", fire: "#f97316", ice: "#7dd3fc", nature: "#4ade80",
  gold: "#fcd34d", royal: "#c084fc", storm: "#93c5fd", void: "#94a3b8",
};

const NAV = [
  { label: "Home",          emoji: "🏠", href: "/",             role: null },
  { label: "Hype Feed",     emoji: "🔥", href: "/feed",         role: null },
  { label: "Quest Board",   emoji: "📜", href: "/documents",    role: null },
  { label: "Boss Fights",   emoji: "⚔️",  href: "/objectives",  role: null },
  { label: "KPI Tasks",     emoji: "📋", href: "/tasks",        role: null },
  { label: "Workspace",     emoji: "🏢", href: "/workspace",    role: "manage" },
  { label: "Dept Analytics", emoji: "📊", href: "/hr-dashboard", role: "manage" },
  { label: "KPI Framework", emoji: "📋", href: "/hr-kpis",      role: null },
  { label: "Weekly Report", emoji: "📅", href: "/hr-weekly",    role: "manage" },
  { label: "KPI Scorecard", emoji: "📈", href: "/hr-ops",       role: "manage" },
  { label: "Company Structure", emoji: "🏢", href: "/company-structure", role: "admin" },
  { label: "Daily Spin",    emoji: "🎰", href: "/spin",         role: null },
  { label: "Loot Shop",    emoji: "🛒", href: "/shop",          role: null },
  { label: "AI Oracle",     emoji: "🔮", href: "/chat",         role: null },
  { label: "Rankings",      emoji: "🏆", href: "/leaderboard",  role: null },
  { label: "Guilds",        emoji: "🏰", href: "/departments",  role: "admin" },
  { label: "Guild Members", emoji: "👥", href: "/users",        role: "manage" },
  { label: "Activity Log",  emoji: "📋", href: "/activity-log", role: "admin" },
];

function XpBar({ level, xp }: { level: number; xp: number }) {
  const xpForNext = level * 200;
  const pct = Math.min(100, Math.round((xp % xpForNext) / xpForNext * 100));
  return (
    <div className="w-full">
      <div className="flex justify-between text-[10px] font-bold mb-1">
        <span className="text-emerald-400">XP {xp % xpForNext} / {xpForNext}</span>
        <span className="text-muted-foreground">LVL {level + 1}</span>
      </div>
      <div className="bar-track">
        <div className="bar-fill-xp" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, logout } = useAuth();
  const [location] = useLocation();
  const [showCharSelector, setShowCharSelector] = useState(false);
  const [localAvatar, setLocalAvatar] = useState<string | null>(null);
  const [localSkin, setLocalSkin] = useState<string | null>(null);
  const [localGold, setLocalGold] = useState<number | null>(null);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-12 h-12 text-primary animate-spin" />
      </div>
    );
  }

  if (!user) return <>{children}</>;

  const avatarEmoji = localAvatar ?? user.avatarEmoji ?? "🧑‍💻";
  const avatarStyle = localSkin ?? (user as unknown as { avatarStyle?: string }).avatarStyle ?? "shadow";
  const gold = localGold ?? user.goldBalance ?? 0;
  const skinGrad = SKIN_GRAD[avatarStyle] ?? SKIN_GRAD.shadow;
  const skinAccent = SKIN_ACCENT[avatarStyle] ?? SKIN_ACCENT.shadow;

  const isAdmin = user.role === "SUPER_ADMIN";
  const canManage = isAdmin || user.role === "MANAGER";

  const visibleNav = NAV.filter(n =>
    n.role === null || (n.role === "admin" && isAdmin) || (n.role === "manage" && canManage)
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">
      {/* ── SIDEBAR ── */}
      <aside className="w-full md:w-60 bg-card border-r border-border flex flex-col shrink-0 z-20" style={{ minHeight: "100dvh" }}>

        {/* Logo */}
        <div className="px-4 py-3 border-b border-border flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-primary/20 border border-primary/30 flex items-center justify-center text-base">⚡</div>
          <div>
            <h1 className="font-display text-lg leading-none text-foreground">
              <span className="text-primary">Next</span><span className="text-amber-400">wo</span>
            </h1>
            <p className="text-[9px] uppercase tracking-widest text-muted-foreground font-bold">RPG Portal</p>
          </div>
        </div>

        {/* Character Card */}
        <div className="px-3 pt-4 pb-3">
          <button
            onClick={() => setShowCharSelector(true)}
            className="w-full text-left group"
            title="Customize your character"
          >
            <div className={cn(
              "relative rounded-2xl p-3 border-2 bg-gradient-to-br transition-all duration-300 group-hover:scale-[1.02]",
              skinGrad
            )}
              style={{ borderColor: skinAccent, boxShadow: `0 0 20px ${skinAccent}33` }}
            >
              {/* Edit badge */}
              <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/40 flex items-center justify-center text-xs opacity-0 group-hover:opacity-100 transition-opacity">✏️</div>

              <div className="flex items-center gap-3">
                <div className="text-5xl animate-float">{avatarEmoji}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-black text-white leading-tight truncate">{user.username}</div>
                  <div className="text-[10px] font-bold mt-0.5" style={{ color: skinAccent }}>{user.title}</div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <div className="text-xs font-black text-white bg-black/40 px-2 py-0.5 rounded-full">
                      LVL {user.level}
                    </div>
                    <div className="text-[10px] text-white/60">Click to edit</div>
                  </div>
                </div>
              </div>

              <div className="mt-3">
                <XpBar level={user.level} xp={user.xp} />
              </div>
            </div>
          </button>

          {/* Gold balance */}
          <div className="mt-2 flex items-center justify-between px-1">
            <span className="text-xs text-muted-foreground font-bold">Gold Balance</span>
            <div className="gold-badge">
              🪙 <span>{gold.toLocaleString()}</span>
            </div>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-2 pb-3">
          <div className="space-y-0.5">
            {visibleNav.map(item => {
              const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
              return (
                <Link key={item.href} href={item.href}>
                  <div className={cn(
                    "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all duration-150 cursor-pointer",
                    isActive
                      ? "bg-primary/15 text-primary border border-primary/20"
                      : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
                  )}>
                    <span className="text-base w-5 text-center">{item.emoji}</span>
                    <span>{item.label}</span>
                    {isActive && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-primary" />}
                  </div>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Sign out */}
        <div className="px-3 py-3 border-t border-border">
          <button
            onClick={logout}
            className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-sm font-bold text-destructive hover:bg-destructive/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* ── MAIN ── */}
      <main className="flex-1 overflow-y-auto pb-20 md:pb-0 min-h-screen">
        <div className="max-w-6xl mx-auto p-4 md:p-8">
          {children}
        </div>
      </main>

      {/* Modals */}
      <CharacterSelector
        open={showCharSelector}
        onClose={() => setShowCharSelector(false)}
        onSaved={(emoji, style) => { setLocalAvatar(emoji); setLocalSkin(style); }}
      />
    </div>
  );
}
