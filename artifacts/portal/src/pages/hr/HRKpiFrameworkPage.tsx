import React, { useState, useEffect, useCallback } from "react";
import { motion } from "framer-motion";
import { Search, X, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────
interface KpiTemplate {
  id: number;
  role: string;
  task_area: string;
  kpi_name: string;
  description: string;
  measurement_method: string;
  target: string;
  frequency: string;
  weight: number;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function WeightBar({ weight, max = 10 }: { weight: number; max?: number }) {
  const pct = Math.min(100, (weight / max) * 100);
  const color = weight >= 7 ? "bg-red-500" : weight >= 5 ? "bg-amber-500" : weight >= 3 ? "bg-primary" : "bg-emerald-500";
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 rounded-full bg-white/10 overflow-hidden">
        <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${pct}%` }} />
      </div>
      <span className={cn("text-xs font-black tabular-nums", weight >= 7 ? "text-red-400" : weight >= 5 ? "text-amber-400" : weight >= 3 ? "text-primary" : "text-emerald-400")}>
        {weight}%
      </span>
    </div>
  );
}

function FrequencyBadge({ freq }: { freq: string }) {
  const color = {
    Daily: "bg-red-500/15 text-red-400 border-red-500/25",
    Weekly: "bg-amber-500/15 text-amber-400 border-amber-500/25",
    Monthly: "bg-blue-500/15 text-blue-400 border-blue-500/25",
    Quarterly: "bg-violet-500/15 text-violet-400 border-violet-500/25",
    Annual: "bg-emerald-500/15 text-emerald-400 border-emerald-500/25",
  }[freq] ?? "bg-white/5 text-muted-foreground border-border";
  return <span className={cn("text-[10px] font-black px-2 py-0.5 rounded-full border whitespace-nowrap", color)}>{freq}</span>;
}

// ─── KPI Row ──────────────────────────────────────────────────────────────────
function KpiRow({ kpi, index }: { kpi: KpiTemplate; index: number }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <>
      <tr
        className={cn("border-b border-border hover:bg-white/3 cursor-pointer transition-colors", index % 2 === 0 ? "bg-white/1" : "")}
        onClick={() => setExpanded(e => !e)}
      >
        <td className="px-4 py-3 text-xs font-bold text-muted-foreground tabular-nums w-10">{index + 1}</td>
        <td className="px-4 py-3 text-sm font-bold text-foreground max-w-[160px]">
          <div className="line-clamp-2">{kpi.task_area}</div>
        </td>
        <td className="px-4 py-3 text-sm text-foreground max-w-[200px]">
          <div className="line-clamp-2">{kpi.kpi_name}</div>
        </td>
        <td className="px-4 py-3 text-xs text-foreground max-w-[180px] hidden md:table-cell">
          <div className="line-clamp-2 text-muted-foreground">{kpi.measurement_method}</div>
        </td>
        <td className="px-4 py-3 whitespace-nowrap">
          <span className="text-xs font-black text-emerald-400 bg-emerald-500/10 px-2 py-1 rounded-lg border border-emerald-500/20">{kpi.target}</span>
        </td>
        <td className="px-4 py-3 hidden sm:table-cell">
          <FrequencyBadge freq={kpi.frequency} />
        </td>
        <td className="px-4 py-3">
          <WeightBar weight={kpi.weight} />
        </td>
        <td className="px-4 py-1 text-muted-foreground text-xs">
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </td>
      </tr>
      {expanded && (
        <tr className="bg-white/2 border-b border-border">
          <td colSpan={8} className="px-4 py-3">
            <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="text-sm text-muted-foreground space-y-1.5">
              <p><span className="text-foreground font-bold">Description: </span>{kpi.description}</p>
              <p><span className="text-foreground font-bold">Measurement: </span>{kpi.measurement_method}</p>
              <p className="sm:hidden"><span className="text-foreground font-bold">Frequency: </span>{kpi.frequency}</p>
            </motion.div>
          </td>
        </tr>
      )}
    </>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export function HRKpiFrameworkPage() {
  const [kpis, setKpis]         = useState<KpiTemplate[]>([]);
  const [loading, setLoading]   = useState(true);
  const [role, setRole]         = useState<"All" | "Senior HR" | "Mid HR">("All");
  const [search, setSearch]     = useState("");
  const [freqFilter, setFreq]   = useState<string>("All");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = role !== "All" ? `?role=${encodeURIComponent(role)}` : "";
      const res = await fetch(`${import.meta.env.BASE_URL}api/hr/kpi-templates${params}`, { credentials: "include" });
      if (res.ok) setKpis(await res.json());
    } finally { setLoading(false); }
  }, [role]);

  useEffect(() => { load(); }, [load]);

  const frequencies = Array.from(new Set(kpis.map(k => k.frequency)));

  const filtered = kpis.filter(k => {
    if (freqFilter !== "All" && k.frequency !== freqFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return k.task_area.toLowerCase().includes(q) || k.kpi_name.toLowerCase().includes(q) || k.description.toLowerCase().includes(q);
    }
    return true;
  });

  // Grouped by role for "All" view
  const bySenior = filtered.filter(k => k.role === "Senior HR");
  const byMid    = filtered.filter(k => k.role === "Mid HR");

  const totalWeight = filtered.reduce((s, k) => s + (role !== "All" ? k.weight : 0), 0);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-4xl text-foreground">📋 KPI Framework</h1>
        <p className="text-muted-foreground text-sm mt-1">
          {filtered.length} KPIs · Manar (Senior HR) & Sahar (Mid HR) · 2026
        </p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="roblox-card p-4 text-center">
          <p className="text-3xl font-black text-foreground">33</p>
          <p className="text-xs font-black uppercase tracking-wider text-muted-foreground mt-1">Senior HR KPIs</p>
        </div>
        <div className="roblox-card p-4 text-center">
          <p className="text-3xl font-black text-foreground">25</p>
          <p className="text-xs font-black uppercase tracking-wider text-muted-foreground mt-1">Mid HR KPIs</p>
        </div>
        <div className="roblox-card p-4 text-center">
          <p className="text-3xl font-black text-primary">100%</p>
          <p className="text-xs font-black uppercase tracking-wider text-muted-foreground mt-1">Total Weight</p>
        </div>
        <div className="roblox-card p-4 text-center">
          <p className="text-3xl font-black text-amber-400">Monthly</p>
          <p className="text-xs font-black uppercase tracking-wider text-muted-foreground mt-1">Most Common</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        {/* Role tabs */}
        <div className="flex rounded-xl border border-border overflow-hidden">
          {(["All", "Senior HR", "Mid HR"] as const).map(r => (
            <button
              key={r}
              onClick={() => setRole(r)}
              className={cn("px-4 py-2 text-xs font-black transition-colors",
                role === r ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5"
              )}
            >
              {r === "All" ? "All Roles" : r}
            </button>
          ))}
        </div>

        {/* Frequency filter */}
        <select className="rpg-input w-auto text-sm" value={freqFilter} onChange={e => setFreq(e.target.value)}>
          <option value="All">All Frequencies</option>
          {frequencies.map(f => <option key={f}>{f}</option>)}
        </select>

        {/* Search */}
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            className="rpg-input pl-9 text-sm"
            placeholder="Search task, KPI name, description…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && <button className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" onClick={() => setSearch("")}><X size={13} /></button>}
        </div>
      </div>

      {/* Weight indicator when single role */}
      {role !== "All" && filtered.length > 0 && (
        <div className="roblox-card p-3 flex items-center gap-3">
          <div className="flex-1 h-3 rounded-full bg-white/10 overflow-hidden">
            <div
              className={cn("h-full rounded-full transition-all", totalWeight >= 100 ? "bg-emerald-500" : "bg-primary")}
              style={{ width: `${Math.min(100, totalWeight)}%` }}
            />
          </div>
          <span className="font-black text-sm text-foreground whitespace-nowrap">
            Total Weight: <span className={totalWeight === 100 ? "text-emerald-400" : "text-amber-400"}>{totalWeight}%</span>
          </span>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-20"><div className="text-4xl animate-bounce">📋</div></div>
      ) : filtered.length === 0 ? (
        <div className="roblox-card p-16 text-center text-muted-foreground">
          <div className="text-5xl mb-3">🔍</div>
          <p className="font-black">No KPIs found</p>
          <p className="text-sm mt-1">Try adjusting your filters</p>
        </div>
      ) : role !== "All" ? (
        /* Single role table */
        <div className="roblox-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-border bg-white/3">
                  <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground w-10">#</th>
                  <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Task / Responsibility</th>
                  <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">KPI Name</th>
                  <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground hidden md:table-cell">Measurement</th>
                  <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Target</th>
                  <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground hidden sm:table-cell">Frequency</th>
                  <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Weight</th>
                  <th className="px-4 py-1 w-8" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((k, i) => <KpiRow key={k.id} kpi={k} index={i} />)}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Both roles — split sections */
        <div className="space-y-6">
          {[["Senior HR", bySenior, "👩‍💼"], ["Mid HR", byMid, "👤"]] .map(([roleLabel, rows, icon]) => (
            rows.length > 0 && (
              <div key={roleLabel as string}>
                <div className="flex items-center gap-3 mb-3">
                  <h2 className="text-lg font-black text-foreground">{icon as string} {roleLabel as string}</h2>
                  <span className="text-xs font-black bg-white/5 border border-border text-muted-foreground px-2 py-0.5 rounded-full">
                    {(rows as KpiTemplate[]).length} KPIs · {(rows as KpiTemplate[]).reduce((s,k)=>s+k.weight,0)}% weight
                  </span>
                </div>
                <div className="roblox-card overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="border-b border-border bg-white/3">
                          <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground w-10">#</th>
                          <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Task / Responsibility</th>
                          <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">KPI Name</th>
                          <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground hidden md:table-cell">Measurement</th>
                          <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Target</th>
                          <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground hidden sm:table-cell">Frequency</th>
                          <th className="px-4 py-3 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Weight</th>
                          <th className="px-4 py-1 w-8" />
                        </tr>
                      </thead>
                      <tbody>
                        {(rows as KpiTemplate[]).map((k, i) => <KpiRow key={k.id} kpi={k} index={i} />)}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )
          ))}
        </div>
      )}
    </div>
  );
}
