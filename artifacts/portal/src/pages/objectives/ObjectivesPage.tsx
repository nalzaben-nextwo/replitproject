import React, { useState } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { 
  useListObjectives, useCreateObjective, useUpdateObjective, useDeleteObjective,
  useListDepartments, useListUsers, ObjectiveType, type Objective
} from "@workspace/api-client-react";
import { Loader2, Plus, Trash2, Edit, Target, Flame, Pencil, Check, X } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { RPGProgressBar } from "@/components/RPGProgressBar";
import { cn } from "@/lib/utils";

const objSchema = z.object({
  title: z.string().min(1, "Title required"),
  type: z.enum([ObjectiveType.KPI, ObjectiveType.OKR]),
  targetValue: z.coerce.number().min(1, "Target > 0"),
  currentValue: z.coerce.number().min(0).default(0),
  departmentId: z.coerce.number().min(1, "Department required"),
  assignedUserId: z.coerce.number().optional()
});

export function ObjectivesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const isManager = user?.role === "MANAGER";
  const isEmployee = user?.role === "EMPLOYEE";
  const canManage = isAdmin || isManager;
  const deptFilter = isEmployee ? undefined : (!isAdmin && user?.departmentId ? user.departmentId : undefined);
  const userFilter = isEmployee ? user?.id : undefined;
  
  const { data: objectives, isLoading, refetch } = useListObjectives({ 
    departmentId: deptFilter, 
    assignedUserId: userFilter 
  });
  const { data: departments } = useListDepartments();
  const { data: users } = useListUsers({ departmentId: deptFilter });
  
  const createMutation = useCreateObjective();
  const updateMutation = useUpdateObjective();
  const deleteMutation = useDeleteObjective();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingObj, setEditingObj] = useState<Objective | null>(null);
  const [inlineEditId, setInlineEditId] = useState<number | null>(null);
  const [inlineValue, setInlineValue] = useState<string>("");

  const { register, handleSubmit, reset, formState: { errors }, watch } = useForm<z.infer<typeof objSchema>>({
    resolver: zodResolver(objSchema)
  });

  const selectedDeptId = watch("departmentId");

  const openCreate = () => {
    setEditingObj(null);
    reset({ 
      title: "", 
      type: ObjectiveType.KPI, 
      targetValue: 100, 
      currentValue: 0,
      departmentId: user?.departmentId || (departments?.[0]?.id ?? 0),
      assignedUserId: undefined
    });
    setIsModalOpen(true);
  };

  const openEdit = (obj: Objective) => {
    setEditingObj(obj);
    reset({
      title: obj.title,
      type: obj.type as "KPI" | "OKR",
      targetValue: obj.targetValue,
      currentValue: obj.currentValue,
      departmentId: obj.departmentId,
      assignedUserId: obj.assignedUserId ?? undefined
    });
    setIsModalOpen(true);
  };

  const onSubmit = async (data: z.infer<typeof objSchema>) => {
    try {
      if (editingObj) {
        const { title, targetValue, currentValue, assignedUserId } = data;
        await updateMutation.mutateAsync({ 
          id: editingObj.id, 
          data: { title, targetValue, currentValue, assignedUserId } 
        });
      } else {
        await createMutation.mutateAsync({ data });
      }
      setIsModalOpen(false);
      refetch();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDelete = async (id: number) => {
    if (confirm("Abandon this quest forever?")) {
      await deleteMutation.mutateAsync({ id });
      refetch();
    }
  };

  const startInlineEdit = (obj: Objective) => {
    setInlineEditId(obj.id);
    setInlineValue(String(obj.currentValue));
  };

  const saveInlineProgress = async (obj: Objective) => {
    const newValue = Number(inlineValue);
    if (isNaN(newValue) || newValue < 0) return;
    try {
      await updateMutation.mutateAsync({ id: obj.id, data: { currentValue: newValue } });
      setInlineEditId(null);
      refetch();
    } catch (err) {
      console.error(err);
    }
  };

  if (isLoading) return <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>;

  return (
    <div className="space-y-6 animate-in fade-in">
      <div className="flex justify-between items-center border-b border-border/50 pb-4">
        <div>
          <h1 className="text-3xl font-display glow-text-secondary">{isEmployee ? "My Quests" : "Quests & Bounties"}</h1>
          <p className="text-sm text-muted-foreground uppercase tracking-widest mt-1">KPIs & OKRs</p>
        </div>
        {canManage && (
          <button onClick={openCreate} className="rpg-button flex items-center gap-2 text-secondary hover:border-secondary hover:shadow-[0_0_15px_rgba(255,0,85,0.3)] hover:text-white">
            <Plus size={16} /> Assign Quest
          </button>
        )}
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {objectives?.map(obj => {
          const assignedUser = users?.find(u => u.id === obj.assignedUserId);
          const dept = departments?.find(d => d.id === obj.departmentId);
          const isComplete = obj.currentValue >= obj.targetValue;
          
          return (
            <div key={obj.id} className={cn(
              "rpg-panel p-6 flex flex-col group transition-all duration-300",
              isComplete ? "border-accent/50 shadow-[0_0_20px_rgba(255,215,0,0.1)]" : "hover:border-secondary/30"
            )}>
              <div className="flex justify-between items-start mb-6">
                <div>
                  <span className={cn(
                    "text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-bold mr-2",
                    obj.type === 'KPI' ? "bg-secondary/10 text-secondary border-secondary/30" : "bg-accent/10 text-accent border-accent/30"
                  )}>
                    {obj.type}
                  </span>
                  <h3 className="font-display font-bold text-xl text-white mt-2 mb-1">{obj.title}</h3>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Flame size={12} className="text-primary"/> {dept?.name || 'Unknown'}</span>
                    {assignedUser && <span className="flex items-center gap-1"><Target size={12} className="text-secondary"/> {assignedUser.username}</span>}
                  </div>
                </div>
                
                {canManage ? (
                  <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity bg-black/40 p-1 rounded-lg border border-white/5">
                    <button onClick={() => openEdit(obj)} className="text-muted-foreground hover:text-white p-1"><Edit size={16}/></button>
                    <button onClick={() => handleDelete(obj.id)} className="text-muted-foreground hover:text-destructive p-1"><Trash2 size={16}/></button>
                  </div>
                ) : (
                  <button onClick={() => startInlineEdit(obj)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors uppercase tracking-widest opacity-0 group-hover:opacity-100">
                    <Pencil size={12} /> Update
                  </button>
                )}
              </div>
              
              <div className="mt-auto space-y-3">
                <RPGProgressBar 
                  current={obj.currentValue} 
                  target={obj.targetValue} 
                  type={obj.type === 'KPI' ? 'health' : 'xp'} 
                  showConfettiOnComplete={false} 
                />
                {inlineEditId === obj.id && (
                  <div className="flex items-center gap-2 pt-2 border-t border-white/5">
                    <span className="text-xs text-muted-foreground uppercase tracking-widest">Progress:</span>
                    <input
                      type="number"
                      value={inlineValue}
                      onChange={(e) => setInlineValue(e.target.value)}
                      className="rpg-input w-24 text-sm py-1 px-2"
                      min={0}
                      max={obj.targetValue}
                      autoFocus
                    />
                    <span className="text-xs text-muted-foreground">/ {obj.targetValue}</span>
                    <button onClick={() => saveInlineProgress(obj)} disabled={updateMutation.isPending} className="p-1 text-green-400 hover:text-green-300"><Check size={14} /></button>
                    <button onClick={() => setInlineEditId(null)} className="p-1 text-muted-foreground hover:text-destructive"><X size={14} /></button>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingObj ? "Modify Quest" : "Assign Quest"}>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Quest Title</label>
            <input {...register("title")} className="rpg-input" />
            {errors.title && <p className="text-destructive text-xs mt-1">{errors.title.message}</p>}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Type</label>
              <select {...register("type")} className="rpg-input bg-card appearance-none">
                <option value={ObjectiveType.KPI}>Vital (KPI)</option>
                <option value={ObjectiveType.OKR}>Milestone (OKR)</option>
              </select>
            </div>
            
            {isAdmin && (
              <div>
                <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Faction</label>
                <select {...register("departmentId")} className="rpg-input bg-card appearance-none">
                  {departments?.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Assign to Hero</label>
            <select {...register("assignedUserId")} className="rpg-input bg-card appearance-none">
              <option value="">Unassigned (Guild-wide)</option>
              {users?.filter(u => !selectedDeptId || u.departmentId === Number(selectedDeptId)).map(u => (
                <option key={u.id} value={u.id}>{u.username}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1 glow-text-primary">Current Progress</label>
              <input type="number" {...register("currentValue")} className="rpg-input font-mono text-lg" />
            </div>
            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1 glow-text-accent">Target Goal</label>
              <input type="number" {...register("targetValue")} className="rpg-input font-mono text-lg" />
              {errors.targetValue && <p className="text-destructive text-xs mt-1">{errors.targetValue.message}</p>}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-6 border-t border-white/10">
            <button type="button" onClick={() => setIsModalOpen(false)} className="rpg-button">Cancel</button>
            <button type="submit" disabled={createMutation.isPending || updateMutation.isPending} className="rpg-button text-secondary hover:border-secondary shadow-[0_0_10px_rgba(255,0,85,0.1)]">
              {(createMutation.isPending || updateMutation.isPending) ? "Casting..." : "Finalize Quest"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
