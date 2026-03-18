import React, { useState } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { 
  useListDocuments, useCreateDocument, useUpdateDocument, useDeleteDocument,
  useListDepartments, DocumentType
} from "@workspace/api-client-react";
import { Loader2, Plus, BookOpen, Trash2, Edit } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";

const docSchema = z.object({
  title: z.string().min(1, "Title required"),
  content: z.string().min(1, "Content required"),
  type: z.enum([DocumentType.POLICY, DocumentType.PROCEDURE]),
  departmentId: z.coerce.number().min(1, "Department required")
});

export function DocumentsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const isManager = user?.role === "MANAGER";
  const canEdit = isAdmin || isManager;

  // Managers only see their dept docs, Employees only see theirs, Admins see all
  const deptFilter = !isAdmin && user?.departmentId ? user.departmentId : undefined;
  
  const { data: documents, isLoading, refetch } = useListDocuments({ departmentId: deptFilter });
  const { data: departments } = useListDepartments();
  
  const createMutation = useCreateDocument();
  const updateMutation = useUpdateDocument();
  const deleteMutation = useDeleteDocument();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<{ id: number; title: string; content: string; type: string; departmentId: number } | null>(null);

  const { register, handleSubmit, reset, formState: { errors } } = useForm<z.infer<typeof docSchema>>({
    resolver: zodResolver(docSchema)
  });

  const openCreate = () => {
    setEditingDoc(null);
    reset({ 
      title: "", 
      content: "", 
      type: DocumentType.POLICY, 
      departmentId: user?.departmentId || (departments?.[0]?.id ?? 0) 
    });
    setIsModalOpen(true);
  };

  const openEdit = (doc: { id: number; title: string; content: string; type: string; departmentId: number }) => {
    setEditingDoc(doc);
    reset({
      title: doc.title,
      content: doc.content,
      type: doc.type as "POLICY" | "PROCEDURE",
      departmentId: doc.departmentId
    });
    setIsModalOpen(true);
  };

  const onSubmit = async (data: z.infer<typeof docSchema>) => {
    try {
      if (editingDoc) {
        await updateMutation.mutateAsync({ id: editingDoc.id, data });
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
    if (confirm("Destroy this scroll permanently?")) {
      await deleteMutation.mutateAsync({ id });
      refetch();
    }
  };

  if (isLoading) return <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>;

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex justify-between items-center border-b border-border/50 pb-4">
        <div>
          <h1 className="text-3xl font-display glow-text-primary">Guild Lore</h1>
          <p className="text-sm text-muted-foreground uppercase tracking-widest mt-1">Policies & Procedures</p>
        </div>
        {canEdit && (
          <button onClick={openCreate} className="rpg-button flex items-center gap-2 hover:text-primary">
            <Plus size={16} /> Forge Scroll
          </button>
        )}
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
        {documents?.map(doc => (
          <div key={doc.id} className="rpg-panel p-6 flex flex-col hover:border-primary/30 transition-colors group">
            <div className="flex justify-between items-start mb-4">
              <div className="bg-primary/10 p-3 rounded-lg border border-primary/20">
                <BookOpen className="text-primary w-6 h-6 drop-shadow-[0_0_8px_rgba(0,255,255,0.8)]" />
              </div>
              {canEdit && (
                <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button onClick={() => openEdit(doc)} className="text-muted-foreground hover:text-accent p-1"><Edit size={16}/></button>
                  <button onClick={() => handleDelete(doc.id)} className="text-muted-foreground hover:text-destructive p-1"><Trash2 size={16}/></button>
                </div>
              )}
            </div>
            
            <div className="mb-2">
              <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-white/5 text-muted-foreground border border-white/10 mr-2">
                {doc.type}
              </span>
            </div>
            
            <h3 className="font-display font-bold text-lg text-white mb-2">{doc.title}</h3>
            <p className="text-sm text-muted-foreground line-clamp-3 mb-4 flex-1">{doc.content}</p>
            
            <div className="text-xs font-mono text-muted-foreground/50 mt-auto pt-4 border-t border-white/5">
              Dept ID: {doc.departmentId} | Created: {new Date(doc.createdAt).toLocaleDateString()}
            </div>
          </div>
        ))}

        {documents?.length === 0 && (
          <div className="col-span-full py-12 text-center text-muted-foreground border border-dashed border-border/50 rounded-xl">
            No lore scrolls have been transcribed yet.
          </div>
        )}
      </div>

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingDoc ? "Edit Scroll" : "Forge Scroll"}>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Title</label>
            <input {...register("title")} className="rpg-input" />
            {errors.title && <p className="text-destructive text-xs mt-1">{errors.title.message}</p>}
          </div>

          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Type</label>
            <select {...register("type")} className="rpg-input bg-card appearance-none">
              <option value={DocumentType.POLICY}>Policy</option>
              <option value={DocumentType.PROCEDURE}>Procedure</option>
            </select>
          </div>

          {isAdmin && (
            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Faction (Department)</label>
              <select {...register("departmentId")} className="rpg-input bg-card appearance-none">
                <option value="">Select Faction...</option>
                {departments?.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
              {errors.departmentId && <p className="text-destructive text-xs mt-1">{errors.departmentId.message}</p>}
            </div>
          )}

          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Content</label>
            <textarea {...register("content")} className="rpg-input min-h-[150px] resize-y" />
            {errors.content && <p className="text-destructive text-xs mt-1">{errors.content.message}</p>}
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-white/10">
            <button type="button" onClick={() => setIsModalOpen(false)} className="rpg-button">Cancel</button>
            <button type="submit" disabled={createMutation.isPending || updateMutation.isPending} className="rpg-button rpg-button-primary">
              {(createMutation.isPending || updateMutation.isPending) ? "Transcribing..." : "Seal Scroll"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
