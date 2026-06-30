import React, { useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth-context";
import {
  Loader2,
  LogOut,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { CharacterSelector } from "./CharacterSelector";

const SKIN_GRAD: Record<string, string> = {
  shadow: "from-[#1a1a2e] via-[#16213e] to-[#0f3460]",
  fire: "from-[#7f1d1d] via-[#dc2626] to-[#f97316]",
  ice: "from-[#1e3a5f] via-[#0ea5e9] to-[#7dd3fc]",
  nature: "from-[#14532d] via-[#16a34a] to-[#4ade80]",
  gold: "from-[#78350f] via-[#d97706] to-[#fcd34d]",
  royal: "from-[#3b0764] via-[#7c3aed] to-[#c084fc]",
  storm: "from-[#0c4a6e] via-[#2563eb] to-[#93c5fd]",
  void: "from-[#0f172a] via-[#1e293b] to-[#334155]",
};

const SKIN_ACCENT: Record<string, string> = {
  shadow: "#7b8dd8",
  fire: "#f97316",
  ice: "#7dd3fc",
  nature: "#4ade80",
  gold: "#fcd34d",
  royal: "#c084fc",
  storm: "#93c5fd",
  void: "#94a3b8",
};

type NavRole = null | "manage" | "admin";

interface NavSubItem {
  label: string;
  emoji: string;
  href: string;
  role: NavRole;
}

interface KpiSection {
  label: string;
  icon: string;
  accentColor: string;
  /** Role required to see this parent row at all (null = everyone) */
  role: NavRole;
  /** If set, the parent row itself is also a navigation link */
  href?: string;
  items: NavSubItem[];
  /**
   * Keywords matched (case-insensitive) against the logged-in user's
   * department name to determine visibility for MANAGER / EMPLOYEE roles.
   * SUPER_ADMIN always sees every section regardless.
   */
  deptKeywords?: string[];
}

interface FlatNavItem {
  label: string;
  emoji?: string;
  icon?: React.ElementType;
  href: string;
  role: NavRole;
}

// ─── Top ──────────────────────────────────────────────────────────────────────
const TOP_NAV: FlatNavItem[] = [];

// ─── Departments (expandable KPI groups) ──────────────────────────────────────
const KPI_SECTIONS: KpiSection[] = [
  {
    label: "HR KPIs",
    icon: "📊",
    accentColor: "#818cf8",
    role: null,
    href: "/hr-kpis",
    deptKeywords: ["hr"],
    items: [
      { label: "My HR KPIs", emoji: "🎯", href: "/my-kpis", role: null },
      { label: "Joiners & Leavers", emoji: "🔄", href: "/hr-joiners-leavers", role: "manage" },
      { label: "Policies", emoji: "📋", href: "/policies?dept=HR", role: null },
    ],
  },
  {
    label: "AM KPIs",
    icon: "🤝",
    accentColor: "#34d399",
    role: null,
    href: "/am-kpis",
    deptKeywords: ["am", "account"],
    items: [
      { label: "My AM KPIs", emoji: "🎯", href: "/my-am-kpis", role: null },
      {
        label: "Policies",
        emoji: "📋",
        href: "/policies?dept=Account+Management",
        role: null,
      },
    ],
  },
  {
    label: "HRBP",
    icon: "🔍",
    accentColor: "#6366f1",
    role: null,
    href: "/hrbp-kpis",
    deptKeywords: ["hrbp"],
    items: [
      { label: "Policies", emoji: "📋", href: "/policies?dept=HRBP", role: null },
    ],
  },
  {
    label: "Sales KPIs",
    icon: "💰",
    accentColor: "#f59e0b",
    role: null,
    href: "/sales-kpis",
    deptKeywords: ["sales"],
    items: [
      { label: "My Sales KPIs", emoji: "🎯", href: "/my-sales-kpis", role: null },
      { label: "Data Entry",    emoji: "📊", href: "/sales-kpis/data", role: "manage" },
      { label: "Policies",      emoji: "📋", href: "/policies?dept=Sales", role: null },
    ],
  },
];

// ─── Resources ────────────────────────────────────────────────────────────────
const RESOURCES_NAV: FlatNavItem[] = [
  { label: "Ask Me", emoji: "💬", href: "/chat", role: null },
];

// ─── Platform ─────────────────────────────────────────────────────────────────
const PLATFORM_NAV: FlatNavItem[] = [
  { label: "Daily Spin", emoji: "🎰", href: "/spin", role: null },
  { label: "Loot Shop", emoji: "🛒", href: "/shop", role: null },
  { label: "Users", emoji: "👥", href: "/users", role: "manage" },
  { label: "Departments", emoji: "🏢", href: "/departments", role: "admin" },
  { label: "Activity Log", emoji: "📝", href: "/activity-log", role: "admin" },
  { label: "Integrations", emoji: "🔌", href: "/integrations", role: "admin" },
];

// ─── Components ───────────────────────────────────────────────────────────────

function XpBar({ level, xp }: { level: number; xp: number }) {
  const xpForNext = level * 200;
  const pct = Math.min(100, Math.round(((xp % xpForNext) / xpForNext) * 100));
  return (
    <div className="w-full">
      <div className="flex justify-between text-[10px] font-bold mb-1">
        <span className="text-emerald-400">
          XP {xp % xpForNext} / {xpForNext}
        </span>
        <span className="text-muted-foreground">LVL {level + 1}</span>
      </div>
      <div className="bar-track">
        <div className="bar-fill-xp" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function FlatNavLink({
  item,
  isAdmin,
  canManage,
}: {
  item: FlatNavItem;
  isAdmin: boolean;
  canManage: boolean;
}) {
  const [location] = useLocation();
  if (item.role === "admin" && !isAdmin) return null;
  if (item.role === "manage" && !canManage) return null;

  const hrefPath = item.href.split("?")[0];
  const isActive =
    location === hrefPath ||
    (hrefPath !== "/" && location.startsWith(hrefPath));
  return (
    <Link href={item.href}>
      <div
        className={cn(
          "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all duration-150 cursor-pointer",
          isActive
            ? "bg-primary/15 text-primary border border-primary/20"
            : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
        )}
      >
        {item.icon ? (
          <item.icon className="w-4 h-4 shrink-0" />
        ) : (
          <span className="text-base w-5 text-center">{item.emoji}</span>
        )}
        <span>{item.label}</span>
        {isActive && (
          <div className="ml-auto w-1.5 h-1.5 rounded-full bg-primary" />
        )}
      </div>
    </Link>
  );
}

function KpiNavSection({
  section,
  isAdmin,
  canManage,
  defaultOpen,
}: {
  section: KpiSection;
  isAdmin: boolean;
  canManage: boolean;
  defaultOpen: boolean;
}) {
  const [location] = useLocation();
  const [open, setOpen] = useState(defaultOpen);

  if (section.role === "admin" && !isAdmin) return null;
  if (section.role === "manage" && !canManage) return null;

  const visibleItems = section.items.filter(
    (item) =>
      item.role === null ||
      (item.role === "manage" && canManage) ||
      (item.role === "admin" && isAdmin),
  );

  if (visibleItems.length === 0) return null;

  // Also consider the parent href itself as "active" (e.g. / = HR Dashboard)
  const parentActive = section.href ? location === section.href : false;

  // Strip query params before comparing — items may have ?dept=… suffixes
  const anyActive =
    parentActive ||
    visibleItems.some((item) => {
      const itemPath = item.href.split("?")[0];
      return (
        location === itemPath ||
        (itemPath !== "/" && location.startsWith(itemPath))
      );
    });

  const rowBase = cn(
    "flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-bold transition-all duration-150",
    anyActive
      ? "text-foreground"
      : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
  );

  return (
    <div>
      {section.href ? (
        // Parent row: label area navigates, chevron area toggles
        <div className={cn(rowBase, "w-full cursor-pointer")}>
          <Link
            href={section.href}
            className="flex items-center gap-2.5 flex-1 min-w-0"
            onClick={() => setOpen(true)}
          >
            <span className="text-base w-5 text-center shrink-0">
              {section.icon}
            </span>
            <span className="flex-1 truncate">{section.label}</span>
            {parentActive && (
              <div
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: section.accentColor }}
              />
            )}
          </Link>
          <span
            onClick={(e) => {
              e.preventDefault();
              setOpen((o) => !o);
            }}
            className="shrink-0 p-0.5 -mr-0.5 rounded hover:bg-white/10 transition-colors cursor-pointer"
          >
            {open ? (
              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
            )}
          </span>
        </div>
      ) : (
        // Parent row: whole row just toggles
        <button
          onClick={() => setOpen((o) => !o)}
          className={cn(rowBase, "w-full")}
        >
          <span className="text-base w-5 text-center">{section.icon}</span>
          <span className="flex-1 text-left">{section.label}</span>
          {anyActive && !open && (
            <div
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: section.accentColor }}
            />
          )}
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
          )}
        </button>
      )}

      {open && (
        <div className="ml-4 pl-3 border-l border-border/60 mt-0.5 mb-1 space-y-0.5">
          {visibleItems.map((item) => {
            const itemPath = item.href.split("?")[0];
            const isActive =
              location === itemPath ||
              (itemPath !== "/" && location.startsWith(itemPath));
            return (
              <Link key={`${section.label}-${item.href}`} href={item.href}>
                <div
                  className={cn(
                    "flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-semibold transition-all duration-150 cursor-pointer",
                    isActive
                      ? "text-primary bg-primary/10 border border-primary/15"
                      : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
                  )}
                >
                  <span className="text-sm w-4 text-center">{item.emoji}</span>
                  <span>{item.label}</span>
                  {isActive && (
                    <div className="ml-auto w-1.5 h-1.5 rounded-full bg-primary" />
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NavSection({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="pt-2 pb-0.5">
      <p className="px-3 text-[9px] font-black uppercase tracking-widest text-muted-foreground/60 mb-1">
        {label}
      </p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

// ─── Layout ───────────────────────────────────────────────────────────────────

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
  const avatarStyle =
    localSkin ??
    (user as unknown as { avatarStyle?: string }).avatarStyle ??
    "shadow";
  const gold = localGold ?? user.goldBalance ?? 0;
  const skinGrad = SKIN_GRAD[avatarStyle] ?? SKIN_GRAD.shadow;
  const skinAccent = SKIN_ACCENT[avatarStyle] ?? SKIN_ACCENT.shadow;

  const isAdmin = user.role === "SUPER_ADMIN";
  const canManage = isAdmin || user.role === "MANAGER";
  const isEmployee = user.role === "EMPLOYEE";

  // Department name for role-based KPI section filtering (comes from session)
  const deptName = (
    (user as unknown as { departmentName?: string | null }).departmentName ?? ""
  ).toLowerCase();

  /**
   * Compute which KPI sections to show and how:
   * - SUPER_ADMIN  → all sections, parent nav enabled
   * - MANAGER      → only sections whose deptKeywords match their dept, parent nav enabled
   * - EMPLOYEE     → only matching section(s), but parent href removed (no dashboard link shown)
   */
  const visibleKpiSections: KpiSection[] = KPI_SECTIONS.filter((section) => {
    if (isAdmin) return true; // only SUPER_ADMIN sees everything
    if (!section.deptKeywords || section.deptKeywords.length === 0) return true;
    return section.deptKeywords.some((kw) => deptName.split(/[^a-z0-9]+/).includes(kw));
  }).map((section) => {
    // Employees can navigate to their own dept's dashboard; strip the link for
    // sections that don't match their department (e.g. HR employee can't visit AM dashboard).
    if (!isAdmin) {
      const deptMatches =
        !section.deptKeywords ||
        section.deptKeywords.length === 0 ||
        section.deptKeywords.some((kw) => deptName.split(/[^a-z0-9]+/).includes(kw));
      return { ...section, href: deptMatches ? section.href : undefined };
    }
    return section;
  });

  // Auto-open KPI sections if the current route belongs to one (/ = HR Dashboard = HR KPIs parent)
  const kpiRoutes = ["/my-kpis", "/hr-kpis", "/am-kpis", "/my-am-kpis", "/hrbp-kpis"];
  const onKpiRoute = kpiRoutes.some(
    (r) => location === r || (r !== "/" && location.startsWith(r)),
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">
      <aside
        className="w-full md:w-60 bg-card border-r border-border flex flex-col shrink-0 z-20"
        style={{ minHeight: "100dvh" }}
      >
        {/* Logo */}
        <div className="px-4 py-3 border-b border-border flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-primary/20 border border-primary/30 flex items-center justify-center text-base">
            ⚡
          </div>
          <div>
            <h1 className="font-display text-lg leading-none text-foreground">
              <span className="text-primary">Next</span>
              <span className="text-amber-400">wo</span>
            </h1>
            <p className="text-[9px] uppercase tracking-widest text-muted-foreground font-bold">
              RPG Portal
            </p>
          </div>
        </div>

        {/* Character Card */}
        <div className="px-3 pt-4 pb-3">
          <button
            onClick={() => setShowCharSelector(true)}
            className="w-full text-left group"
            title="Customize your character"
          >
            <div
              className={cn(
                "relative rounded-2xl p-3 border-2 bg-gradient-to-br transition-all duration-300 group-hover:scale-[1.02]",
                skinGrad,
              )}
              style={{
                borderColor: skinAccent,
                boxShadow: `0 0 20px ${skinAccent}33`,
              }}
            >
              <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/40 flex items-center justify-center text-xs opacity-0 group-hover:opacity-100 transition-opacity">
                ✏️
              </div>
              <div className="flex items-center gap-3">
                <div className="text-5xl animate-float">{avatarEmoji}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-black text-white leading-tight truncate">
                    {user.username}
                  </div>
                  <div
                    className="text-[10px] font-bold mt-0.5"
                    style={{ color: skinAccent }}
                  >
                    {user.title}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <div className="text-xs font-black text-white bg-black/40 px-2 py-0.5 rounded-full">
                      LVL {user.level}
                    </div>
                    <div className="text-[10px] text-white/60">
                      Click to edit
                    </div>
                  </div>
                </div>
              </div>
              <div className="mt-3">
                <XpBar level={user.level} xp={user.xp} />
              </div>
            </div>
          </button>
          <div className="mt-2 flex items-center justify-between px-1">
            <span className="text-xs text-muted-foreground font-bold">
              Gold Balance
            </span>
            <div className="gold-badge">
              🪙 <span>{gold.toLocaleString()}</span>
            </div>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-2 pb-3 space-y-0.5">
          {/* Dashboard */}
          {TOP_NAV.map((item) => (
            <FlatNavLink
              key={item.href}
              item={item}
              isAdmin={isAdmin}
              canManage={canManage}
            />
          ))}

          {/* Departments — KPI sections (role + dept filtered) */}
          {visibleKpiSections.length > 0 && (
            <NavSection label="Departments">
              {visibleKpiSections.map((section) => (
                <KpiNavSection
                  key={section.label}
                  section={section}
                  isAdmin={isAdmin}
                  canManage={canManage}
                  defaultOpen={onKpiRoute}
                />
              ))}
            </NavSection>
          )}

          {/* Resources */}
          <NavSection label="Resources">
            {RESOURCES_NAV.map((item) => (
              <FlatNavLink
                key={item.href}
                item={item}
                isAdmin={isAdmin}
                canManage={canManage}
              />
            ))}
          </NavSection>

          {/* Platform */}
          <NavSection label="Platform">
            {PLATFORM_NAV.map((item) => (
              <FlatNavLink
                key={item.href}
                item={item}
                isAdmin={isAdmin}
                canManage={canManage}
              />
            ))}
          </NavSection>
        </nav>

        {/* Sign out */}
        <div className="px-3 py-3 border-t border-border">
          <button
            onClick={logout}
            className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-sm font-bold text-destructive hover:bg-destructive/10 transition-colors"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto pb-20 md:pb-0 min-h-screen">
        <div className="max-w-6xl mx-auto p-4 md:p-8">{children}</div>
      </main>

      <CharacterSelector
        open={showCharSelector}
        onClose={() => setShowCharSelector(false)}
        onSaved={(emoji, style) => {
          setLocalAvatar(emoji);
          setLocalSkin(style);
        }}
      />
    </div>
  );
}
