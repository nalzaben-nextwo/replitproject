import React, { useState } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { 
  useListUsers, useUpdateUser, useDeleteUser, useListDepartments, UserRole 
} from "@workspace/api-client-react";
import { Loader2, ShieldAlert, Trash2, Edit, ShieldCheck, User as UserIcon } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { cn } from "@/lib/utils";

const userSchema = z.object({
  role: z.enum([UserRole.SUPER_ADMIN, UserRole.MANAGER, UserRole.EMPLOYEE]),
  departmentId: z.coerce.number().optional().nullable(),
  isVerified: z.boolean()
});

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const isAdmin = currentUser?.role === "SUPER_ADMIN";
  
  // Managers only see their dept users
  const deptFilter = !isAdmin && currentUser?.departmentId ? currentUser.departmentId : undefined;
  
  const { data: users, isLoading, refetch } = useListUsers({ departmentId: deptFilter });
  const { data: departments } = useListDepartments();
  
  const updateMutation = useUpdateUser();
  const deleteMutation = useDeleteUser();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);

  const { register, handleSubmit, reset } = useForm<z.infer<typeof userSchema>>({
    resolver: zodResolver(userSchema)
  });

  const openEdit = (u: any) => {
    setEditingUser(u);
    reset({
      role: u.role,
      departmentId: u.departmentId || null,
      isVerified: u.isVerified
    });
    setIsModalOpen(true);
  };

  const onSubmit = async (data: z.infer<typeof userSchema>) => {
    try {
      await updateMutation.mutateAsync({ id: editingUser.id, data });
      setIsModalOpen(false);
      refetch();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDelete = async (id: number) => {
    if (confirm("Banish this soul from the guild?")) {
      await deleteMutation.mutateAsync({ id });
      refetch();
    }
  };

  if (isLoading) return <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>;

  return (
    <div className="space-y-6 animate-in fade-in">
      <div className="border-b border-border/50 pb-4">
        <h1 className="text-3xl font-display glow-text-primary">Guild Members</h1>
        <p className="text-sm text-muted-foreground uppercase tracking-widest mt-1">Manage Ranks & Factions</p>
      </div>

      <div className="rpg-panel overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="text-xs uppercase tracking-widest text-muted-foreground bg-black/40 border-b border-white/5">
            <tr>
              <th className="px-6 py-4">Hero</th>
              <th className="px-6 py-4">Rank</th>
              <th className="px-6 py-4">Faction</th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {users?.map((u) => {
              const dept = departments?.find(d => d.id === u.departmentId);
              return (
                <tr key={u.id} className="hover:bg-white/[0.02] transition-colors">
                  <td className="px-6 py-4 font-bold text-foreground flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center text-primary shadow-[0_0_8px_rgba(0,255,255,0.2)]">
                      <UserIcon size={14} />
                    </div>
                    <div>
                      {u.username}
                      <div className="text-xs font-normal text-muted-foreground">{u.email}</div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <span className={cn(
                      "px-2 py-1 rounded text-[10px] uppercase tracking-widest border font-bold",
                      u.role === "SUPER_ADMIN" ? "bg-accent/10 text-accent border-accent/30" :
                      u.role === "MANAGER" ? "bg-secondary/10 text-secondary border-secondary/30" :
                      "bg-primary/10 text-primary border-primary/30"
                    )}>
                      {u.role.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-muted-foreground">
                    {dept?.name || "Unaligned"}
                  </td>
                  <td className="px-6 py-4">
                    {u.isVerified ? (
                      <span className="flex items-center gap-1 text-green-400 text-xs uppercase tracking-widest"><ShieldCheck size={14}/> Verified</span>
                    ) : (
                      <span className="flex items-center gap-1 text-destructive text-xs uppercase tracking-widest"><ShieldAlert size={14}/> Unverified</span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      <button onClick={() => openEdit(u)} className="p-2 text-muted-foreground hover:text-primary transition-colors bg-black/20 rounded border border-white/5 hover:border-primary/50"><Edit size={14}/></button>
                      {isAdmin && u.id !== currentUser?.id && (
                        <button onClick={() => handleDelete(u.id)} className="p-2 text-muted-foreground hover:text-destructive transition-colors bg-black/20 rounded border border-white/5 hover:border-destructive/50"><Trash2 size={14}/></button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Modify Member">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          
          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Rank</label>
            <select {...register("role")} className="rpg-input bg-card appearance-none">
              <option value={UserRole.EMPLOYEE}>Employee (Initiate)</option>
              <option value={UserRole.MANAGER}>Manager (Captain)</option>
              {isAdmin && <option value={UserRole.SUPER_ADMIN}>Super Admin (Guildmaster)</option>}
            </select>
          </div>

          {isAdmin && (
            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Faction (Department)</label>
              <select {...register("departmentId")} className="rpg-input bg-card appearance-none">
                <option value="">Unaligned</option>
                {departments?.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-2 mt-4 p-4 border border-white/5 rounded-lg bg-black/20">
            <input type="checkbox" {...register("isVerified")} id="verified" className="w-4 h-4 accent-primary" />
            <label htmlFor="verified" className="text-sm font-bold tracking-wide text-foreground cursor-pointer">Seal is Verified</label>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-white/10">
            <button type="button" onClick={() => setIsModalOpen(false)} className="rpg-button">Cancel</button>
            <button type="submit" disabled={updateMutation.isPending} className="rpg-button rpg-button-primary">
              {updateMutation.isPending ? "Updating..." : "Confirm Changes"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
