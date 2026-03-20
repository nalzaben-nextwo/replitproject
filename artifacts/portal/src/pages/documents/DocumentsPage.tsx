import React, { useState, useRef } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { 
  useListDocuments, useCreateDocument, useUpdateDocument, useDeleteDocument, useApproveDocument,
  useListDepartments, DocumentType, DocumentStatus, type Document
} from "@workspace/api-client-react";
import { Loader2, Plus, FileText, Trash2, Edit, CheckCircle, Clock, Upload, Download, Paperclip, X } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { cn } from "@/lib/utils";

const docSchema = z.object({
  title: z.string().min(1, "Title required"),
  content: z.string().optional(),
  type: z.enum([DocumentType.POLICY, DocumentType.PROCEDURE, DocumentType.GUIDE, DocumentType.KPI, DocumentType.OKR]),
  departmentId: z.coerce.number().min(1, "Department required"),
  fileUrl: z.string().optional().nullable(),
  fileName: z.string().optional().nullable(),
});

type DocForm = z.infer<typeof docSchema>;

const TYPE_COLORS: Record<string, string> = {
  POLICY: "bg-primary/10 text-primary border-primary/20",
  PROCEDURE: "bg-accent/10 text-accent border-accent/20",
  GUIDE: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  KPI: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  OKR: "bg-purple-500/10 text-purple-400 border-purple-500/20",
};

const STATUS_BADGE: Record<string, { label: string; cls: string; icon: React.ElementType }> = {
  APPROVED: { label: "Approved", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20", icon: CheckCircle },
  DRAFT: { label: "Pending Review", cls: "bg-amber-500/10 text-amber-400 border-amber-500/20", icon: Clock },
};

async function uploadFileToStorage(file: File): Promise<{ fileUrl: string; fileName: string }> {
  const urlRes = await fetch("/api/storage/uploads/request-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ name: file.name, size: file.size, contentType: file.type }),
  });
  if (!urlRes.ok) throw new Error("Failed to get upload URL");
  const { uploadURL, objectPath } = await urlRes.json();
  const putRes = await fetch(uploadURL, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!putRes.ok) throw new Error("Failed to upload file");
  return { fileUrl: objectPath, fileName: file.name };
}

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
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm<DocForm>({
    resolver: zodResolver(docSchema)
  });

  const watchedFileName = watch("fileName");

  const openCreate = () => {
    setEditingDoc(null);
    setSelectedFile(null);
    setUploadError(null);
    reset({ 
      title: "", 
      content: "", 
      type: DocumentType.POLICY, 
      departmentId: user?.departmentId || (departments?.[0]?.id ?? 0),
      fileUrl: null,
      fileName: null,
    });
    setIsModalOpen(true);
  };

  const openEdit = (doc: Document) => {
    setEditingDoc(doc);
    setSelectedFile(null);
    setUploadError(null);
    reset({
      title: doc.title,
      content: doc.content,
      type: doc.type as DocForm["type"],
      departmentId: doc.departmentId,
      fileUrl: doc.fileUrl ?? null,
      fileName: doc.fileName ?? null,
    });
    setIsModalOpen(true);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setValue("fileName", file.name);
    setUploadError(null);
  };

  const clearFile = () => {
    setSelectedFile(null);
    setValue("fileUrl", null);
    setValue("fileName", null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const onSubmit = async (data: DocForm) => {
    try {
      setUploadError(null);
      let fileUrl = data.fileUrl ?? null;
      let fileName = data.fileName ?? null;

      if (selectedFile) {
        setIsUploading(true);
        try {
          const result = await uploadFileToStorage(selectedFile);
          fileUrl = result.fileUrl;
          fileName = result.fileName;
        } finally {
          setIsUploading(false);
        }
      }

      const payload = {
        title: data.title,
        content: data.content ?? "",
        type: data.type,
        departmentId: data.departmentId,
        fileUrl,
        fileName,
      };

      if (editingDoc) {
        await updateMutation.mutateAsync({ id: editingDoc.id, data: payload });
      } else {
        await createMutation.mutateAsync({ data: payload });
      }
      setIsModalOpen(false);
      setSelectedFile(null);
      refetch();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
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

  const getDownloadUrl = (fileUrl: string) => `/api/storage${fileUrl}`;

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
    const hasFile = !!doc.fileUrl;

    return (
      <div
        key={doc.id}
        className={cn(
          "rpg-panel p-5 flex flex-col hover:border-primary/20 transition-colors group cursor-pointer",
          doc.status === "DRAFT" && "border-amber-500/20"
        )}
        onClick={() => setViewDoc(doc)}
      >
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={cn("text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold", typeCls)}>
              {doc.type}
            </span>
            <span className={cn("text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold flex items-center gap-1", status.cls)}>
              <StatusIcon size={10} /> {status.label}
            </span>
            {hasFile && (
              <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold bg-sky-500/10 text-sky-400 border-sky-500/20 flex items-center gap-1">
                <Paperclip size={10} /> File
              </span>
            )}
          </div>
          <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" onClick={e => e.stopPropagation()}>
            {hasFile && (
              <a
                href={getDownloadUrl(doc.fileUrl!)}
                download={doc.fileName || "document"}
                className="p-1.5 rounded-lg hover:bg-sky-500/10 text-sky-400 transition-colors"
                title="Download file"
              >
                <Download size={14} />
              </a>
            )}
            {canEditThisDraft && (
              <button onClick={() => openEdit(doc)} className="p-1.5 rounded-lg hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors">
                <Edit size={14} />
              </button>
            )}
            {canApproveDraft && (
              <button onClick={() => handleApprove(doc.id)} className="p-1.5 rounded-lg hover:bg-emerald-500/10 text-muted-foreground hover:text-emerald-400 transition-colors" title="Approve">
                <CheckCircle size={14} />
              </button>
            )}
            {canDeleteDoc && (
              <button onClick={() => handleDelete(doc.id)} className="p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors">
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-start gap-3 flex-1">
          <div className={cn("mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center border shrink-0", typeCls)}>
            {hasFile ? <Paperclip size={14} /> : <FileText size={14} />}
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold text-foreground text-sm leading-tight truncate">{doc.title}</h3>
            {hasFile ? (
              <p className="text-xs text-muted-foreground mt-1 truncate flex items-center gap-1">
                <Paperclip size={10} /> {doc.fileName || "Attached file"}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground mt-1 line-clamp-2 leading-relaxed">{doc.content}</p>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display text-foreground">Documents</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {isEmployee ? "Submit drafts for manager review" : "Manage department policies, guides, and frameworks"}
          </p>
        </div>
        <button onClick={openCreate} className="rpg-button rpg-button-primary flex items-center gap-2">
          <Plus size={16} /> {isEmployee ? "Submit Draft" : "New Document"}
        </button>
      </div>

      {canManage && drafts.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm uppercase tracking-widest text-amber-400 font-semibold flex items-center gap-2">
            <Clock size={14} /> Pending Approval ({drafts.length})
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
            <div className="flex items-center gap-2 flex-wrap">
              <span className={cn("text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold", TYPE_COLORS[viewDoc.type])}>
                {viewDoc.type}
              </span>
              <span className={cn("text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border font-semibold flex items-center gap-1", STATUS_BADGE[viewDoc.status].cls)}>
                {STATUS_BADGE[viewDoc.status].label}
              </span>
            </div>

            {viewDoc.fileUrl && (
              <div className="bg-sky-500/5 border border-sky-500/20 rounded-xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Paperclip size={16} className="text-sky-400 shrink-0" />
                  <span className="text-sm text-foreground/90 truncate">{viewDoc.fileName || "Attached file"}</span>
                </div>
                <a
                  href={getDownloadUrl(viewDoc.fileUrl)}
                  download={viewDoc.fileName || "document"}
                  className="rpg-button flex items-center gap-2 text-sky-400 border-sky-500/30 hover:bg-sky-500/10 shrink-0"
                >
                  <Download size={14} /> Download
                </a>
              </div>
            )}

            {viewDoc.content && (
              <div className="bg-black/20 rounded-xl p-5 border border-white/[0.06]">
                <p className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">{viewDoc.content}</p>
              </div>
            )}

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
            <input {...register("title")} className="rpg-input" placeholder="Document title..." />
            {errors.title && <p className="text-destructive text-xs mt-1">{errors.title.message}</p>}
          </div>

          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">Type</label>
            <select {...register("type")} className="rpg-input bg-card appearance-none">
              <option value={DocumentType.POLICY}>Policy</option>
              <option value={DocumentType.PROCEDURE}>Procedure</option>
              <option value={DocumentType.GUIDE}>Guide</option>
              <option value={DocumentType.KPI}>KPI</option>
              <option value={DocumentType.OKR}>OKR</option>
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

          {/* Hidden fields for fileUrl */}
          <input type="hidden" {...register("fileUrl")} />
          <input type="hidden" {...register("fileName")} />

          {/* File Upload */}
          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-2">Attach File (optional)</label>
            {(selectedFile || watchedFileName) ? (
              <div className="flex items-center gap-3 p-3 bg-sky-500/5 border border-sky-500/20 rounded-xl">
                <Paperclip size={16} className="text-sky-400 shrink-0" />
                <span className="text-sm text-foreground/90 flex-1 truncate">
                  {selectedFile?.name || watchedFileName}
                </span>
                <button type="button" onClick={clearFile} className="text-muted-foreground hover:text-destructive transition-colors">
                  <X size={16} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full rpg-input flex items-center justify-center gap-2 text-muted-foreground hover:text-foreground hover:border-primary/30 transition-colors cursor-pointer py-4 border-dashed"
              >
                <Upload size={16} /> Click to attach PDF, Word, or any file
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.png,.jpg,.jpeg"
              onChange={handleFileSelect}
            />
          </div>

          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground mb-1">
              Description / Notes <span className="text-muted-foreground/50">(optional if file attached)</span>
            </label>
            <textarea {...register("content")} className="rpg-input min-h-[100px] resize-y" placeholder="Add notes, context, or the full document content..." />
          </div>

          {uploadError && (
            <div className="p-3 bg-destructive/10 border border-destructive/30 rounded-xl text-destructive text-xs">
              {uploadError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-white/[0.06]">
            <button type="button" onClick={() => setIsModalOpen(false)} className="rpg-button">Cancel</button>
            <button
              type="submit"
              disabled={createMutation.isPending || updateMutation.isPending || isUploading}
              className="rpg-button rpg-button-primary flex items-center gap-2"
            >
              {isUploading ? (
                <><Loader2 size={14} className="animate-spin" /> Uploading...</>
              ) : (createMutation.isPending || updateMutation.isPending) ? (
                <><Loader2 size={14} className="animate-spin" /> Saving...</>
              ) : (
                isEmployee && !editingDoc ? "Submit for Review" : "Save Document"
              )}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
