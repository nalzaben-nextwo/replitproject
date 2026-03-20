import React, { useState } from "react";
import { useListActivityLogs } from "@workspace/api-client-react";
import { Loader2, LogIn, LogOut, FileText, FilePlus, FilePen, FileX, ShieldCheck, Filter, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { format } from "date-fns";

const ACTION_CONFIG: Record<string, { label: string; icon: React.ElementType; color: string }> = {
  SIGN_IN: { label: "Sign In", icon: LogIn, color: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
  SIGN_OUT: { label: "Sign Out", icon: LogOut, color: "text-slate-400 bg-slate-500/10 border-slate-500/20" },
  DOC_CREATE: { label: "Document Created", icon: FilePlus, color: "text-primary bg-primary/10 border-primary/20" },
  DOC_UPDATE: { label: "Document Updated", icon: FilePen, color: "text-accent bg-accent/10 border-accent/20" },
  DOC_DELETE: { label: "Document Deleted", icon: FileX, color: "text-destructive bg-destructive/10 border-destructive/20" },
  DOC_APPROVE: { label: "Document Approved", icon: ShieldCheck, color: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
};

const ALL_ACTIONS = Object.keys(ACTION_CONFIG);

export function ActivityLogPage() {
  const [filterAction, setFilterAction] = useState<string>("");
  const [limit] = useState(200);

  const { data: logs, isLoading, refetch, isFetching } = useListActivityLogs({
    action: filterAction || undefined,
    limit,
  });

  return (
    <div className="space-y-6 animate-in fade-in">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-display text-foreground">Activity Log</h1>
          <p className="text-muted-foreground text-sm mt-1">Full audit trail of sign-ins, sign-outs, and document activity</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Filter size={14} className="text-muted-foreground" />
            <select
              value={filterAction}
              onChange={e => setFilterAction(e.target.value)}
              className="rpg-input bg-card appearance-none text-sm pr-8"
            >
              <option value="">All Activity</option>
              {ALL_ACTIONS.map(a => (
                <option key={a} value={a}>{ACTION_CONFIG[a].label}</option>
              ))}
            </select>
          </div>
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="rpg-button flex items-center gap-2"
          >
            <RefreshCw size={14} className={isFetching ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {/* Summary chips */}
      <div className="flex flex-wrap gap-2">
        {ALL_ACTIONS.map(action => {
          const count = logs?.filter(l => l.action === action).length || 0;
          const cfg = ACTION_CONFIG[action];
          const Icon = cfg.icon;
          return (
            <button
              key={action}
              onClick={() => setFilterAction(filterAction === action ? "" : action)}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-all",
                filterAction === action ? cfg.color : "text-muted-foreground bg-black/20 border-white/[0.06] hover:border-white/[0.1]"
              )}
            >
              <Icon size={11} /> {cfg.label} ({count})
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="animate-spin text-primary w-8 h-8" />
        </div>
      ) : !logs?.length ? (
        <div className="py-12 text-center text-muted-foreground border border-dashed border-border/50 rounded-xl">
          No activity logs found.
        </div>
      ) : (
        <div className="rpg-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/[0.06]">
                  <th className="text-left text-xs uppercase tracking-widest text-muted-foreground font-semibold px-4 py-3">Time</th>
                  <th className="text-left text-xs uppercase tracking-widest text-muted-foreground font-semibold px-4 py-3">Action</th>
                  <th className="text-left text-xs uppercase tracking-widest text-muted-foreground font-semibold px-4 py-3">User</th>
                  <th className="text-left text-xs uppercase tracking-widest text-muted-foreground font-semibold px-4 py-3">Document / Entity</th>
                  <th className="text-left text-xs uppercase tracking-widest text-muted-foreground font-semibold px-4 py-3">IP Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {logs.map(log => {
                  const cfg = ACTION_CONFIG[log.action] || { label: log.action, icon: FileText, color: "text-muted-foreground bg-black/10 border-white/[0.06]" };
                  const Icon = cfg.icon;
                  return (
                    <tr key={log.id} className="hover:bg-white/[0.015] transition-colors">
                      <td className="px-4 py-3 text-muted-foreground font-mono text-xs whitespace-nowrap">
                        {format(new Date(log.createdAt), "MMM d, HH:mm:ss")}
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold", cfg.color)}>
                          <Icon size={11} /> {cfg.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {log.username ? (
                          <div>
                            <p className="font-medium text-foreground">{log.username}</p>
                            <p className="text-xs text-muted-foreground">{log.userEmail}</p>
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs italic">Unknown</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {log.entityTitle ? (
                          <div>
                            <p className="text-foreground">{log.entityTitle}</p>
                            {(log.metadata as Record<string, string> | null)?.type && (
                              <p className="text-xs text-muted-foreground uppercase tracking-widest">
                                {(log.metadata as Record<string, string>).type}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground font-mono text-xs">
                        {log.ipAddress || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-white/[0.06] text-xs text-muted-foreground">
            Showing {logs.length} most recent entries
          </div>
        </div>
      )}
    </div>
  );
}
