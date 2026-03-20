import React, { useState } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { 
  useListObjectives, useCreateObjective, useUpdateObjective, useDeleteObjective,
  useListDepartments, useListUsers, useCreateDocument,
  ObjectiveType, DocumentType, type Objective
} from "@workspace/api-client-react";
import { Loader2, Plus, Trash2, Edit, Target, Building, Pencil, Check, X, Zap, FileText, Trophy } from "lucide-react";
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

const docSchema = z.object({
  title: z.string().min(1, "Title required"),
  content: z.string().min(1, "Content required"),
  type: z.enum([DocumentType.POLICY, DocumentType.PROCEDURE, DocumentType.GUIDE, DocumentType.KPI, DocumentType.OKR]),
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

  const { data: availableTasks, refetch: refetchAvailable } = useListObjectives({ available: true });

  const { data: departments } = useListDepartments();
  const { data: users } = useListUsers({ departmentId: deptFilter });
  
  const createMutation = useCreateObjective();
  const updateMutation = useUpdateObjective();
  const deleteMutation = useDeleteObjective();
  const createDocMutation = useCreateDocument();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingObj, setEditingObj] = useState<Objective | null>(null);
  const [inlineEditId, setInlineEditId] = useState<number | null>(null);
  const [inlineValue, setInlineValue] = useState<string>("");
  const [completeObj, setCompleteObj] = useState<Objective | null>(null);
  const [docSuccess, setDocSuccess] = useState(false);

  const { register, handleSubmit, reset, formState: { errors }, watch } = useForm<z.infer<typeof objSchema>>({
    resolver: zodResolver(objSchema)
  });

  const docForm = useForm<z.infer<typeof docSchema>>({
    resolver: zodResolver(docSchema),
    defaultValues: { type: DocumentType.PROCEDURE }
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
    if (confirm("Delete this objective permanently?")) {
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

  const handleTakeTask = async (obj: Objective) => {
    if (!user) return;
    try {
      await updateMutation.mutateAsync({ id: obj.id, data: { assignedUserId: user.id } });
      refetch();
      refetchAvailable();
    } catch (err) {
      console.error(err);
    }
  };

  const openCompleteTask = (obj: Objective) => {
    setCompleteObj(obj);
    setDocSuccess(false);
    docForm.reset({
      title: `${obj.title} — Procedure`,
      content: `Task: ${obj.title}\nCompleted by: ${user?.username || "—"}\n\nProcedure / Steps Taken:\n1. \n2. \n3. \n\nKey Results & Findings:\n- \n\nPolicy Notes:\n- `,
      type: DocumentType.PROCEDURE,
    });
  };

  const handleCompleteTask = async (data: z.infer<typeof docSchema>) => {
    if (!completeObj) return;
    try {
      await updateMutation.mutateAsync({
        id: completeObj.id,
        data: { currentValue: completeObj.targetValue }
      });
      await createDocMutation.mutateAsync({
        data: { ...data, departmentId: user?.departmentId || completeObj.departmentId }
      });
      setDocSuccess(true);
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
          <h1 className="text-3xl font-display text-primary">{isEmployee ? "My Objectives" : "Objectives"}</h1>
          <p className="text-sm text-muted-foreground uppercase tracking-widest mt-1">KPIs & OKRs</p>
        </div>
        {canManage && (
          <button onClick={openCreate} className="rpg-button rpg-button-primary flex items-center gap-2">
            <Plus size={16} /> New Objective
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
              isComplete ? "border-accent/30" : "hover:border-primary/20"
            )}>
              <div className="flex justify-between items-start mb-6">
                <div>
                  <span className={cn(
                    "text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold mr-2",
                    obj.type === 'KPI' ? "bg-primary/10 text-primary border-primary/20" : "bg-accent/10 text-accent border-accent/20"
                  )}>
                    {obj.type}
                  </span>
                  {isComplete && (
                    <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold bg-green-500/10 text-green-400 border-green-500/20">
                      ✓ Complete
                    </span>
                  )}
                  <h3 className="font-display font-bold text-xl text-white mt-2 mb-1">{obj.title}</h3>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Building size={12} className="text-primary"/> {dept?.name || 'Unknown'}</span>
                    {assignedUser && <span className="flex items-center gap-1"><Target size={12} className="text-primary"/> {assignedUser.username}</span>}
                  </div>
                </div>
                
                {canManage ? (
                  <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity bg-black/30 p-1 rounded-lg border border-white/[0.04]">
                    <button onClick={() => openEdit(obj)} className="text-muted-foreground hover:text-white p-1"><Edit size={16}/></button>
                    <button onClick={() => handleDelete(obj.id)} className="text-muted-foreground hover:text-destructive p-1"><Trash2 size={16}/></button>
                  </div>
                ) : (
                  <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    {!isComplete && (
                      <button onClick={() => startInlineEdit(obj)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors uppercase tracking-widest">
                        <Pencil size={12} /> Update
                      </button>
                    )}
                    <button
                      onClick={() => openCompleteTask(obj)}
                      className={cn(
                        "flex items-center gap-1 text-xs uppercase tracking-widest transition-colors",
                        isComplete
                          ? "text-green-400 hover:text-green-300"
                          : "text-accent hover:text-accent/80"
                      )}
                    >
                      <FileText size={12} /> {isComplete ? "Add Doc" : "Complete"}
                    </button>
                  </div>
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
                  <div className="flex items-center gap-2 pt-2 border-t border-white/[0.04]">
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
          );
        })}
      </div>

      {isEmployee && availableTasks && availableTasks.length > 0 && (
        <div className="space-y-4 pt-6 border-t border-white/[0.06]">
          <div>
            <h2 className="text-xl font-display text-accent flex items-center gap-2">
              <Zap size={18} className="text-accent" /> Department Tasks — Available
            </h2>
            <p className="text-xs text-muted-foreground uppercase tracking-widest mt-1">
              Unassigned tasks in your department — take one to get started
            </p>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            {availableTasks.map(obj => {
              const dept = departments?.find(d => d.id === obj.departmentId);
              return (
                <div key={obj.id} className="rpg-panel p-5 border-dashed border-accent/20 hover:border-accent/40 transition-all duration-200 group">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <span className={cn(
                        "text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold",
                        obj.type === 'KPI' ? "bg-primary/10 text-primary border-primary/20" : "bg-accent/10 text-accent border-accent/20"
                      )}>
                        {obj.type}
                      </span>
                      <h3 className="font-semibold text-white mt-2 mb-1 truncate">{obj.title}</h3>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1"><Building size={11}/> {dept?.name || 'Unknown'}</span>
                        <span>·</span>
                        <span>Target: {obj.targetValue}</span>
                      </div>
                    </div>
                    <button
                      onClick={() => handleTakeTask(obj)}
                      disabled={updateMutation.isPending}
                      className="rpg-button rpg-button-primary text-xs py-1.5 px-3 shrink-0 flex items-center gap-1"
                    >
                      <Trophy size={12} /> Take Task
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingObj ? "Edit Objective" : "New Objective"}>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Title</label>
            <input {...register("title")} className="rpg-input" />
            {errors.title && <p className="text-destructive text-xs mt-1">{errors.title.message}</p>}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Type</label>
              <select {...register("type")} className="rpg-input bg-card appearance-none">
                <option value={ObjectiveType.KPI}>KPI</option>
                <option value={ObjectiveType.OKR}>OKR</option>
              </select>
            </div>
            
            {isAdmin && (
              <div>
                <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Department</label>
                <select {...register("departmentId")} className="rpg-input bg-card appearance-none">
                  {departments?.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Assign To</label>
            <select {...register("assignedUserId")} className="rpg-input bg-card appearance-none">
              <option value="">Unassigned</option>
              {users?.filter(u => !selectedDeptId || u.departmentId === Number(selectedDeptId)).map(u => (
                <option key={u.id} value={u.id}>{u.username}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1 text-primary">Current Progress</label>
              <input type="number" {...register("currentValue")} className="rpg-input font-mono text-lg" />
            </div>
            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1 text-accent">Target Goal</label>
              <input type="number" {...register("targetValue")} className="rpg-input font-mono text-lg" />
              {errors.targetValue && <p className="text-destructive text-xs mt-1">{errors.targetValue.message}</p>}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-6 border-t border-white/[0.06]">
            <button type="button" onClick={() => setIsModalOpen(false)} className="rpg-button">Cancel</button>
            <button type="submit" disabled={createMutation.isPending || updateMutation.isPending} className="rpg-button rpg-button-primary">
              {(createMutation.isPending || updateMutation.isPending) ? "Saving..." : "Save Objective"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={!!completeObj}
        onClose={() => { setCompleteObj(null); setDocSuccess(false); }}
        title={docSuccess ? "🎉 Task Completed!" : `Complete: ${completeObj?.title}`}
      >
        {docSuccess ? (
          <div className="text-center space-y-4 py-6">
            <div className="text-5xl">🏆</div>
            <p className="text-white font-semibold">KPI updated to {completeObj?.targetValue}!</p>
            <p className="text-sm text-muted-foreground">Your procedure document has been saved as a draft and sent for approval.</p>
            <button
              onClick={() => { setCompleteObj(null); setDocSuccess(false); }}
              className="rpg-button rpg-button-primary mx-auto"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={docForm.handleSubmit(handleCompleteTask)} className="space-y-4">
            <div className="rpg-panel p-4 bg-accent/5 border-accent/20 text-sm text-muted-foreground space-y-1">
              <p className="text-accent font-semibold uppercase tracking-widest text-xs">What happens:</p>
              <p>✓ Your KPI will be marked as <strong className="text-white">complete</strong> ({completeObj?.currentValue} → {completeObj?.targetValue})</p>
              <p>✓ A procedure document will be created as a <strong className="text-white">draft</strong> for manager approval</p>
            </div>

            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Document Title</label>
              <input {...docForm.register("title")} className="rpg-input" />
              {docForm.formState.errors.title && <p className="text-destructive text-xs mt-1">{docForm.formState.errors.title.message}</p>}
            </div>

            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Document Type</label>
              <select {...docForm.register("type")} className="rpg-input bg-card appearance-none">
                <option value={DocumentType.PROCEDURE}>Procedure</option>
                <option value={DocumentType.POLICY}>Policy</option>
                <option value={DocumentType.GUIDE}>Guide</option>
                <option value={DocumentType.KPI}>KPI Report</option>
              </select>
            </div>

            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Content</label>
              <textarea
                {...docForm.register("content")}
                className="rpg-input min-h-[180px] font-mono text-sm"
                placeholder="Fill in the procedure steps, key results, and policy notes..."
              />
              {docForm.formState.errors.content && <p className="text-destructive text-xs mt-1">{docForm.formState.errors.content.message}</p>}
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-white/[0.06]">
              <button type="button" onClick={() => setCompleteObj(null)} className="rpg-button">Cancel</button>
              <button
                type="submit"
                disabled={updateMutation.isPending || createDocMutation.isPending}
                className="rpg-button rpg-button-primary flex items-center gap-2"
              >
                {(updateMutation.isPending || createDocMutation.isPending) ? (
                  <><Loader2 size={14} className="animate-spin" /> Saving...</>
                ) : (
                  <><Check size={14} /> Complete Task & Save Document</>
                )}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
