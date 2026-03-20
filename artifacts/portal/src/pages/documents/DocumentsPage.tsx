import React, { useState } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { 
  useListDocuments, useCreateDocument, useUpdateDocument, useDeleteDocument, useApproveDocument,
  useListDepartments, DocumentType, DocumentStatus, type Document
} from "@workspace/api-client-react";
import { Loader2, Plus, FileText, Trash2, Edit, CheckCircle, Clock } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { cn } from "@/lib/utils";

const docSchema = z.object({
  title: z.string().min(1, "Title required"),
  content: z.string().min(1, "Content required"),
  type: z.enum([DocumentType.POLICY, DocumentType.PROCEDURE, DocumentType.GUIDE]),
  departmentId: z.coerce.number().min(1, "Department required")
});

type DocForm = z.infer<typeof docSchema>;

const TYPE_COLORS: Record<string, string> = {
  POLICY: "bg-primary/10 text-primary border-primary/20",
  PROCEDURE: "bg-accent/10 text-accent border-accent/20",
  GUIDE: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
};

const STATUS_BADGE: Record<string, { label: string; cls: string; icon: React.ElementType }> = {
  APPROVED: { label: "Approved", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20", icon: CheckCircle },
  DRAFT: { label: "Pending Review", cls: "bg-amber-500/10 text-amber-400 border-amber-500/20", icon: Clock },
};

export function DocumentsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const isManager = user?.role === "MANAGER";
  const isEmployee = user?.role === "EMPLOYEE";
  const canManage = isAdmin || isManager;

  const deptFilter = !isAdmin && user?.departmentId ? user.departmentId : undefined;
  
  const { data: documents, isLoading, refetch } = useListDocuments({ departmentId: deptFilter });
  const { data: departments } = useListDepartments();
  
  const createMutation = useCreateDocument();
  const updateMutation = useUpdateDocument();
  const deleteMutation = useDeleteDocument();
  const approveMutation = useApproveDocument();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<Document | null>(null);
  const [viewDoc, setViewDoc] = useState<Document | null>(null);

  const { register, handleSubmit, reset, formState: { errors } } = useForm<DocForm>({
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

  const openEdit = (doc: Document) => {
    setEditingDoc(doc);
    reset({
      title: doc.title,
      content: doc.content,
      type: doc.type as "POLICY" | "PROCEDURE" | "GUIDE",
      departmentId: doc.departmentId
    });
    setIsModalOpen(true);
  };

  const onSubmit = async (data: DocForm) => {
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
    if (confirm("Delete this document permanently?")) {
      await deleteMutation.mutateAsync({ id });
      refetch();
    }
  };

  const handleApprove = async (id: number) => {
    try {
      await approveMutation.mutateAsync({ id });
      refetch();
    } catch (err) {
      console.error(err);
    }
  };

  const drafts = documents?.filter(d => d.status === "DRAFT") || [];
  const approved = documents?.filter(d => d.status === "APPROVED") || [];

  if (isLoading) return <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>;

  const renderDocCard = (doc: Document) => {
    const typeCls = TYPE_COLORS[doc.type] || TYPE_COLORS.POLICY;
    const status = STATUS_BADGE[doc.status] || STATUS_BADGE.APPROVED;
    const StatusIcon = status.icon;
    const canApproveDraft = canManage && doc.status === "DRAFT";
    const canEditThisDraft = isEmployee && doc.status === "DRAFT" && doc.authorId === user?.id;
    const canDeleteDoc = canManage;

    return (
      <div
        key={doc.id}
        className={cn(
          "rpg-panel p-5 flex flex-col hover:border-primary/20 transition-colors group cursor-pointer",
          doc.status === "DRAFT" && "border-amber-500/20"
        )}
        onClick={() => setViewDoc(doc)}
      >
        <div className="flex justify-between items-start mb-3">
          <div className="bg-primary/10 p-2.5 rounded-xl border border-primary/15">
            <FileText className="text-primary w-5 h-5" />
          </div>
          <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()}>
            {canApproveDraft && (
              <button
                onClick={() => handleApprove(doc.id)}
                disabled={approveMutation.isPending}
                className="flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300 border border-emerald-500/20 hover:border-emerald-500/40 bg-emerald-500/5 hover:bg-emerald-500/10 rounded-lg px-2 py-1 transition-all"
              >
                <CheckCircle size={12} /> Approve
              </button>
            )}
            {(canEditThisDraft || (canManage && doc.status !== "APPROVED")) && (
              <button onClick={() => openEdit(doc)} className="text-muted-foreground hover:text-primary p-1 rounded">
                <Edit size={15} />
              </button>
            )}
            {canDeleteDoc && (
              <button onClick={() => handleDelete(doc.id)} className="text-muted-foreground hover:text-destructive p-1 rounded">
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 mb-2">
          <span className={cn("text-[10px] uppercase tracking-widest px-1.5 py-0.5 rounded border font-semibold", typeCls)}>
            {doc.type}
          </span>
          <span className={cn("text-[10px] uppercase tracking-widest px-1.5 py-0.5 rounded border font-semibold flex items-center gap-1", status.cls)}>
            <StatusIcon size={10} /> {status.label}
          </span>
        </div>
        
        <h3 className="font-display font-bold text-base text-white mb-2">{doc.title}</h3>
        <p className="text-sm text-muted-foreground line-clamp-2 mb-4 flex-1">{doc.content}</p>
        
        <div className="text-xs font-mono text-muted-foreground/40 mt-auto pt-3 border-t border-white/[0.04]">
          {new Date(doc.createdAt).toLocaleDateString()}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex justify-between items-center border-b border-border/50 pb-4">
        <div>
          <h1 className="text-3xl font-display text-primary">Documents</h1>
          <p className="text-sm text-muted-foreground uppercase tracking-widest mt-1">Policies, Procedures & Guides</p>
        </div>
        <button onClick={openCreate} className="rpg-button rpg-button-primary flex items-center gap-2">
          <Plus size={16} /> {isEmployee ? "Submit Draft" : "New Document"}
        </button>
      </div>

      {canManage && drafts.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-sm uppercase tracking-widest text-amber-400 font-semibold flex items-center gap-2">
            <Clock size={14} /> Pending Review ({drafts.length})
          </h2>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {drafts.map(renderDocCard)}
          </div>
        </div>
      )}

      <div className="space-y-4">
        {canManage && drafts.length > 0 && (
          <h2 className="text-sm uppercase tracking-widest text-emerald-400 font-semibold flex items-center gap-2">
            <CheckCircle size={14} /> Approved Documents ({approved.length})
          </h2>
        )}
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {(canManage ? approved : documents || []).map(renderDocCard)}
        </div>
      </div>

      {documents?.length === 0 && (
        <div className="py-12 text-center text-muted-foreground border border-dashed border-border/50 rounded-xl">
          {isEmployee ? "No documents in your department yet." : "No documents have been created yet."}
        </div>
      )}

      {/* View Document Modal */}
      <Modal isOpen={!!viewDoc} onClose={() => setViewDoc(null)} title={viewDoc?.title || ""}>
        {viewDoc && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className={cn("text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold", TYPE_COLORS[viewDoc.type])}>
                {viewDoc.type}
              </span>
              <span className={cn("text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold flex items-center gap-1", STATUS_BADGE[viewDoc.status].cls)}>
                {STATUS_BADGE[viewDoc.status].label}
              </span>
            </div>
            <div className="bg-black/20 rounded-xl p-5 border border-white/[0.06]">
              <p className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">{viewDoc.content}</p>
            </div>
            {canManage && viewDoc.status === "DRAFT" && (
              <button
                onClick={() => { handleApprove(viewDoc.id); setViewDoc(null); }}
                className="rpg-button rpg-button-primary w-full flex items-center justify-center gap-2"
              >
                <CheckCircle size={16} /> Approve Document
              </button>
            )}
          </div>
        )}
      </Modal>

      {/* Create/Edit Modal */}
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingDoc ? "Edit Document" : (isEmployee ? "Submit Draft" : "New Document")}>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {isEmployee && !editingDoc && (
            <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-3 text-xs text-amber-400">
              Your document will be submitted as a <strong>draft</strong> for manager review and approval.
            </div>
          )}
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
              <option value={DocumentType.GUIDE}>Guide</option>
            </select>
          </div>

          {isAdmin ? (
            <div>
              <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Department</label>
              <select {...register("departmentId")} className="rpg-input bg-card appearance-none">
                <option value="">Select Department...</option>
                {departments?.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
              {errors.departmentId && <p className="text-destructive text-xs mt-1">{errors.departmentId.message}</p>}
            </div>
          ) : (
            <input type="hidden" {...register("departmentId")} />
          )}

          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Content</label>
            <textarea {...register("content")} className="rpg-input min-h-[150px] resize-y" />
            {errors.content && <p className="text-destructive text-xs mt-1">{errors.content.message}</p>}
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-white/[0.06]">
            <button type="button" onClick={() => setIsModalOpen(false)} className="rpg-button">Cancel</button>
            <button type="submit" disabled={createMutation.isPending || updateMutation.isPending} className="rpg-button rpg-button-primary">
              {(createMutation.isPending || updateMutation.isPending) ? "Saving..." : (isEmployee && !editingDoc ? "Submit for Review" : "Save Document")}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
