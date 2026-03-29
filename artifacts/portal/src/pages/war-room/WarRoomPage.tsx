import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/hooks/use-auth-context";
import { Download, X, ChevronDown, ChevronUp, BookOpen, Swords, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  GUILD_CONFIGS,
  type GuildScore,
  type GuildConfig,
  type KpiResult,
  formatActual,
  formatTarget,
  getBossHealthTier,
  getQuarterMonths,
  currentQuarter,
  quarterLabel,
  getQuarter,
} from "@/lib/kpiEngine";

// ── Constants ─────────────────────────────────────────────────────────────────

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const BOSS: Record<string, { name: string; emoji: string }> = {
  "Sales":              { name: "Quota Dragon",       emoji: "🐲" },
  "Account Management": { name: "Churn Daemon",        emoji: "👹" },
  "HR Operations":      { name: "Attrition Overlord",  emoji: "🤖" },
};

const GUILD_IDS = GUILD_CONFIGS.map(g => ({ id: g.id, label: g.label, emoji: g.emoji }));

// ── Types ─────────────────────────────────────────────────────────────────────

type RawEntries = Record<string, Array<{ month: number; actual_value: number }>>;

interface WarRoomData {
  score: GuildScore;
  config: GuildConfig;
  guilds: Array<{ id: string; label: string; emoji: string }>;
  rawEntries: RawEntries;
}

interface BattleLogEntry {
  id: number;
  kpi_key: string;
  kpi_label: string;
  old_value: number | null;
  new_value: number;
  year: number;
  month: number;
  created_at: string;
  updated_by_name: string;
  avatar: string;
}

interface Quest {
  id: number;
  title: string;
  content: string;
  type: string;
  createdAt: string;
}

// ── Boss Health Bar ───────────────────────────────────────────────────────────

function BossHealthBar({ score, guild }: { score: GuildScore; guild: GuildConfig }) {
  const pct = score.bossHealthPct;
  const tier = getBossHealthTier(pct);
  const boss = BOSS[guild.id] ?? { name: `${guild.label} Boss`, emoji: "🐉" };
  const defeated = pct >= 100;
  const fillPct = Math.min(pct, 100);

  return (
    <div className={cn("roblox-card p-6 bg-gradient-to-r", tier.bgClass)}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-4">
          <motion.div
            className="text-6xl"
            animate={defeated ? { rotate: [0, -10, 10, 0], scale: [1, 0.9, 0.9, 0.9] } : { y: [0, -6, 0] }}
            transition={defeated ? { duration: 0.5 } : { repeat: Infinity, duration: 2.5 }}
          >
            {defeated ? "💀" : boss.emoji}
          </motion.div>
          <div>
            <div className="text-xs font-black uppercase tracking-widest mb-1" style={{ color: tier.color }}>
              ⚔️ BOSS FIGHT
            </div>
            <h2 className="text-2xl font-black text-white">
              {defeated ? `${boss.name} DEFEATED!` : boss.name}
            </h2>
            <div className="text-sm text-white/60 mt-0.5">{guild.label} — Active Campaign</div>
          </div>
        </div>

        <div className="text-right">
          <div className="text-4xl font-black" style={{ color: tier.color }}>
            {pct.toFixed(1)}%
          </div>
          <div className="text-xs font-black uppercase tracking-widest mt-1 px-3 py-1 rounded-full border"
            style={{ color: tier.color, borderColor: tier.color + "55", backgroundColor: tier.glow }}>
            {tier.label}
          </div>
        </div>
      </div>

      {/* Health bar */}
      <div className="relative h-8 rounded-xl bg-black/40 overflow-hidden border border-white/10">
        <motion.div
          className="h-full rounded-xl"
          style={{ background: `linear-gradient(90deg, ${tier.color}88, ${tier.color})` }}
          initial={{ width: 0 }}
          animate={{ width: `${fillPct}%` }}
          transition={{ duration: 1.2, ease: [0.2, 0.8, 0.3, 1] }}
        />
        {pct > 100 && (
          <motion.div
            className="absolute inset-0 rounded-xl"
            style={{ background: `linear-gradient(90deg, transparent, ${tier.color}66)` }}
            animate={{ opacity: [0.4, 1, 0.4] }}
            transition={{ repeat: Infinity, duration: 1.5 }}
          />
        )}
        <div className="absolute inset-0 flex items-center justify-center text-sm font-black text-white drop-shadow-lg">
          {pct.toFixed(1)}% Damage Dealt
        </div>
      </div>

      {/* KPI breakdown mini bars */}
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {score.kpis.map(kpi => (
          <div key={kpi.config.key} className="bg-black/20 rounded-lg px-2 py-1.5">
            <div className="flex justify-between items-center mb-1">
              <span className="text-[9px] font-black text-white/60 uppercase">{kpi.config.key}</span>
              <span className="text-[9px] font-black" style={{ color: tier.color }}>
                {(kpi.weightedScore * 100).toFixed(1)}%
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-black/40">
              <div className="h-full rounded-full" style={{ width: `${Math.min(kpi.progressPct, 100)}%`, backgroundColor: tier.color }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── KPI Input Card ────────────────────────────────────────────────────────────

function KpiInputCard({
  kpi,
  selectedMonth,
  existingValue,
  onSubmit,
  submitting,
  flash,
  error,
}: {
  kpi: KpiResult;
  selectedMonth: number;
  existingValue: number | null;
  onSubmit: (value: number) => void;
  submitting: boolean;
  flash: boolean;
  error?: string | null;
}) {
  const [draft, setDraft] = useState(existingValue !== null ? String(existingValue) : "");
  const config = kpi.config;
  const isEditing = existingValue !== null;

  // Sync draft when month changes or data reloads
  useEffect(() => {
    setDraft(existingValue !== null ? String(existingValue) : "");
  }, [existingValue, selectedMonth]);

  const scorePct = Math.min(kpi.progressPct, 100);
  const scoreColor = kpi.progressPct >= 100 ? "#4ade80" : kpi.progressPct >= 70 ? "#60a5fa" : kpi.progressPct >= 50 ? "#fb923c" : "#f87171";

  const draftNum = parseFloat(draft);
  const isValid = draft !== "" && Number.isFinite(draftNum) && draftNum >= 0;
  const isChanged = !isEditing || draftNum !== existingValue;

  function handleSubmit() {
    if (!isValid) return;
    onSubmit(draftNum);
  }

  return (
    <motion.div
      className={cn("roblox-card p-4 transition-all", flash && "ring-2 ring-amber-400/60")}
      animate={flash ? { scale: [1, 1.02, 1] } : {}}
      transition={{ duration: 0.3 }}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="shrink-0 text-[10px] font-black bg-primary/20 text-primary border border-primary/30 rounded-lg px-2 py-1 uppercase tracking-wider">
            {config.key}
          </span>
          <div className="min-w-0">
            <div className="font-black text-foreground text-sm truncate">{config.label}</div>
            <div className="text-[10px] text-muted-foreground truncate mt-0.5">{config.description}</div>
          </div>
        </div>
        <div className="shrink-0 text-right ml-3 flex flex-col items-end gap-1">
          <div className="text-[10px] font-black text-muted-foreground uppercase">Weight</div>
          <div className="text-sm font-black text-foreground">{(config.weight * 100).toFixed(0)}%</div>
          {isEditing && (
            <span className="text-[9px] font-bold text-emerald-400 bg-emerald-400/10 border border-emerald-400/20 px-1.5 py-0.5 rounded-full">
              ✓ Saved
            </span>
          )}
        </div>
      </div>

      {/* Progress row */}
      <div className="flex items-center gap-3 mb-3">
        <div className="flex-1">
          <div className="flex justify-between text-[10px] font-black mb-1">
            <span className="text-muted-foreground">QTD: <span className="text-foreground">{kpi.hasData ? formatActual(kpi.actual, config.unit) : "—"}</span></span>
            <span className="text-muted-foreground">Target: <span className="text-foreground">{formatTarget(config.target, config.unit)}</span></span>
          </div>
          <div className="h-2.5 rounded-full bg-white/5 overflow-hidden">
            <motion.div
              className="h-full rounded-full"
              style={{ backgroundColor: scoreColor }}
              initial={{ width: 0 }}
              animate={{ width: `${scorePct}%` }}
              transition={{ duration: 0.8, ease: "easeOut" }}
            />
          </div>
        </div>
        <div className="shrink-0 text-right w-14">
          <div className="text-sm font-black" style={{ color: scoreColor }}>
            {kpi.hasData ? `${kpi.progressPct.toFixed(0)}%` : "—"}
          </div>
          <div className="text-[9px] text-muted-foreground capitalize">{config.aggregation}</div>
        </div>
      </div>

      {/* Input row */}
      <div className="flex items-center gap-2">
        <div className="text-[10px] text-muted-foreground font-bold shrink-0">{MONTHS[selectedMonth]}:</div>
        <input
          type="number"
          min={0}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => e.key === "Enter" && handleSubmit()}
          placeholder={config.inputHint ?? "Enter value…"}
          className="rpg-input flex-1 text-sm"
        />
        <button
          onClick={handleSubmit}
          disabled={submitting || !isValid || !isChanged}
          className={cn(
            "shrink-0 flex items-center gap-1.5 text-xs font-black px-3 py-2 rounded-xl border transition-all",
            submitting
              ? "opacity-50 cursor-not-allowed text-muted-foreground border-border bg-white/5"
              : !isValid || !isChanged
              ? "opacity-40 cursor-not-allowed text-muted-foreground border-border bg-white/5"
              : isEditing
              ? "text-sky-400 border-sky-400/30 bg-sky-400/10 hover:bg-sky-400/20"
              : "text-amber-400 border-amber-400/30 bg-amber-400/10 hover:bg-amber-400/20"
          )}
        >
          <Swords size={12} />
          {submitting ? "Saving…" : isEditing ? "Update" : "Strike!"}
        </button>
      </div>

      <AnimatePresence>
        {error && (
          <motion.div
            className="mt-2 text-[10px] font-black text-red-400 text-center bg-red-400/10 rounded-lg px-2 py-1"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            ⚠️ {error}
          </motion.div>
        )}
        {flash && !error && (
          <motion.div
            className="mt-2 text-[10px] font-black text-amber-400 text-center"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            ⚔️ {isEditing ? "Value updated!" : "Damage dealt to the Boss!"}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ── Battle Log Panel ──────────────────────────────────────────────────────────

function BattleLogPanel({
  log,
  onExport,
  canExport,
  loading,
}: {
  log: BattleLogEntry[];
  onExport: () => void;
  canExport: boolean;
  loading: boolean;
}) {
  function timeAgo(iso: string) {
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  return (
    <div className="roblox-card h-full flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex items-center justify-between shrink-0">
        <h3 className="font-black text-foreground text-sm">📜 Battle Log</h3>
        {canExport && (
          <button onClick={onExport}
            className="flex items-center gap-1.5 text-[10px] font-black text-muted-foreground hover:text-foreground px-2 py-1.5 rounded-lg hover:bg-white/5 transition-colors">
            <Download size={11} /> Export CSV
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {loading && (
          <div className="text-center text-muted-foreground text-xs py-8">Loading battle log…</div>
        )}
        {!loading && log.length === 0 && (
          <div className="text-center py-8">
            <div className="text-3xl mb-2">⚔️</div>
            <p className="text-muted-foreground text-xs font-bold">No combat yet.</p>
            <p className="text-muted-foreground text-[10px] mt-1">Submit KPI data to start dealing damage!</p>
          </div>
        )}
        {log.map(entry => {
          const delta = entry.old_value !== null ? entry.new_value - entry.old_value : null;
          return (
            <motion.div
              key={entry.id}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="flex items-start gap-2.5 bg-white/[0.03] hover:bg-white/[0.05] rounded-xl px-3 py-2.5 transition-colors"
            >
              <div className="text-xl shrink-0">{entry.avatar || "🧑‍💻"}</div>
              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-black text-foreground">
                  {entry.updated_by_name || "Someone"}
                  <span className="text-muted-foreground font-normal ml-1">updated</span>
                  <span className="text-primary ml-1 font-black">{entry.kpi_key}</span>
                </div>
                <div className="text-[10px] text-muted-foreground truncate">{entry.kpi_label}</div>
                <div className="flex items-center gap-1.5 mt-1">
                  <span className="text-[10px] font-black text-amber-400">{entry.new_value.toLocaleString()}</span>
                  {delta !== null && delta !== 0 && (
                    <span className={cn("text-[9px] font-black", delta > 0 ? "text-emerald-400" : "text-red-400")}>
                      {delta > 0 ? "+" : ""}{delta.toLocaleString()}
                    </span>
                  )}
                  <span className="text-[9px] text-muted-foreground">· {MONTHS[entry.month]}</span>
                </div>
              </div>
              <div className="text-[9px] text-muted-foreground shrink-0 mt-0.5">{timeAgo(entry.created_at)}</div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

// ── Quest Drawer ──────────────────────────────────────────────────────────────

function QuestDrawer({ open, onClose, quests, loading }: {
  open: boolean; onClose: () => void; quests: Quest[]; loading: boolean;
}) {
  const [expanded, setExpanded] = useState<number | null>(null);

  const TYPE_EMOJI: Record<string, string> = {
    POLICY: "📜", PROCEDURE: "📋", GUIDE: "📖", KPI: "📊", OKR: "🎯",
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 bg-black/40 z-40"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            className="fixed top-0 right-0 h-full w-full max-w-sm bg-card border-l border-border z-50 flex flex-col shadow-2xl"
            initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
          >
            <div className="px-5 py-4 border-b border-border flex items-center justify-between shrink-0">
              <div>
                <h2 className="font-black text-foreground">📜 Quest Board</h2>
                <p className="text-[10px] text-muted-foreground mt-0.5">Policies & procedures for your guild</p>
              </div>
              <button onClick={onClose} className="p-2 rounded-xl hover:bg-white/5 text-muted-foreground hover:text-foreground transition-colors">
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {loading && <div className="text-center text-xs text-muted-foreground py-10">Loading quests…</div>}
              {!loading && quests.length === 0 && (
                <div className="text-center py-10">
                  <div className="text-4xl mb-3">📭</div>
                  <p className="text-sm font-black text-muted-foreground">No quests yet.</p>
                  <p className="text-xs text-muted-foreground mt-1">Approved policies will appear here.</p>
                </div>
              )}
              {quests.map(q => (
                <div key={q.id} className="roblox-card overflow-hidden">
                  <button
                    className="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-white/[0.03] transition-colors"
                    onClick={() => setExpanded(expanded === q.id ? null : q.id)}
                  >
                    <span className="text-xl shrink-0">{TYPE_EMOJI[q.type] ?? "📄"}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-black text-foreground truncate">{q.title}</div>
                      <div className="text-[10px] text-muted-foreground capitalize">{q.type.toLowerCase()}</div>
                    </div>
                    {expanded === q.id ? <ChevronUp size={14} className="text-muted-foreground shrink-0" /> : <ChevronDown size={14} className="text-muted-foreground shrink-0" />}
                  </button>
                  <AnimatePresence>
                    {expanded === q.id && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="px-4 py-3 border-t border-border text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap max-h-80 overflow-y-auto">
                          {q.content || "No content available."}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ))}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export function WarRoomPage() {
  const { user } = useAuth();
  const base = import.meta.env.BASE_URL;
  const isAdmin = user?.role === "SUPER_ADMIN";
  const canManage = isAdmin || user?.role === "MANAGER";

  // Selectors
  const { year: nowYear, quarter: nowQuarter } = currentQuarter();
  const [guild, setGuild] = useState<string>(GUILD_IDS[0].id);
  const [year, setYear] = useState(nowYear);
  const [quarter, setQuarter] = useState(nowQuarter);
  const nowMonth = new Date().getMonth() + 1;
  const qMonths = getQuarterMonths(quarter);
  const [selectedMonth, setSelectedMonth] = useState<number>(
    (qMonths as number[]).includes(nowMonth) ? nowMonth : qMonths[0]
  );

  // Data
  const [data, setData] = useState<WarRoomData | null>(null);
  const [battleLog, setBattleLog] = useState<BattleLogEntry[]>([]);
  const [quests, setQuests] = useState<Quest[]>([]);
  const [loading, setLoading] = useState(true);
  const [logLoading, setLogLoading] = useState(true);
  const [questLoading, setQuestLoading] = useState(true);

  // UI state
  const [showQuests, setShowQuests] = useState(false);
  const [submitting, setSubmitting] = useState<Record<string, boolean>>({});
  const [flash, setFlash] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});

  // Sync selectedMonth when quarter changes
  useEffect(() => {
    const months = getQuarterMonths(quarter) as number[];
    if (!months.includes(selectedMonth)) setSelectedMonth(months[0]);
  }, [quarter]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${base}api/war-room/data?department=${encodeURIComponent(guild)}&year=${year}&quarter=${quarter}`, { credentials: "include" });
      if (res.ok) setData(await res.json());
    } finally { setLoading(false); }
  }, [base, guild, year, quarter]);

  const loadLog = useCallback(async () => {
    setLogLoading(true);
    try {
      const res = await fetch(`${base}api/war-room/battle-log?department=${encodeURIComponent(guild)}&year=${year}`, { credentials: "include" });
      if (res.ok) setBattleLog(await res.json());
    } finally { setLogLoading(false); }
  }, [base, guild, year]);

  const loadQuests = useCallback(async () => {
    setQuestLoading(true);
    try {
      const res = await fetch(`${base}api/war-room/quests`, { credentials: "include" });
      if (res.ok) setQuests(await res.json());
    } finally { setQuestLoading(false); }
  }, [base]);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => { loadLog(); }, [loadLog]);
  useEffect(() => { if (showQuests && quests.length === 0) loadQuests(); }, [showQuests]);

  async function handleSubmit(kpiKey: string, value: number) {
    setSubmitting(p => ({ ...p, [kpiKey]: true }));
    setErrors(p => ({ ...p, [kpiKey]: null }));
    try {
      const res = await fetch(`${base}api/war-room/entry`, {
        method: "PUT", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ department: guild, kpi_key: kpiKey, year, month: selectedMonth, actual_value: value }),
      });
      if (res.ok) {
        const { newScore } = await res.json();
        setFlash(p => ({ ...p, [kpiKey]: true }));
        setTimeout(() => setFlash(p => ({ ...p, [kpiKey]: false })), 2000);
        loadLog();
        // Update rawEntries and score locally
        setData(prev => {
          if (!prev) return prev;
          const newRaw = { ...prev.rawEntries };
          const existing = (newRaw[kpiKey] ?? []).filter(e => e.month !== selectedMonth);
          newRaw[kpiKey] = [...existing, { month: selectedMonth, actual_value: value }];
          return { ...prev, rawEntries: newRaw, score: newScore };
        });
      } else {
        const body = await res.json().catch(() => ({}));
        const msg = (body as { message?: string }).message ?? "Failed to save. Please try again.";
        setErrors(p => ({ ...p, [kpiKey]: msg }));
        setTimeout(() => setErrors(p => ({ ...p, [kpiKey]: null })), 5000);
      }
    } catch {
      setErrors(p => ({ ...p, [kpiKey]: "Network error. Please check your connection." }));
      setTimeout(() => setErrors(p => ({ ...p, [kpiKey]: null })), 5000);
    } finally { setSubmitting(p => ({ ...p, [kpiKey]: false })); }
  }

  function handleExport() {
    const url = `${base}api/war-room/export?department=${encodeURIComponent(guild)}&year=${year}&quarter=${quarter}`;
    window.open(url, "_blank");
  }

  const YEARS = [nowYear - 1, nowYear, nowYear + 1];
  const QUARTERS = [1, 2, 3, 4];

  return (
    <div className="space-y-6 min-h-screen">
      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl text-foreground">⚔️ The War Room</h1>
          <p className="text-muted-foreground text-sm mt-1">Submit KPI data, track boss damage, and read mission briefings.</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Quest Board */}
          <button
            onClick={() => setShowQuests(true)}
            className="roblox-btn roblox-btn-blue flex items-center gap-1.5 text-sm px-3.5 py-2.5"
          >
            <BookOpen size={14} /> Quests
          </button>

          {/* Refresh */}
          <button onClick={() => { loadData(); loadLog(); }} className="roblox-btn roblox-btn-ghost p-2.5" title="Refresh data">
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* ── Controls bar ── */}
      <div className="roblox-card p-3 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-center gap-2 flex-1 flex-wrap">
          <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest shrink-0">Guild:</span>
          <select
            value={guild}
            onChange={e => setGuild(e.target.value)}
            className="rpg-input text-sm"
          >
            {GUILD_IDS.map(g => (
              <option key={g.id} value={g.id}>{g.emoji} {g.label}</option>
            ))}
          </select>

          <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest shrink-0 sm:ml-2">Period:</span>
          <select value={quarter} onChange={e => setQuarter(Number(e.target.value))} className="rpg-input text-sm">
            {QUARTERS.map(q => <option key={q} value={q}>Q{q}</option>)}
          </select>
          <select value={year} onChange={e => setYear(Number(e.target.value))} className="rpg-input text-sm">
            {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>

        {/* Month selector */}
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest shrink-0">Month:</span>
          <div className="flex gap-1">
            {(getQuarterMonths(quarter) as number[]).map(m => (
              <button
                key={m}
                onClick={() => setSelectedMonth(m)}
                className={cn(
                  "text-xs font-black px-3 py-1.5 rounded-xl border transition-all",
                  selectedMonth === m
                    ? "bg-primary/20 text-primary border-primary/30"
                    : "text-muted-foreground border-border hover:bg-white/5"
                )}
              >
                {MONTHS[m]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Boss Section ── */}
      {loading ? (
        <div className="roblox-card p-10 flex items-center justify-center">
          <div className="text-center">
            <div className="text-5xl mb-4 animate-bounce">⚔️</div>
            <p className="font-black text-muted-foreground">Summoning boss…</p>
          </div>
        </div>
      ) : data ? (
        <BossHealthBar score={data.score} guild={data.config} />
      ) : (
        <div className="roblox-card p-8 text-center text-muted-foreground">Failed to load. Try refreshing.</div>
      )}

      {/* ── Arena + Battle Log ── */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
          {/* KPI Input Cards */}
          <div className="lg:col-span-3 space-y-3">
            <h2 className="text-sm font-black text-muted-foreground uppercase tracking-widest">
              ⚔️ The Arena — {MONTHS[selectedMonth]} {year}
            </h2>
            {data.score.kpis.map(kpi => {
              const monthEntry = (data.rawEntries[kpi.config.key] ?? []).find(e => e.month === selectedMonth);
              return (
                <KpiInputCard
                  key={kpi.config.key}
                  kpi={kpi}
                  selectedMonth={selectedMonth}
                  existingValue={monthEntry ? monthEntry.actual_value : null}
                  onSubmit={val => handleSubmit(kpi.config.key, val)}
                  submitting={!!submitting[kpi.config.key]}
                  flash={!!flash[kpi.config.key]}
                  error={errors[kpi.config.key] ?? null}
                />
              );
            })}
          </div>

          {/* Battle Log */}
          <div className="lg:col-span-2 sticky top-4 max-h-[80vh] flex flex-col">
            <h2 className="text-sm font-black text-muted-foreground uppercase tracking-widest mb-3">
              📜 Battle Log — {year}
            </h2>
            <div className="flex-1 min-h-0 overflow-hidden rounded-2xl" style={{ maxHeight: "calc(80vh - 2rem)" }}>
              <BattleLogPanel
                log={battleLog}
                onExport={handleExport}
                canExport={canManage}
                loading={logLoading}
              />
            </div>
          </div>
        </div>
      )}

      {/* ── Quest Drawer ── */}
      <QuestDrawer
        open={showQuests}
        onClose={() => setShowQuests(false)}
        quests={quests}
        loading={questLoading}
      />
    </div>
  );
}
