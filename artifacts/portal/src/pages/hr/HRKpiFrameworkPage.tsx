import React, { useState, useEffect, useCallback } from "react";
import { motion } from "framer-motion";
import { Search, X, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";

interface KpiTemplate {
  id: number;
  department: string;
  role: string;
  task_area: string;
  kpi_name: string;
  description: string;
  measurement_method: string;
  target: string;
  frequency: string;
  weight: number;
}

interface Department {
  id: number;
  name: string;
  description: string | null;
}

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

function KpiRow({ kpi, index }: { kpi: KpiTemplate; index: number }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <tr className={cn("border-b border-border hover:bg-white/3 cursor-pointer transition-colors", index % 2 === 0 ? "bg-white/1" : "")} onClick={() => setExpanded(e => !e)}>
        <td className="px-4 py-3 text-xs font-bold text-muted-foreground tabular-nums w-10">{index + 1}</td>
        <td className="px-4 py-3 text-sm font-bold text-foreground max-w-[160px]"><div className="line-clamp-2">{kpi.task_area}</div></td>
        <td className="px-4 py-3 text-sm text-foreground max-w-[200px]"><div className="line-clamp-2">{kpi.kpi_name}</div></td>
        <td className="px-4 py-3 text-xs text-foreground max-w-[180px] hidden md:table-cell"><div className="line-clamp-2 text-muted-foreground">{kpi.measurement_method}</div></td>
        <td className="px-4 py-3 whitespace-nowrap">
          <span className="text-xs font-black text-emerald-400 bg-emerald-500/10 px-2 py-1 rounded-lg border border-emerald-500/20">{kpi.target}</span>
        </td>
        <td className="px-4 py-3 hidden sm:table-cell"><FrequencyBadge freq={kpi.frequency} /></td>
        <td className="px-4 py-3"><WeightBar weight={kpi.weight} /></td>
        <td className="px-4 py-1 text-muted-foreground text-xs">{expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</td>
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

function KpiTable({ rows }: { rows: KpiTemplate[] }) {
  return (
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
            {rows.map((k, i) => <KpiRow key={k.id} kpi={k} index={i} />)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const DEPT_ICONS: Record<string, string> = {
  HR: "👥",
  Engineering: "⚙️",
  Finance: "💰",
  Commercial: "🤝",
  "IT Operations": "🖥️",
  "Admin & Governance": "📋",
  Legal: "⚖️",
  Audit: "🔍",
  Sales: "💼",
  "Account Management": "🤝",
  "HR Operations": "🛡️",
};

export function HRKpiFrameworkPage() {
  const [kpis, setKpis]                   = useState<KpiTemplate[]>([]);
  const [departments, setDepartments]     = useState<Department[]>([]);
  const [loading, setLoading]             = useState(true);
  const [deptFilter, setDeptFilter]       = useState<string>("All");
  const [roleFilter, setRoleFilter]       = useState<string>("All");
  const [search, setSearch]               = useState("");
  const [freqFilter, setFreq]             = useState<string>("All");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [kpiRes, deptRes] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}api/hr/kpi-templates`, { credentials: "include" }),
        fetch(`${import.meta.env.BASE_URL}api/departments`, { credentials: "include" }),
      ]);
      if (kpiRes.ok) setKpis(await kpiRes.json());
      if (deptRes.ok) setDepartments(await deptRes.json());
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Departments come from the DB; fall back to unique values in templates if API returns none
  const allDepartments: string[] = departments.length > 0
    ? departments.map(d => d.name)
    : Array.from(new Set(kpis.map(k => k.department).filter(Boolean))).sort();

  const frequencies = Array.from(new Set(kpis.map(k => k.frequency)));

  const deptKpis = deptFilter === "All" ? kpis : kpis.filter(k => k.department === deptFilter);
  const rolesInDept = Array.from(new Set(deptKpis.map(k => k.role))).sort();

  const filtered = deptKpis.filter(k => {
    if (roleFilter !== "All" && k.role !== roleFilter) return false;
    if (freqFilter !== "All" && k.frequency !== freqFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return k.task_area.toLowerCase().includes(q) || k.kpi_name.toLowerCase().includes(q) || k.description.toLowerCase().includes(q);
    }
    return true;
  });

  const totalKpis  = kpis.length;
  const totalDepts = allDepartments.length;

  // Departments that actually have KPI templates defined
  const deptsWithKpis = new Set(kpis.map(k => k.department));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-4xl text-foreground">📋 KPI Framework</h1>
        <p className="text-muted-foreground text-sm mt-1">
          {filtered.length} KPIs · {totalDepts} Department{totalDepts !== 1 ? "s" : ""} · {totalKpis} total templates
        </p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {allDepartments.map(dept => {
          const deptKpiList = kpis.filter(k => k.department === dept);
          const roles = Array.from(new Set(deptKpiList.map(k => k.role)));
          const hasKpis = deptKpiList.length > 0;
          return (
            <div key={dept}
              className={cn("roblox-card p-4 text-center transition-colors",
                hasKpis ? "cursor-pointer hover:border-primary/30" : "opacity-60")}
              onClick={() => hasKpis && (setDeptFilter(dept), setRoleFilter("All"))}>
              <p className="text-2xl mb-1">{DEPT_ICONS[dept] ?? "📁"}</p>
              <p className={cn("text-2xl font-black", hasKpis ? "text-foreground" : "text-muted-foreground")}>
                {hasKpis ? deptKpiList.length : "—"}
              </p>
              <p className="text-xs font-black uppercase tracking-wider text-muted-foreground mt-1">{dept}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {hasKpis ? `${roles.length} role${roles.length !== 1 ? "s" : ""}` : "No templates yet"}
              </p>
            </div>
          );
        })}
        <div className="roblox-card p-4 text-center">
          <p className="text-2xl mb-1">📊</p>
          <p className="text-2xl font-black text-primary">{totalKpis}</p>
          <p className="text-xs font-black uppercase tracking-wider text-muted-foreground mt-1">Total KPIs</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">All departments</p>
        </div>
        <div className="roblox-card p-4 text-center">
          <p className="text-2xl mb-1">🕐</p>
          <p className="text-2xl font-black text-amber-400">Monthly</p>
          <p className="text-xs font-black uppercase tracking-wider text-muted-foreground mt-1">Most Common</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">Frequency</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        {/* Department tabs */}
        <div className="flex flex-wrap rounded-xl border border-border overflow-hidden">
          {(["All", ...allDepartments]).map(d => (
            <button key={d} onClick={() => { setDeptFilter(d); setRoleFilter("All"); }}
              className={cn("px-3 py-2 text-xs font-black transition-colors",
                deptFilter === d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5",
                d !== "All" && !deptsWithKpis.has(d) ? "opacity-50" : "")}>
              {d === "All" ? "All Depts" : `${DEPT_ICONS[d] ?? "📁"} ${d}`}
            </button>
          ))}
        </div>

        {/* Role tabs (when dept selected and has multiple roles) */}
        {deptFilter !== "All" && rolesInDept.length > 1 && (
          <div className="flex rounded-xl border border-border overflow-hidden">
            <button onClick={() => setRoleFilter("All")}
              className={cn("px-3 py-2 text-xs font-black transition-colors",
                roleFilter === "All" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
              All Roles
            </button>
            {rolesInDept.map(r => (
              <button key={r} onClick={() => setRoleFilter(r)}
                className={cn("px-3 py-2 text-xs font-black transition-colors",
                  roleFilter === r ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/5")}>
                {r}
              </button>
            ))}
          </div>
        )}

        {/* Frequency filter */}
        <select className="rpg-input w-auto text-sm" value={freqFilter} onChange={e => setFreq(e.target.value)}>
          <option value="All">All Frequencies</option>
          {frequencies.map(f => <option key={f}>{f}</option>)}
        </select>

        {/* Search */}
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className="rpg-input pl-9 text-sm" placeholder="Search task, KPI name, description…" value={search} onChange={e => setSearch(e.target.value)} />
          {search && <button className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" onClick={() => setSearch("")}><X size={13} /></button>}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><div className="text-4xl animate-bounce">📋</div></div>
      ) : deptFilter !== "All" && !deptsWithKpis.has(deptFilter) ? (
        /* Department selected but no templates yet */
        <div className="roblox-card p-16 text-center text-muted-foreground">
          <div className="text-5xl mb-3">{DEPT_ICONS[deptFilter] ?? "📁"}</div>
          <p className="font-black text-foreground">{deptFilter}</p>
          <p className="text-sm mt-2">No KPI templates defined for this department yet.</p>
          <p className="text-xs mt-1 text-muted-foreground">Templates can be added by updating the KPI seed data.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="roblox-card p-16 text-center text-muted-foreground">
          <div className="text-5xl mb-3">🔍</div>
          <p className="font-black">No KPIs found</p>
          <p className="text-sm mt-1">Try adjusting your filters</p>
        </div>
      ) : roleFilter !== "All" || deptFilter !== "All" ? (
        /* Single role / filtered view */
        <div className="space-y-4">
          {roleFilter !== "All" ? (
            <KpiTable rows={filtered} />
          ) : (
            rolesInDept.map(role => {
              const roleRows = filtered.filter(k => k.role === role);
              if (roleRows.length === 0) return null;
              return (
                <div key={role}>
                  <div className="flex items-center gap-3 mb-2">
                    <h2 className="text-lg font-black text-foreground">{role}</h2>
                    <span className="text-xs font-black bg-white/5 border border-border text-muted-foreground px-2 py-0.5 rounded-full">
                      {roleRows.length} KPIs · {roleRows.reduce((s, k) => s + k.weight, 0)}% weight
                    </span>
                  </div>
                  <KpiTable rows={roleRows} />
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* All departments view — show all real depts, group by dept then role */
        <div className="space-y-8">
          {allDepartments.map(dept => {
            const deptRows = filtered.filter(k => k.department === dept);
            if (deptRows.length === 0) return null;
            const deptRoles = Array.from(new Set(deptRows.map(k => k.role)));
            return (
              <div key={dept}>
                <div className="flex items-center gap-3 mb-4">
                  <h2 className="text-2xl font-black text-foreground">{DEPT_ICONS[dept] ?? "📁"} {dept}</h2>
                  <span className="text-xs font-black bg-white/5 border border-border text-muted-foreground px-2 py-0.5 rounded-full">
                    {deptRows.length} KPIs
                  </span>
                </div>
                <div className="space-y-4">
                  {deptRoles.map(role => {
                    const roleRows = deptRows.filter(k => k.role === role);
                    return (
                      <div key={role}>
                        <div className="flex items-center gap-3 mb-2">
                          <h3 className="text-base font-black text-foreground">{role}</h3>
                          <span className="text-xs font-black bg-white/5 border border-border text-muted-foreground px-2 py-0.5 rounded-full">
                            {roleRows.length} KPIs · {roleRows.reduce((s, k) => s + k.weight, 0)}% weight
                          </span>
                        </div>
                        <KpiTable rows={roleRows} />
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
