import React, { useState } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { useListObjectives, useUpdateObjective, useGetDepartment, useUpdateMyProfile, type Objective } from "@workspace/api-client-react";
import { RPGProgressBar } from "@/components/RPGProgressBar";
import { Loader2, TrendingUp, Briefcase, Pencil, Check, X, Flame } from "lucide-react";
import { Link } from "wouter";
import { Modal } from "@/components/Modal";
import { cn } from "@/lib/utils";

const AVAILABLE_AVATARS = ["🧙", "🦸", "🥷", "🧑‍🚀", "🧑‍💻", "🦊", "🐉", "🦄", "🤖", "🧜"];
const AVAILABLE_TITLES = [
  "Newbie", "Policy Paladin", "OKR Wizard", "KPI Hunter", "Goal Getter",
  "Streak Master", "Document Dragon", "Hype Machine", "Level Leaper", "Quest Crusher",
];

export function EmployeeDashboard() {
  const { user } = useAuth();
  
  const { data: objectives, isLoading: objLoading, refetch } = useListObjectives(
    { assignedUserId: user?.id }
  );

  const { data: department } = useGetDepartment(user?.departmentId || 0);

  const updateMutation = useUpdateObjective();
  const updateProfileMutation = useUpdateMyProfile();

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState<string>("");
  const [profileOpen, setProfileOpen] = useState(false);
  const [selectedAvatar, setSelectedAvatar] = useState(user?.avatarEmoji || "🧑‍💻");
  const [selectedTitle, setSelectedTitle] = useState(user?.title || "Newbie");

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

  const saveProfile = async () => {
    try {
      await updateProfileMutation.mutateAsync({ data: { avatarEmoji: selectedAvatar, title: selectedTitle } });
      setProfileOpen(false);
    } catch (err) {
      console.error(err);
    }
  };

  const openProfile = () => {
    setSelectedAvatar(user?.avatarEmoji || "🧑‍💻");
    setSelectedTitle(user?.title || "Newbie");
    setProfileOpen(true);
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
        <span className="text-sm font-semibold text-foreground">{obj.title}</span>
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
            <button onClick={() => saveProgress(obj)} disabled={updateMutation.isPending} className="p-1 text-green-400 hover:text-green-300">
              <Check size={14} />
            </button>
            <button onClick={cancelEdit} className="p-1 text-muted-foreground hover:text-destructive">
              <X size={14} />
            </button>
          </div>
        ) : (
          <button onClick={() => startEdit(obj)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors uppercase tracking-widest">
            <Pencil size={12} /> Update
          </button>
        )}
      </div>
      <RPGProgressBar current={obj.currentValue} target={obj.targetValue} type={type} />
    </div>
  );

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      
      <div className="rpg-panel p-8 relative overflow-hidden bg-gradient-to-br from-card to-background">
        <div className="absolute right-0 top-0 opacity-[0.04] pointer-events-none scale-150 -translate-y-1/4 translate-x-1/4">
          <TrendingUp size={400} />
        </div>
        
        <div className="relative z-10">
          <div className="flex items-start gap-5 mb-6">
            <button
              onClick={openProfile}
              className="text-5xl w-20 h-20 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center hover:bg-primary/15 hover:border-primary/30 transition-all hover:scale-105 active:scale-95 shrink-0"
              title="Customize avatar"
            >
              {user?.avatarEmoji || "🧑‍💻"}
            </button>
            <div>
              <h1 className="text-4xl font-display text-white mb-1">
                Welcome, <span className="text-primary">{user?.username}</span>
              </h1>
              <p className="text-xs uppercase tracking-widest text-accent font-bold mb-2">
                {user?.title || "Newbie"}
              </p>
              <p className="text-muted-foreground flex items-center gap-2 font-semibold tracking-wide uppercase text-sm">
                <Briefcase className="text-primary w-4 h-4" /> 
                {department?.name || "Unassigned"} Department
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Completed</p>
              <p className="text-3xl font-display text-accent">{completedCount} <span className="text-muted-foreground text-xl">/ {totalCount}</span></p>
            </div>
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">KPIs</p>
              <p className="text-3xl font-display text-primary">{kpis.length}</p>
            </div>
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">OKRs</p>
              <p className="text-3xl font-display text-primary">{okrs.length}</p>
            </div>
            <div className="bg-black/20 border border-white/[0.06] rounded-xl p-4 text-center">
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1">Success</p>
              <p className="text-3xl font-display text-white">{totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0}%</p>
            </div>
            <div className={cn(
              "bg-black/20 border rounded-xl p-4 text-center",
              (user?.currentStreak || 0) > 0 ? "border-orange-500/30 bg-orange-500/5" : "border-white/[0.06]"
            )}>
              <p className="text-xs uppercase tracking-widest text-muted-foreground font-semibold mb-1 flex items-center justify-center gap-1">
                <Flame size={10} className="text-orange-400" /> Streak
              </p>
              <p className="text-3xl font-display text-orange-400">{user?.currentStreak || 0}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/[0.06] pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-primary" />
            My KPIs
          </h2>
          {kpis.length === 0 ? (
            <p className="text-muted-foreground text-sm">No KPIs assigned currently.</p>
          ) : (
            <div className="space-y-6 bg-black/15 p-6 rounded-xl border border-white/[0.04]">
              {kpis.map(kpi => renderObjectiveRow(kpi, "health"))}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <h2 className="text-2xl font-display text-white border-b border-white/[0.06] pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent" />
            My OKRs
          </h2>
          {okrs.length === 0 ? (
            <p className="text-muted-foreground text-sm">No OKRs assigned currently.</p>
          ) : (
            <div className="space-y-6 bg-black/15 p-6 rounded-xl border border-white/[0.04]">
              {okrs.map((okr: Objective) => renderObjectiveRow(okr, "xp"))}
            </div>
          )}
        </div>
      </div>

      <div className="text-center">
        <Link href="/objectives" className="text-xs text-primary hover:text-primary/80 uppercase tracking-widest font-semibold">
          View All Objectives &rarr;
        </Link>
      </div>

      {/* Profile Customization Modal */}
      <Modal isOpen={profileOpen} onClose={() => setProfileOpen(false)} title="Customize Profile">
        <div className="space-y-6">
          <div>
            <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3 font-semibold">Choose Avatar</p>
            <div className="grid grid-cols-5 gap-3">
              {AVAILABLE_AVATARS.map(emoji => (
                <button
                  key={emoji}
                  onClick={() => setSelectedAvatar(emoji)}
                  className={cn(
                    "text-3xl w-full aspect-square rounded-xl border flex items-center justify-center transition-all",
                    selectedAvatar === emoji
                      ? "bg-primary/20 border-primary/50 scale-110 shadow-lg shadow-primary/20"
                      : "bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.07] hover:border-primary/20"
                  )}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3 font-semibold">Choose Title</p>
            <div className="grid grid-cols-2 gap-2">
              {AVAILABLE_TITLES.map(title => (
                <button
                  key={title}
                  onClick={() => setSelectedTitle(title)}
                  className={cn(
                    "text-xs px-3 py-2 rounded-lg border text-left transition-all font-semibold",
                    selectedTitle === title
                      ? "bg-primary/15 border-primary/40 text-primary"
                      : "bg-white/[0.03] border-white/[0.06] text-muted-foreground hover:border-primary/20 hover:text-foreground"
                  )}
                >
                  {title}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-white/[0.06]">
            <button onClick={() => setProfileOpen(false)} className="rpg-button">Cancel</button>
            <button
              onClick={saveProfile}
              disabled={updateProfileMutation.isPending}
              className="rpg-button rpg-button-primary"
            >
              {updateProfileMutation.isPending ? "Saving..." : "Save Profile"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
