import React from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { useListObjectives, useListUsers, useListDepartments, useListDocuments } from "@workspace/api-client-react";
import { RPGProgressBar } from "@/components/RPGProgressBar";
import { Loader2, TrendingUp, Shield, Users, FolderOpen, Target, BarChart3 } from "lucide-react";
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
        <div className="absolute right-0 top-0 opacity-[0.04] pointer-events-none scale-150 -translate-y-1/4 translate-x-1/4">
          <BarChart3 size={400} />
        </div>

        <div className="relative z-10">
          <h1 className="text-4xl font-display text-white mb-2">
            Welcome, <span className="text-primary">{user?.username}</span>
          </h1>
          <p className="text-muted-foreground flex items-center gap-2 font-semibold tracking-wide uppercase text-sm">
            <Shield className="text-primary w-4 h-4" />
            {isAdmin ? "Super Admin" : "Manager"} &mdash; {user?.role.replace("_", " ")}
          </p>

          <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Active Objectives</p>
              <p className="text-3xl font-display text-accent">{totalCount}</p>
            </div>
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Completed</p>
              <p className="text-3xl font-display text-primary">{completedCount}</p>
            </div>
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Team Members</p>
              <p className="text-3xl font-display text-white">{allUsers?.length || 0}</p>
            </div>
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Success Rate</p>
              <p className="text-3xl font-display text-primary">{completionRate}%</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        <Link href="/objectives" className="rpg-panel p-6 group hover:border-primary/30 transition-all cursor-pointer">
          <div className="flex items-center gap-3 mb-4">
            <Target className="text-primary w-6 h-6" />
            <h3 className="font-display text-lg text-white">Objectives</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">Manage KPIs and OKRs</p>
          <RPGProgressBar current={completedCount} target={Math.max(totalCount, 1)} type="xp" showConfettiOnComplete={false} />
        </Link>

        <Link href="/users" className="rpg-panel p-6 group hover:border-primary/30 transition-all cursor-pointer">
          <div className="flex items-center gap-3 mb-4">
            <Users className="text-primary w-6 h-6" />
            <h3 className="font-display text-lg text-white">Team Members</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">View and manage users</p>
          <p className="text-2xl font-display text-primary">{allUsers?.length || 0} <span className="text-sm text-muted-foreground">members</span></p>
        </Link>

        <Link href="/documents" className="rpg-panel p-6 group hover:border-primary/30 transition-all cursor-pointer">
          <div className="flex items-center gap-3 mb-4">
            <FolderOpen className="text-primary w-6 h-6" />
            <h3 className="font-display text-lg text-white">Documents</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">Policies & procedures</p>
          <p className="text-2xl font-display text-primary">{documents?.length || 0} <span className="text-sm text-muted-foreground">documents</span></p>
        </Link>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/[0.06] pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-primary" />
            KPIs
          </h2>

          {kpis.length === 0 ? (
            <p className="text-muted-foreground text-sm">No KPIs tracked currently.</p>
          ) : (
            <div className="space-y-6 bg-black/15 p-6 rounded-xl border border-white/[0.04]">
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
                <Link href="/objectives" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-semibold">
                  View all {kpis.length} KPIs →
                </Link>
              )}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/[0.06] pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent" />
            OKRs
          </h2>

          {okrs.length === 0 ? (
            <p className="text-muted-foreground text-sm">No OKRs tracked currently.</p>
          ) : (
            <div className="space-y-6 bg-black/15 p-6 rounded-xl border border-white/[0.04]">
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
                <Link href="/objectives" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-semibold">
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
