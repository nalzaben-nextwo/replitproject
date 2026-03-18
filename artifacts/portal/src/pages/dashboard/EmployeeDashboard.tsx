import React, { useState } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { useListObjectives, useUpdateObjective, useGetDepartment, type Objective } from "@workspace/api-client-react";
import { RPGProgressBar } from "@/components/RPGProgressBar";
import { Loader2, Trophy, Flame, Pencil, Check, X } from "lucide-react";
import { Link } from "wouter";

export function EmployeeDashboard() {
  const { user } = useAuth();
  
  const { data: objectives, isLoading: objLoading, refetch } = useListObjectives(
    { assignedUserId: user?.id }
  );

  const { data: department } = useGetDepartment(
    user?.departmentId || 0
  );

  const updateMutation = useUpdateObjective();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState<string>("");

  const startEdit = (obj: Objective) => {
    setEditingId(obj.id);
    setEditValue(String(obj.currentValue));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditValue("");
  };

  const saveProgress = async (obj: Objective) => {
    const newValue = Number(editValue);
    if (isNaN(newValue) || newValue < 0) return;
    try {
      await updateMutation.mutateAsync({ id: obj.id, data: { currentValue: newValue } });
      setEditingId(null);
      refetch();
    } catch (err) {
      console.error(err);
    }
  };

  if (objLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }

  const kpis = objectives?.filter(o => o.type === "KPI") || [];
  const okrs = objectives?.filter(o => o.type === "OKR") || [];

  const completedCount = objectives?.filter(o => o.currentValue >= o.targetValue).length || 0;
  const totalCount = objectives?.length || 0;

  const renderObjectiveRow = (obj: Objective, type: "health" | "xp") => (
    <div key={obj.id} className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold text-foreground">{obj.title}</span>
        {editingId === obj.id ? (
          <div className="flex items-center gap-2">
            <input
              type="number"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              className="rpg-input w-24 text-sm py-1 px-2"
              min={0}
              max={obj.targetValue}
              autoFocus
            />
            <span className="text-xs text-muted-foreground">/ {obj.targetValue}</span>
            <button
              onClick={() => saveProgress(obj)}
              disabled={updateMutation.isPending}
              className="p-1 text-green-400 hover:text-green-300 transition-colors"
            >
              <Check size={14} />
            </button>
            <button
              onClick={cancelEdit}
              className="p-1 text-muted-foreground hover:text-destructive transition-colors"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <button
            onClick={() => startEdit(obj)}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors uppercase tracking-widest"
          >
            <Pencil size={12} /> Update
          </button>
        )}
      </div>
      <RPGProgressBar 
        current={obj.currentValue} 
        target={obj.targetValue} 
        type={type}
      />
    </div>
  );

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      
      <div className="rpg-panel p-8 relative overflow-hidden bg-gradient-to-br from-card to-background">
        <div className="absolute right-0 top-0 opacity-10 pointer-events-none scale-150 -translate-y-1/4 translate-x-1/4">
          <Trophy size={400} />
        </div>
        
        <div className="relative z-10">
          <h1 className="text-4xl font-display text-white mb-2">Welcome, <span className="glow-text-primary">{user?.username}</span></h1>
          <p className="text-muted-foreground flex items-center gap-2 font-bold tracking-wide uppercase text-sm">
            <Flame className="text-accent w-4 h-4" /> 
            {department?.name || "Unaligned"} Faction
          </p>

          <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-black/40 border border-white/5 rounded-lg p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-1">Quests Completed</p>
              <p className="text-3xl font-display glow-text-accent">{completedCount} <span className="text-muted-foreground text-xl">/ {totalCount}</span></p>
            </div>
            <div className="bg-black/40 border border-white/5 rounded-lg p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-1">KPIs Tracked</p>
              <p className="text-3xl font-display glow-text-secondary">{kpis.length}</p>
            </div>
            <div className="bg-black/40 border border-white/5 rounded-lg p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-1">OKRs Active</p>
              <p className="text-3xl font-display glow-text-primary">{okrs.length}</p>
            </div>
            <div className="bg-black/40 border border-white/5 rounded-lg p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-1">Success Rate</p>
              <p className="text-3xl font-display text-white">{totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0}%</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/10 pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-secondary shadow-[0_0_8px_rgba(255,0,85,0.8)]" />
            Vitals (KPIs)
          </h2>
          
          {kpis.length === 0 ? (
            <p className="text-muted-foreground text-sm italic">No vitals tracked currently.</p>
          ) : (
            <div className="space-y-6 bg-black/20 p-6 rounded-xl border border-white/5">
              {kpis.map(kpi => renderObjectiveRow(kpi, "health"))}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/10 pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent shadow-[0_0_8px_rgba(255,215,0,0.8)]" />
            Milestones (OKRs)
          </h2>
          
          {okrs.length === 0 ? (
            <p className="text-muted-foreground text-sm italic">No milestones assigned currently.</p>
          ) : (
            <div className="space-y-6 bg-black/20 p-6 rounded-xl border border-white/5">
              {okrs.map(okr => renderObjectiveRow(okr, "xp"))}
            </div>
          )}
        </div>
      </div>

      <div className="text-center">
        <Link href="/objectives" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-bold">
          View All Quests &rarr;
        </Link>
      </div>
    </div>
  );
}
