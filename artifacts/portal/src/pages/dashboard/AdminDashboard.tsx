import React from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { useListObjectives, useListUsers, useListDepartments, useListDocuments } from "@workspace/api-client-react";
import { RPGProgressBar } from "@/components/RPGProgressBar";
import { Loader2, Trophy, Shield, Users, Scroll, Target, Crown } from "lucide-react";
import { Link } from "wouter";

export function AdminDashboard() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const deptFilter = !isAdmin && user?.departmentId ? user.departmentId : undefined;

  const { data: objectives, isLoading: objLoading } = useListObjectives({ departmentId: deptFilter });
  const { data: allUsers } = useListUsers({ departmentId: deptFilter });
  const { data: departments } = useListDepartments();
  const { data: documents } = useListDocuments({ departmentId: deptFilter });

  if (objLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }

  const kpis = objectives?.filter(o => o.type === "KPI") || [];
  const okrs = objectives?.filter(o => o.type === "OKR") || [];
  const completedCount = objectives?.filter(o => o.currentValue >= o.targetValue).length || 0;
  const totalCount = objectives?.length || 0;
  const completionRate = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">

      <div className="rpg-panel p-8 relative overflow-hidden bg-gradient-to-br from-card to-background">
        <div className="absolute right-0 top-0 opacity-10 pointer-events-none scale-150 -translate-y-1/4 translate-x-1/4">
          <Crown size={400} />
        </div>

        <div className="relative z-10">
          <h1 className="text-4xl font-display text-white mb-2">
            Welcome, <span className="glow-text-primary">{user?.username}</span>
          </h1>
          <p className="text-muted-foreground flex items-center gap-2 font-bold tracking-wide uppercase text-sm">
            <Shield className="text-accent w-4 h-4" />
            {isAdmin ? "Guild Master" : "Faction Leader"} &mdash; {user?.role.replace("_", " ")}
          </p>

          <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-black/40 border border-white/5 rounded-lg p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-1">Quests Active</p>
              <p className="text-3xl font-display glow-text-accent">{totalCount}</p>
            </div>
            <div className="bg-black/40 border border-white/5 rounded-lg p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-1">Completed</p>
              <p className="text-3xl font-display glow-text-primary">{completedCount}</p>
            </div>
            <div className="bg-black/40 border border-white/5 rounded-lg p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-1">Guild Members</p>
              <p className="text-3xl font-display text-white">{allUsers?.length || 0}</p>
            </div>
            <div className="bg-black/40 border border-white/5 rounded-lg p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-1">Success Rate</p>
              <p className="text-3xl font-display glow-text-secondary">{completionRate}%</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        <Link href="/objectives" className="rpg-panel p-6 group hover:border-secondary/50 transition-all cursor-pointer">
          <div className="flex items-center gap-3 mb-4">
            <Target className="text-secondary w-6 h-6 group-hover:drop-shadow-[0_0_8px_rgba(255,0,85,0.8)]" />
            <h3 className="font-display text-lg text-white">Quests</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">Manage KPIs and OKRs</p>
          <RPGProgressBar current={completedCount} target={Math.max(totalCount, 1)} type="xp" showConfettiOnComplete={false} />
        </Link>

        <Link href="/users" className="rpg-panel p-6 group hover:border-primary/50 transition-all cursor-pointer">
          <div className="flex items-center gap-3 mb-4">
            <Users className="text-primary w-6 h-6 group-hover:drop-shadow-[0_0_8px_rgba(0,255,255,0.8)]" />
            <h3 className="font-display text-lg text-white">Guild Members</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">View and manage users</p>
          <p className="text-2xl font-display glow-text-primary">{allUsers?.length || 0} <span className="text-sm text-muted-foreground">heroes</span></p>
        </Link>

        <Link href="/documents" className="rpg-panel p-6 group hover:border-accent/50 transition-all cursor-pointer">
          <div className="flex items-center gap-3 mb-4">
            <Scroll className="text-accent w-6 h-6 group-hover:drop-shadow-[0_0_8px_rgba(255,215,0,0.8)]" />
            <h3 className="font-display text-lg text-white">Guild Lore</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">Policies & procedures</p>
          <p className="text-2xl font-display glow-text-accent">{documents?.length || 0} <span className="text-sm text-muted-foreground">scrolls</span></p>
        </Link>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/10 pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-secondary shadow-[0_0_8px_rgba(255,0,85,0.8)]" />
            Guild Vitals (KPIs)
          </h2>

          {kpis.length === 0 ? (
            <p className="text-muted-foreground text-sm italic">No KPIs tracked currently.</p>
          ) : (
            <div className="space-y-6 bg-black/20 p-6 rounded-xl border border-white/5">
              {kpis.slice(0, 5).map(kpi => (
                <div key={kpi.id}>
                  <RPGProgressBar
                    current={kpi.currentValue}
                    target={kpi.targetValue}
                    label={kpi.title}
                    type="health"
                    showConfettiOnComplete={false}
                  />
                </div>
              ))}
              {kpis.length > 5 && (
                <Link href="/objectives" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-bold">
                  View all {kpis.length} KPIs →
                </Link>
              )}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/10 pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent shadow-[0_0_8px_rgba(255,215,0,0.8)]" />
            Milestones (OKRs)
          </h2>

          {okrs.length === 0 ? (
            <p className="text-muted-foreground text-sm italic">No OKRs tracked currently.</p>
          ) : (
            <div className="space-y-6 bg-black/20 p-6 rounded-xl border border-white/5">
              {okrs.slice(0, 5).map(okr => (
                <div key={okr.id}>
                  <RPGProgressBar
                    current={okr.currentValue}
                    target={okr.targetValue}
                    label={okr.title}
                    type="xp"
                    showConfettiOnComplete={false}
                  />
                </div>
              ))}
              {okrs.length > 5 && (
                <Link href="/objectives" className="text-xs text-accent hover:text-accent/80 uppercase tracking-widest font-bold">
                  View all {okrs.length} OKRs →
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
