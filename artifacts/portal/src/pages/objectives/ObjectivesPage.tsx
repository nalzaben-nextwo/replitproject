import React, { useState, useRef } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import {
  useListObjectives, useCreateObjective, useUpdateObjective, useDeleteObjective,
  useListDepartments, useListUsers, ObjectiveType, type Objective
} from "@workspace/api-client-react";
import { motion, AnimatePresence } from "framer-motion";
import { Modal } from "@/components/Modal";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { cn } from "@/lib/utils";
import confetti from "canvas-confetti";

const objSchema = z.object({
  title: z.string().min(1, "Title required"),
  type: z.enum([ObjectiveType.KPI, ObjectiveType.OKR]),
  targetValue: z.coerce.number().min(1, "Target > 0"),
  currentValue: z.coerce.number().min(0).default(0),
  departmentId: z.coerce.number().min(1, "Department required"),
  assignedUserId: z.coerce.number().optional(),
});
type ObjForm = z.infer<typeof objSchema>;

const BOSS_EMOJIS: Record<string, string[]> = {
  KPI: ["🐉", "👹", "🦅", "🐺"],
  OKR: ["👾", "💀", "🧟", "🦂"],
};

function getBossEmoji(id: number, type: string) {
  const arr = BOSS_EMOJIS[type] ?? ["👾"];
  return arr[id % arr.length];
}

function getHpColor(pct: number) {
  if (pct > 60) return "from-red-700 to-red-500";
  if (pct > 30) return "from-orange-700 to-amber-500";
  return "from-yellow-600 to-emerald-500";
}

interface DamageNumber { id: number; value: number; x: number; }

function BossCard({ obj, canManage, onEdit, onDelete, onAttack }: {
  obj: Objective;
  canManage: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onAttack: (obj: Objective, amount: number) => void;
}) {
  const pct = Math.min(100, Math.round((obj.currentValue / Math.max(obj.targetValue, 1)) * 100));
  const hpPct = 100 - pct;
  const defeated = pct >= 100;
  const bossEmoji = getBossEmoji(obj.id, obj.type);
  const [shaking, setShaking] = useState(false);
  const [dmgNumbers, setDmgNumbers] = useState<DamageNumber[]>([]);
  const [showAttack, setShowAttack] = useState(false);
  const [attackAmt, setAttackAmt] = useState(1);
  const nextId = useRef(0);

  const existingResolution = (obj as unknown as { resolution?: string | null }).resolution ?? "";
  const [resolution, setResolution] = useState(existingResolution);
  const [savingRes, setSavingRes] = useState(false);
  const [resSaved, setResSaved] = useState(false);

  async function saveResolution() {
    setSavingRes(true);
    await fetch(`${import.meta.env.BASE_URL}api/objectives/${obj.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ resolution }),
    });
    setSavingRes(false);
    setResSaved(true);
    setTimeout(() => setResSaved(false), 2000);
  }

  function triggerAttack(amount: number) {
    if (defeated) return;
    setShaking(true);
    const id = nextId.current++;
    setDmgNumbers(prev => [...prev, { id, value: amount, x: 40 + Math.random() * 20 }]);
    setTimeout(() => setDmgNumbers(prev => prev.filter(d => d.id !== id)), 900);
    setTimeout(() => setShaking(false), 450);
    onAttack(obj, amount);
    setShowAttack(false);
  }

  return (
    <motion.div
      className={cn(
        "roblox-card p-5 relative overflow-visible",
        defeated && "border-amber-400/40",
        !defeated && "animate-boss-pulse"
      )}
      style={defeated ? { borderColor: "rgba(251,191,36,0.4)", boxShadow: "0 0 24px rgba(251,191,36,0.15)" } : undefined}
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
    >
      {/* Damage numbers */}
      {dmgNumbers.map(d => (
        <div key={d.id} className="absolute top-4 pointer-events-none z-30 animate-damage-pop font-black text-2xl text-red-400"
          style={{ left: `${d.x}%` }}>
          -{d.value}
        </div>
      ))}

      <div className="flex items-center gap-4 mb-4">
        {/* Boss avatar */}
        <div className={cn(
          "relative w-16 h-16 rounded-2xl flex items-center justify-center text-4xl border-2 shrink-0 transition-all",
          defeated ? "bg-emerald-950/50 border-emerald-500/30 grayscale" : "border-red-800/50 bg-red-950/30",
          shaking && "animate-shake"
        )}>
          {bossEmoji}
          {defeated && (
            <div className="absolute -top-2 -right-2 text-xl animate-badge-pop">💀</div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full border ${
              obj.type === "KPI" ? "text-amber-400 bg-amber-500/10 border-amber-500/25" : "text-purple-400 bg-purple-500/10 border-purple-500/25"
            }`}>{obj.type} Boss</span>
            {defeated && <span className="text-[10px] font-black text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/25">✅ DEFEATED</span>}
          </div>
          <h3 className="font-black text-foreground text-sm leading-tight truncate">{obj.title}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Progress: {obj.currentValue} / {obj.targetValue}</p>
        </div>

        {canManage && (
          <div className="flex flex-col gap-1">
            <button onClick={onEdit} className="roblox-btn roblox-btn-ghost p-2 text-xs">✏️</button>
            <button onClick={onDelete} className="roblox-btn roblox-btn-red p-2 text-xs">🗑️</button>
          </div>
        )}
      </div>

      {/* HP Bar */}
      <div className="mb-3">
        <div className="flex justify-between text-[10px] font-black mb-1.5">
          <span className={defeated ? "text-emerald-400" : "text-red-400"}>
            {defeated ? "💀 DEFEATED" : `❤️ HP: ${hpPct}%`}
          </span>
          <span className="text-muted-foreground">{pct}% completed</span>
        </div>
        <div className="boss-hp-bar">
          <div
            className={cn("boss-hp-fill bg-gradient-to-r", getHpColor(hpPct))}
            style={{ width: `${Math.max(hpPct, 0)}%` }}
          />
        </div>
      </div>

      {/* Start Tasks */}
      {!defeated && (
        <div>
          {!showAttack ? (
            <button onClick={() => setShowAttack(true)} className="roblox-btn roblox-btn-red w-full py-2.5 text-sm">
              📋 Start Tasks
            </button>
          ) : (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={obj.targetValue - obj.currentValue}
                  value={attackAmt}
                  onChange={e => setAttackAmt(Math.max(1, parseInt(e.target.value) || 1))}
                  className="roblox-input flex-1 py-2 text-sm"
                  placeholder="Damage amount"
                />
                <button onClick={() => triggerAttack(attackAmt)} className="roblox-btn roblox-btn-red px-4 py-2 text-sm">⚔️ Strike!</button>
                <button onClick={() => setShowAttack(false)} className="roblox-btn roblox-btn-ghost px-3 py-2 text-sm">✕</button>
              </div>
              <div className="flex gap-1.5">
                {[1, 5, 10, 25].map(v => (
                  <button key={v} onClick={() => setAttackAmt(v)} className={cn("flex-1 py-1 text-xs roblox-btn", attackAmt === v ? "roblox-btn-blue" : "roblox-btn-ghost")}>+{v}</button>
                ))}
              </div>
            </motion.div>
          )}
        </div>
      )}

      {defeated && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-2">
            <span className="text-emerald-400 font-black text-xs">✅ Finished Task</span>
            {resSaved && <span className="text-emerald-400 text-xs font-bold">— Saved!</span>}
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground block mb-1">
              📝 Resolution
            </label>
            <textarea
              rows={3}
              className="roblox-input w-full text-xs resize-none"
              placeholder="Write what was achieved, how this objective was completed…"
              value={resolution}
              onChange={e => setResolution(e.target.value)}
            />
          </div>
          {resolution !== existingResolution && (
            <button
              onClick={saveResolution}
              disabled={savingRes}
              className="roblox-btn roblox-btn-green w-full text-xs py-2"
            >
              {savingRes ? "Saving…" : "💾 Save Resolution"}
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}

export function ObjectivesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const isManager = user?.role === "MANAGER";
  const canManage = isAdmin || isManager;
  const isEmployee = user?.role === "EMPLOYEE";

  const deptFilter = isEmployee ? undefined : (!isAdmin && user?.departmentId ? user.departmentId : undefined);
  const userFilter = isEmployee ? user?.id : undefined;

  const { data: objectives = [], isLoading, refetch } = useListObjectives({ departmentId: deptFilter, assignedUserId: userFilter });
  const { data: departments = [] } = useListDepartments();
  const { data: users = [] } = useListUsers({ departmentId: deptFilter });

  const createMutation = useCreateObjective();
  const updateMutation = useUpdateObjective();
  const deleteMutation = useDeleteObjective();

  const [showCreate, setShowCreate] = useState(false);
  const [editObj, setEditObj] = useState<Objective | null>(null);
  const [victoryBoss, setVictoryBoss] = useState<Objective | null>(null);

  const { register, handleSubmit, reset, formState: { errors } } = useForm<ObjForm>({
    resolver: zodResolver(objSchema),
    defaultValues: { type: ObjectiveType.KPI, targetValue: 100, currentValue: 0 },
  });

  async function onCreate(data: ObjForm) {
    await createMutation.mutateAsync({ data: { title: data.title, type: data.type, targetValue: data.targetValue, currentValue: data.currentValue, departmentId: data.departmentId, assignedUserId: data.assignedUserId || undefined } });
    reset(); setShowCreate(false); refetch();
  }

  async function onEdit(data: ObjForm) {
    if (!editObj) return;
    await updateMutation.mutateAsync({ id: editObj.id, data: { title: data.title, targetValue: data.targetValue, currentValue: data.currentValue, assignedUserId: data.assignedUserId || undefined } });
    setEditObj(null); refetch();
  }

  async function onDelete(id: number) {
    if (!confirm("Remove this boss?")) return;
    await deleteMutation.mutateAsync({ id }); refetch();
  }

  async function handleAttack(obj: Objective, amount: number) {
    const newVal = Math.min(obj.currentValue + amount, obj.targetValue);
    await updateMutation.mutateAsync({ id: obj.id, data: { currentValue: newVal } });
    refetch();
    if (newVal >= obj.targetValue) {
      setTimeout(() => {
        setVictoryBoss(obj);
        confetti({ particleCount: 200, spread: 120, origin: { y: 0.4 } });
      }, 500);
    }
  }

  const active = objectives.filter(o => o.currentValue < o.targetValue);
  const defeated = objectives.filter(o => o.currentValue >= o.targetValue);

  const BossForm = ({ onSubmit, submitLabel }: { onSubmit: (d: ObjForm) => void; submitLabel: string }) => (
    <form onSubmit={handleSubmit(onSubmit)} className="p-5 space-y-4">
      <div>
        <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Boss Name</label>
        <input {...register("title")} placeholder="Name the boss..." className="roblox-input" />
        {errors.title && <p className="text-destructive text-xs mt-1">{errors.title.message}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Boss Type</label>
          <select {...register("type")} className="roblox-input">
            <option value={ObjectiveType.KPI}>📊 KPI Boss</option>
            <option value={ObjectiveType.OKR}>🎯 OKR Boss</option>
          </select>
        </div>
        <div>
          <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Guild</label>
          <select {...register("departmentId")} className="roblox-input">
            <option value="">Select guild...</option>
            {departments.map((d: { id: number; name: string }) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          {errors.departmentId && <p className="text-destructive text-xs mt-1">{errors.departmentId.message}</p>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Boss HP (Target)</label>
          <input type="number" {...register("targetValue")} className="roblox-input" placeholder="100" />
        </div>
        <div>
          <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Damage Done</label>
          <input type="number" {...register("currentValue")} className="roblox-input" placeholder="0" />
        </div>
      </div>
      {canManage && (
        <div>
          <label className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-1.5 block">Assign Fighter</label>
          <select {...register("assignedUserId")} className="roblox-input">
            <option value="">Any guild member</option>
            {users.map((u: { id: number; username: string }) => <option key={u.id} value={u.id}>{u.username}</option>)}
          </select>
        </div>
      )}
      <div className="flex gap-3 pt-1">
        <button type="submit" disabled={createMutation.isPending || updateMutation.isPending} className="roblox-btn roblox-btn-red flex-1 py-2.5">{submitLabel}</button>
        <button type="button" onClick={() => { setShowCreate(false); setEditObj(null); reset(); }} className="roblox-btn roblox-btn-ghost py-2.5">Cancel</button>
      </div>
    </form>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-4xl text-foreground">⚔️ Boss Fights</h1>
          <p className="text-muted-foreground text-sm mt-1">Attack bosses to hit your KPIs and OKRs</p>
        </div>
        {canManage && (
          <button onClick={() => { reset({ type: ObjectiveType.KPI, targetValue: 100, currentValue: 0 }); setShowCreate(true); }} className="roblox-btn roblox-btn-red">
            ➕ Summon Boss
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20"><div className="text-5xl animate-bounce">⚔️</div></div>
      ) : objectives.length === 0 ? (
        <div className="text-center py-20 roblox-card">
          <div className="text-5xl mb-3">🏜️</div>
          <p className="font-black text-muted-foreground">No bosses summoned yet</p>
          {canManage && <p className="text-sm text-muted-foreground mt-1">Click "Summon Boss" to add a KPI or OKR boss fight</p>}
        </div>
      ) : (
        <div className="space-y-8">
          {active.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-4">
                <h2 className="text-xl text-foreground">🔥 Active Bosses</h2>
                <span className="bg-red-500/15 text-red-400 text-xs font-black px-2 py-0.5 rounded-full border border-red-500/25">{active.length} remaining</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {active.map(obj => (
                  <BossCard key={obj.id} obj={obj} canManage={canManage}
                    onEdit={() => { setEditObj(obj); reset({ title: obj.title, type: obj.type as ObjForm["type"], targetValue: obj.targetValue, currentValue: obj.currentValue, departmentId: obj.departmentId ?? 0, assignedUserId: obj.assignedUserId ?? undefined }); }}
                    onDelete={() => onDelete(obj.id)}
                    onAttack={handleAttack}
                  />
                ))}
              </div>
            </div>
          )}

          {defeated.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-4">
                <h2 className="text-xl text-foreground">💀 Defeated Bosses</h2>
                <span className="bg-emerald-500/15 text-emerald-400 text-xs font-black px-2 py-0.5 rounded-full border border-emerald-500/25">{defeated.length} slain</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {defeated.map(obj => (
                  <BossCard key={obj.id} obj={obj} canManage={canManage}
                    onEdit={() => { setEditObj(obj); reset({ title: obj.title, type: obj.type as ObjForm["type"], targetValue: obj.targetValue, currentValue: obj.currentValue, departmentId: obj.departmentId ?? 0, assignedUserId: obj.assignedUserId ?? undefined }); }}
                    onDelete={() => onDelete(obj.id)}
                    onAttack={handleAttack}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <Modal isOpen={showCreate} onClose={() => setShowCreate(false)} title="⚔️ Summon Boss">
        <BossForm onSubmit={onCreate} submitLabel="👾 Summon Boss!" />
      </Modal>
      <Modal isOpen={!!editObj} onClose={() => setEditObj(null)} title="✏️ Edit Boss">
        <BossForm onSubmit={onEdit} submitLabel="💾 Save Boss" />
      </Modal>

      {/* Victory modal */}
      <AnimatePresence>
        {victoryBoss && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/80 backdrop-blur-md" />
            <motion.div className="relative text-center p-10 roblox-card max-w-sm w-full" initial={{ scale: 0.5 }} animate={{ scale: 1 }} exit={{ scale: 0.5 }} transition={{ type: "spring", stiffness: 280 }}>
              <div className="text-7xl mb-4 animate-bounce">{getBossEmoji(victoryBoss.id, victoryBoss.type)}</div>
              <div className="text-5xl mb-2">💀</div>
              <h2 className="text-3xl text-foreground mb-1">Boss Defeated!</h2>
              <p className="text-muted-foreground mb-2">{victoryBoss.title}</p>
              <p className="text-emerald-400 font-black mb-6">⚔️ You slayed this boss!</p>
              <button onClick={() => setVictoryBoss(null)} className="roblox-btn roblox-btn-blue w-full py-3">
                🏆 Claim Victory!
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
