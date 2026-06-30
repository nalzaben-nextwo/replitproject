import React, { useEffect, useState, useCallback } from "react";
import { Loader2, UserPlus, UserMinus, ArrowDownUp, Download, RefreshCw } from "lucide-react";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

interface Person { id: number; name: string; branch: string; date: string; type?: "Resignation" | "Termination"; }
interface Report {
  year: number; quarter: number; scope: "cohort" | "all"; start: string; end: string; asOf: string;
  hires: Person[]; leavers: Person[];
  hiresCount: number; resignationsCount: number; terminationsCount: number; leftCount: number; net: number;
}

function toCsv(rows: string[][]): string {
  return rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
}
function downloadCsv(name: string, text: string) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export function HeadcountPage() {
  const now = new Date();
  const [year, setYear]       = useState(now.getFullYear());
  const [quarter, setQuarter] = useState(Math.ceil((now.getMonth() + 1) / 3));
  const [scope, setScope]     = useState<"cohort" | "all">("cohort");
  const [inPayroll, setInPayroll] = useState(false);
  const [data, setData]       = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const r = await fetch(`${API}/api/hr-ops/headcount?year=${year}&quarter=${quarter}&scope=${scope}&payroll=${inPayroll ? 1 : 0}`, { credentials: "include" });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || "Failed to load"); }
      setData(await r.json());
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to load"); setData(null); }
    finally { setLoading(false); }
  }, [year, quarter, scope, inPayroll]);
  useEffect(() => { load(); }, [load]);

  const exportCsv = () => {
    if (!data) return;
    const rows: string[][] = [["Status", "Name", "Branch", "Date", "Category"]];
    data.hires.forEach(h => rows.push(["Hired", h.name, h.branch, h.date, "New Joiner"]));
    data.leavers.forEach(l => rows.push(["Left", l.name, l.branch, l.date, l.type || ""]));
    downloadCsv(`joiners-leavers-${data.year}-Q${data.quarter}-${data.scope}.csv`, toCsv(rows));
  };

  const cards = data ? [
    { label: "Hired",      value: String(data.hiresCount),        color: "#4ade80", icon: <UserPlus size={18} /> },
    { label: "Resigned",   value: String(data.resignationsCount), color: "#fb923c", icon: <UserMinus size={18} /> },
    { label: "Terminated", value: String(data.terminationsCount), color: "#f87171", icon: <UserMinus size={18} /> },
    { label: "Total Left", value: String(data.leftCount),         color: "#f87171", icon: <UserMinus size={18} /> },
    { label: "Net Change", value: (data.net >= 0 ? "+" : "") + data.net, color: data.net >= 0 ? "#4ade80" : "#f87171", icon: <ArrowDownUp size={18} /> },
  ] : [];

  return (
    <div className="space-y-5 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl text-foreground">Joiners &amp; Leavers</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Hires and departures from Odoo &middot; Q{quarter} {year} &middot; {scope === "cohort" ? "client cohort" : "all Odoo"}{inPayroll ? " · in payroll" : ""}</p>
        </div>
        <button onClick={exportCsv} disabled={!data}
          className="roblox-btn flex items-center gap-2 text-sm self-start disabled:opacity-50">
          <Download size={14} /> Export CSV
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <select className="rpg-input text-sm py-2" value={year} onChange={e => setYear(Number(e.target.value))}>
          {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <div className="flex rounded-xl border border-border overflow-hidden">
          {[1, 2, 3, 4].map(q => (
            <button key={q} onClick={() => setQuarter(q)}
              className={`px-4 py-2 text-xs font-black transition-colors ${quarter === q ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-white/5"}`}>Q{q}</button>
          ))}
        </div>
        <div className="flex rounded-xl border border-border overflow-hidden">
          {(["cohort", "all"] as const).map(s => (
            <button key={s} onClick={() => setScope(s)}
              className={`px-4 py-2 text-xs font-black transition-colors ${scope === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-white/5"}`}>
              {s === "cohort" ? "Client cohort" : "All Odoo"}</button>
          ))}
        </div>
        <button onClick={() => setInPayroll(v => !v)}
          className={`px-4 py-2 text-xs font-black rounded-xl border transition-colors ${inPayroll ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:bg-white/5"}`}>
          In payroll only</button>
        <button onClick={load} className="roblox-btn flex items-center gap-1.5 text-xs py-2"><RefreshCw size={12} /> Refresh</button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
      ) : error ? (
        <div className="roblox-card py-12 text-center text-destructive font-bold">{error}</div>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {cards.map(c => (
              <div key={c.label} className="roblox-card p-4">
                <div className="flex items-center gap-2 mb-1" style={{ color: c.color }}>{c.icon}
                  <span className="text-[10px] font-black uppercase tracking-wider">{c.label}</span></div>
                <div className="text-3xl font-black" style={{ color: c.color }}>{c.value}</div>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <PeopleTable title="New Hires" color="#4ade80" people={data.hires} dateLabel="Joined" showType={false} />
            <PeopleTable title="Leavers"   color="#f87171" people={data.leavers} dateLabel="Last day" showType={true} />
          </div>
        </>
      ) : null}
    </div>
  );
}

function PeopleTable({ title, color, people, dateLabel, showType }: {
  title: string; color: string; people: Person[]; dateLabel: string; showType: boolean;
}) {
  return (
    <div className="roblox-card overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
        <span className="font-black text-sm" style={{ color }}>{title}</span>
        <span className="text-[10px] font-black px-2 py-0.5 rounded-full" style={{ background: `${color}22`, color }}>{people.length}</span>
      </div>
      {people.length === 0 ? (
        <div className="py-10 text-center text-xs text-muted-foreground">None this quarter.</div>
      ) : (
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card">
              <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="text-left font-black px-4 py-2">Name</th>
                <th className="text-left font-black px-3 py-2">Branch</th>
                <th className="text-left font-black px-3 py-2">{dateLabel}</th>
                {showType && <th className="text-left font-black px-3 py-2">Type</th>}
              </tr>
            </thead>
            <tbody>
              {people.map(p => (
                <tr key={p.id} className="border-t border-border/40 hover:bg-white/[0.03]">
                  <td className="px-4 py-2 font-bold text-foreground">{p.name}</td>
                  <td className="px-3 py-2 text-muted-foreground">{p.branch}</td>
                  <td className="px-3 py-2 font-mono text-xs text-foreground">{p.date}</td>
                  {showType && <td className="px-3 py-2">
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full"
                      style={p.type === "Termination" ? { background: "#f8717122", color: "#f87171" } : { background: "#fb923c22", color: "#fb923c" }}>
                      {p.type}</span></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
