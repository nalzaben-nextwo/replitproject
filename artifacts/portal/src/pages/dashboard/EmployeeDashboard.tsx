import React from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { useListObjectives, useGetDepartment } from "@workspace/api-client-react";
import { RPGProgressBar } from "@/components/RPGProgressBar";
import { Loader2, Trophy, Flame } from "lucide-react";

export function EmployeeDashboard() {
  const { user } = useAuth();
  
  const { data: objectives, isLoading: objLoading } = useListObjectives(
    { assignedUserId: user?.id },
    { query: { enabled: !!user?.id } }
  );

  const { data: department } = useGetDepartment(
    user?.departmentId || 0,
    { query: { enabled: !!user?.departmentId } }
  );

  if (objLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }

  const kpis = objectives?.filter(o => o.type === "KPI") || [];
  const okrs = objectives?.filter(o => o.type === "OKR") || [];

  const completedCount = objectives?.filter(o => o.currentValue >= o.targetValue).length || 0;
  const totalCount = objectives?.length || 0;

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      
      {/* Hero Header */}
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
            {/* Add more stats if needed */}
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        {/* KPIs (Health/Stats) */}
        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/10 pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-secondary shadow-[0_0_8px_rgba(255,0,85,0.8)]" />
            Vitals (KPIs)
          </h2>
          
          {kpis.length === 0 ? (
            <p className="text-muted-foreground text-sm italic">No vitals tracked currently.</p>
          ) : (
            <div className="space-y-6 bg-black/20 p-6 rounded-xl border border-white/5">
              {kpis.map(kpi => (
                <div key={kpi.id}>
                  <RPGProgressBar 
                    current={kpi.currentValue} 
                    target={kpi.targetValue} 
                    label={kpi.title}
                    type="health"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* OKRs (XP/Levels) */}
        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/10 pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent shadow-[0_0_8px_rgba(255,215,0,0.8)]" />
            Milestones (OKRs)
          </h2>
          
          {okrs.length === 0 ? (
            <p className="text-muted-foreground text-sm italic">No milestones assigned currently.</p>
          ) : (
            <div className="space-y-6 bg-black/20 p-6 rounded-xl border border-white/5">
              {okrs.map(okr => (
                <div key={okr.id}>
                  <RPGProgressBar 
                    current={okr.currentValue} 
                    target={okr.targetValue} 
                    label={okr.title}
                    type="xp"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
