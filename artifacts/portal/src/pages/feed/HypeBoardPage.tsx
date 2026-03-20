import React, { useState } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { useListFeedPosts, useCreateFeedPost, useReactToPost } from "@workspace/api-client-react";
import { Loader2, Flame, Plus, Send } from "lucide-react";
import { cn } from "@/lib/utils";

const REACTIONS: { key: "fire" | "party" | "rocket"; emoji: string; label: string }[] = [
  { key: "fire", emoji: "🔥", label: "Fire" },
  { key: "party", emoji: "🎉", label: "Party" },
  { key: "rocket", emoji: "🚀", label: "Rocket" },
];

function timeAgo(dateStr: string) {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = Math.floor((now - then) / 1000);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function HypeBoardPage() {
  const { user } = useAuth();
  const deptId = user?.role !== "SUPER_ADMIN" ? user?.departmentId : undefined;

  const { data: posts, isLoading, refetch } = useListFeedPosts({ departmentId: deptId });
  const createMutation = useCreateFeedPost();
  const reactMutation = useReactToPost();

  const [showCompose, setShowCompose] = useState(false);
  const [draftContent, setDraftContent] = useState("");

  const handlePost = async () => {
    if (!draftContent.trim()) return;
    try {
      await createMutation.mutateAsync({ data: { content: draftContent.trim() } });
      setDraftContent("");
      setShowCompose(false);
      refetch();
    } catch (err) {
      console.error(err);
    }
  };

  const handleReact = async (postId: number, reaction: "fire" | "party" | "rocket") => {
    try {
      await reactMutation.mutateAsync({ id: postId, data: { reaction } });
      refetch();
    } catch (err) {
      console.error(err);
    }
  };

  if (isLoading) {
    return <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>;
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex justify-between items-center border-b border-border/50 pb-4">
        <div>
          <h1 className="text-3xl font-display text-primary flex items-center gap-3">
            <Flame className="text-orange-400" />
            Hype Board
          </h1>
          <p className="text-sm text-muted-foreground uppercase tracking-widest mt-1">
            Achievements & Team Wins
          </p>
        </div>
        <button
          onClick={() => setShowCompose(v => !v)}
          className="rpg-button rpg-button-primary flex items-center gap-2"
        >
          <Plus size={16} /> Post Win
        </button>
      </div>

      {showCompose && (
        <div className="rpg-panel p-5 border-primary/30 animate-in fade-in slide-in-from-top-2 duration-200">
          <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3 font-semibold">Share a win with the team</p>
          <textarea
            value={draftContent}
            onChange={e => setDraftContent(e.target.value)}
            placeholder="What did you crush today? 🏆"
            className="rpg-input w-full min-h-[100px] resize-none mb-3"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowCompose(false)} className="rpg-button text-sm">Cancel</button>
            <button
              onClick={handlePost}
              disabled={createMutation.isPending || !draftContent.trim()}
              className="rpg-button rpg-button-primary flex items-center gap-2 text-sm"
            >
              {createMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              Post
            </button>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {posts?.length === 0 && (
          <div className="py-16 text-center text-muted-foreground border border-dashed border-border/50 rounded-xl">
            <Flame className="w-12 h-12 mx-auto mb-3 text-muted-foreground/30" />
            <p className="font-semibold">No wins posted yet.</p>
            <p className="text-sm mt-1">Be the first to share an achievement!</p>
          </div>
        )}

        {posts?.map(post => (
          <div
            key={post.id}
            className={cn(
              "rpg-panel p-5 transition-all duration-200 hover:border-primary/20",
              post.isAutomatedAchievement && "border-amber-500/20 bg-amber-500/[0.03]"
            )}
          >
            <div className="flex items-start gap-4">
              <div className={cn(
                "w-10 h-10 rounded-full flex items-center justify-center text-xl shrink-0 border",
                post.isAutomatedAchievement
                  ? "bg-amber-500/10 border-amber-500/20 text-amber-400"
                  : "bg-primary/10 border-primary/20"
              )}>
                {post.isAutomatedAchievement ? "🤖" : (post.authorAvatar || "🧑")}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-sm font-semibold text-foreground">
                    {post.isAutomatedAchievement ? "Achievement Unlocked" : (post.authorName || "Anonymous")}
                  </span>
                  {post.isAutomatedAchievement && (
                    <span className="text-[10px] uppercase tracking-widest px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-semibold">
                      Auto
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground ml-auto">{timeAgo(post.createdAt)}</span>
                </div>
                <p className="text-sm text-foreground/90 leading-relaxed">{post.content}</p>

                <div className="flex items-center gap-3 mt-4">
                  {REACTIONS.map(r => (
                    <button
                      key={r.key}
                      onClick={() => handleReact(post.id, r.key)}
                      disabled={reactMutation.isPending}
                      className={cn(
                        "flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border transition-all",
                        "border-white/[0.06] bg-white/[0.03] hover:bg-white/[0.06] hover:border-primary/20 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <span className="text-base leading-none">{r.emoji}</span>
                      <span className="font-mono font-semibold text-foreground/70">{post.reactions[r.key]}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
