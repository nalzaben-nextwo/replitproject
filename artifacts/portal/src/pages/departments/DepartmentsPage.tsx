import React, { useState } from "react";
import { 
  useListDepartments, useCreateDepartment, useUpdateDepartment, useDeleteDepartment 
} from "@workspace/api-client-react";
import { Loader2, Plus, Building2, Trash2, Edit, Users } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";

const deptSchema = z.object({
  name: z.string().min(1, "Name required"),
  description: z.string().optional()
});

export function DepartmentsPage() {
  const { data: departments, isLoading, refetch } = useListDepartments();
  
  const createMutation = useCreateDepartment();
  const updateMutation = useUpdateDepartment();
  const deleteMutation = useDeleteDepartment();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<{ id: number; name: string; description?: string | null } | null>(null);

  const { register, handleSubmit, reset, formState: { errors } } = useForm<z.infer<typeof deptSchema>>({
    resolver: zodResolver(deptSchema)
  });

  const openCreate = () => {
    setEditingDept(null);
    reset({ name: "", description: "" });
    setIsModalOpen(true);
  };

  const openEdit = (dept: { id: number; name: string; description?: string | null }) => {
    setEditingDept(dept);
    reset({ name: dept.name, description: dept.description || "" });
    setIsModalOpen(true);
  };

  const onSubmit = async (data: z.infer<typeof deptSchema>) => {
    try {
      if (editingDept) {
        await updateMutation.mutateAsync({ id: editingDept.id, data });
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
    if (confirm("Disband this faction forever?")) {
      await deleteMutation.mutateAsync({ id });
      refetch();
    }
  };

  if (isLoading) return <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>;

  return (
    <div className="space-y-6 animate-in fade-in">
      <div className="flex justify-between items-center border-b border-border/50 pb-4">
        <div>
          <h1 className="text-3xl font-display glow-text-accent">Factions</h1>
          <p className="text-sm text-muted-foreground uppercase tracking-widest mt-1">Guild Divisions</p>
        </div>
        <button onClick={openCreate} className="rpg-button flex items-center gap-2 hover:text-accent">
          <Plus size={16} /> Found Faction
        </button>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {departments?.map(dept => (
          <div key={dept.id} className="rpg-panel p-6 flex flex-col group hover:border-accent/30 transition-colors">
            <div className="flex justify-between items-start mb-4">
              <div className="bg-accent/10 p-4 rounded-full border border-accent/20">
                <Building2 className="text-accent w-8 h-8 drop-shadow-[0_0_10px_rgba(255,215,0,0.8)]" />
              </div>
              <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                <button onClick={() => openEdit(dept)} className="text-muted-foreground hover:text-accent p-1"><Edit size={16}/></button>
                <button onClick={() => handleDelete(dept.id)} className="text-muted-foreground hover:text-destructive p-1"><Trash2 size={16}/></button>
              </div>
            </div>
            
            <h3 className="font-display font-bold text-xl text-white mb-2">{dept.name}</h3>
            <p className="text-sm text-muted-foreground line-clamp-2 mb-6 flex-1">
              {dept.description || "No description provided in the archives."}
            </p>
            
            <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground border-t border-white/5 pt-4 mt-auto">
              <Users size={14} className="text-primary"/> Faction ID: {dept.id}
            </div>
          </div>
        ))}
      </div>

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingDept ? "Edit Faction" : "Found Faction"}>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Faction Name</label>
            <input {...register("name")} className="rpg-input" />
            {errors.name && <p className="text-destructive text-xs mt-1">{errors.name.message}</p>}
          </div>

          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Lore / Description</label>
            <textarea {...register("description")} className="rpg-input min-h-[100px]" />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-white/10">
            <button type="button" onClick={() => setIsModalOpen(false)} className="rpg-button">Cancel</button>
            <button type="submit" disabled={createMutation.isPending || updateMutation.isPending} className="rpg-button text-accent hover:border-accent">
              {(createMutation.isPending || updateMutation.isPending) ? "Forging..." : "Seal Pact"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
