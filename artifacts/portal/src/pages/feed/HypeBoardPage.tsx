import React, { useState } from "react";
import { useAuth } from "@/hooks/use-auth-context";
import {
  useListFeedPosts, useCreateFeedPost, useReactToPost,
  useListRecognitions, useCreateRecognition, useListUsers,
} from "@workspace/api-client-react";
import { Loader2, Flame, Plus, Send, Trophy, Star, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Modal } from "@/components/Modal";

const REACTIONS: { key: "fire" | "party" | "rocket"; emoji: string; label: string }[] = [
  { key: "fire", emoji: "🔥", label: "Fire" },
  { key: "party", emoji: "🎉", label: "Party" },
  { key: "rocket", emoji: "🚀", label: "Rocket" },
];

const CORE_VALUES = [
  "Innovation", "Teamwork", "Leadership", "Customer Focus",
  "Integrity", "Excellence", "Growth", "Creativity",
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
  const deptId = user?.role !== "SUPER_ADMIN" ? (user?.departmentId ?? undefined) : undefined;

  const { data: posts, isLoading: postsLoading, refetch: refetchPosts } = useListFeedPosts({ departmentId: deptId });
  const { data: recognitions, isLoading: recsLoading, refetch: refetchRecs } = useListRecognitions();
  const { data: users } = useListUsers();
  const createMutation = useCreateFeedPost();
  const reactMutation = useReactToPost();
  const recognizeMutation = useCreateRecognition();

  const [tab, setTab] = useState<"feed" | "recognitions">("feed");
  const [showCompose, setShowCompose] = useState(false);
  const [draftContent, setDraftContent] = useState("");
  const [recognizeOpen, setRecognizeOpen] = useState(false);
  const [recToUserId, setRecToUserId] = useState<number | "">("");
  const [recMessage, setRecMessage] = useState("");
  const [recValues, setRecValues] = useState<string[]>([]);
  const [recPoints, setRecPoints] = useState(10);
  const [recError, setRecError] = useState("");

  const handlePost = async () => {
    if (!draftContent.trim()) return;
    try {
      await createMutation.mutateAsync({ data: { content: draftContent.trim() } });
      setDraftContent("");
      setShowCompose(false);
      refetchPosts();
    } catch (err) {
      console.error(err);
    }
  };

  const handleReact = async (postId: number, reaction: "fire" | "party" | "rocket") => {
    try {
      await reactMutation.mutateAsync({ id: postId, data: { reaction } });
      refetchPosts();
    } catch (err) {
      console.error(err);
    }
  };

  const toggleValue = (v: string) => {
    setRecValues(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]);
  };

  const submitRecognition = async () => {
    setRecError("");
    if (!recToUserId) { setRecError("Please select a teammate."); return; }
    if (!recMessage.trim()) { setRecError("Please write a message."); return; }
    try {
      await recognizeMutation.mutateAsync({
        data: { toUserId: Number(recToUserId), message: recMessage.trim(), values: recValues, points: recPoints }
      });
      setRecognizeOpen(false);
      setRecToUserId("");
      setRecMessage("");
      setRecValues([]);
      setRecPoints(10);
      refetchRecs();
      refetchPosts();
    } catch (err: unknown) {
      setRecError(err instanceof Error ? err.message : "Failed to send recognition");
    }
  };

  const otherUsers = users?.filter(u => u.id !== user?.id) ?? [];
  const isLoading = tab === "feed" ? postsLoading : recsLoading;

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex justify-between items-start border-b border-border/50 pb-4">
        <div>
          <h1 className="text-3xl font-display text-primary flex items-center gap-3">
            <Flame className="text-orange-400" />
            Hype Board
          </h1>
          <p className="text-sm text-muted-foreground uppercase tracking-widest mt-1">
            Achievements, Wins & Recognition
          </p>
        </div>
        <div className="flex items-center gap-2">
          {tab === "feed" ? (
            <button
              onClick={() => setShowCompose(v => !v)}
              className="rpg-button rpg-button-primary flex items-center gap-2"
            >
              <Plus size={16} /> Post Win
            </button>
          ) : null}
          <button
            onClick={() => { setRecognizeOpen(true); setRecError(""); }}
            className="rpg-button flex items-center gap-2 border-amber-500/40 text-amber-400 hover:bg-amber-500/10"
          >
            <Trophy size={16} /> Recognise
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-black/20 p-1 rounded-xl border border-white/[0.05] w-fit">
        {(["feed", "recognitions"] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              "px-4 py-1.5 rounded-lg text-sm font-semibold transition-all capitalize",
              tab === t
                ? "bg-primary/15 text-primary border border-primary/20"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {t === "feed" ? "🔥 Feed" : "🏆 Recognitions"}
          </button>
        ))}
      </div>

      {showCompose && tab === "feed" && (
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

      {isLoading && (
        <div className="flex justify-center py-16">
          <Loader2 className="animate-spin text-primary w-8 h-8" />
        </div>
      )}

      {/* Feed Tab */}
      {!isLoading && tab === "feed" && (
        <div className="space-y-4">
          {posts?.length === 0 && (
            <div className="py-16 text-center text-muted-foreground border border-dashed border-border/50 rounded-xl">
              <Flame className="w-12 h-12 mx-auto mb-3 text-muted-foreground/30" />
              <p className="font-semibold">No wins posted yet.</p>
              <p className="text-sm mt-1">Be the first to share an achievement!</p>
            </div>
          )}
          {posts?.map(post => {
            const isRecognitionPost = post.content.startsWith("🏆") && post.isAutomatedAchievement;
            return (
              <div
                key={post.id}
                className={cn(
                  "rpg-panel p-5 transition-all duration-200 hover:border-primary/20",
                  isRecognitionPost
                    ? "border-amber-500/25 bg-gradient-to-br from-amber-500/[0.04] to-transparent"
                    : post.isAutomatedAchievement && "border-amber-500/20 bg-amber-500/[0.03]"
                )}
              >
                <div className="flex items-start gap-4">
                  <div className={cn(
                    "w-10 h-10 rounded-full flex items-center justify-center text-xl shrink-0 border",
                    isRecognitionPost
                      ? "bg-amber-500/15 border-amber-500/30 text-amber-400"
                      : post.isAutomatedAchievement
                        ? "bg-amber-500/10 border-amber-500/20 text-amber-400"
                        : "bg-primary/10 border-primary/20"
                  )}>
                    {isRecognitionPost ? "🏆" : post.isAutomatedAchievement ? "🤖" : (post.authorAvatar || "🧑")}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-semibold text-foreground">
                        {isRecognitionPost ? "Recognition" : post.isAutomatedAchievement ? "Achievement Unlocked" : (post.authorName || "Anonymous")}
                      </span>
                      {isRecognitionPost && (
                        <span className="text-[10px] uppercase tracking-widest px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/25 font-semibold">
                          ⭐ Recognition
                        </span>
                      )}
                      {!isRecognitionPost && post.isAutomatedAchievement && (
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
            );
          })}
        </div>
      )}

      {/* Recognitions Tab */}
      {!isLoading && tab === "recognitions" && (
        <div className="space-y-4">
          {recognitions?.length === 0 && (
            <div className="py-16 text-center text-muted-foreground border border-dashed border-border/50 rounded-xl">
              <Trophy className="w-12 h-12 mx-auto mb-3 text-muted-foreground/30" />
              <p className="font-semibold">No recognitions yet.</p>
              <p className="text-sm mt-1">Be the first to recognise a teammate!</p>
            </div>
          )}
          {recognitions?.map(rec => (
            <div key={rec.id} className="rpg-panel p-5 border-amber-500/20 bg-gradient-to-br from-amber-500/[0.04] to-transparent hover:border-amber-500/30 transition-all">
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-xl shrink-0">
                  {rec.fromAvatar || "🧑"}
                </div>
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <span className="text-sm font-bold text-foreground">{rec.fromUsername || "Someone"}</span>
                    <span className="text-xs text-muted-foreground">recognised</span>
                    <span className="text-sm font-bold text-amber-400">{rec.toUsername || "a teammate"}</span>
                    <span className="text-xs text-muted-foreground ml-auto">{timeAgo(rec.createdAt)}</span>
                  </div>
                  <p className="text-sm text-foreground/90 leading-relaxed mb-3">"{rec.message}"</p>
                  <div className="flex flex-wrap gap-2 items-center">
                    {rec.values?.map(v => (
                      <span key={v} className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-primary font-semibold">
                        {v}
                      </span>
                    ))}
                    <span className="ml-auto text-xs font-mono font-bold text-amber-400 border border-amber-500/20 px-2 py-0.5 rounded bg-amber-500/5">
                      +{rec.points} pts
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Give Recognition Modal */}
      <Modal isOpen={recognizeOpen} onClose={() => setRecognizeOpen(false)} title="🏆 Give Recognition">
        <div className="space-y-5">
          <div>
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-semibold block mb-2">Recognise Who?</label>
            <select
              value={recToUserId}
              onChange={e => setRecToUserId(e.target.value ? Number(e.target.value) : "")}
              className="rpg-input w-full"
            >
              <option value="">— Select a teammate —</option>
              {otherUsers.map(u => (
                <option key={u.id} value={u.id}>{u.avatarEmoji} {u.username}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-semibold block mb-2">Message</label>
            <textarea
              value={recMessage}
              onChange={e => setRecMessage(e.target.value)}
              placeholder="What did they do that deserves recognition?"
              className="rpg-input w-full min-h-[90px] resize-none"
            />
          </div>

          <div>
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-semibold block mb-2">Core Values (optional)</label>
            <div className="flex flex-wrap gap-2">
              {CORE_VALUES.map(v => (
                <button
                  key={v}
                  onClick={() => toggleValue(v)}
                  className={cn(
                    "text-xs px-3 py-1.5 rounded-full border font-semibold transition-all",
                    recValues.includes(v)
                      ? "bg-primary/15 border-primary/40 text-primary"
                      : "border-white/[0.08] text-muted-foreground hover:border-primary/20 hover:text-foreground"
                  )}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-semibold block mb-2">
              Points to Award: <span className="text-amber-400 font-bold">{recPoints}</span>
            </label>
            <input
              type="range"
              min={5}
              max={50}
              step={5}
              value={recPoints}
              onChange={e => setRecPoints(Number(e.target.value))}
              className="w-full accent-primary"
            />
            <div className="flex justify-between text-xs text-muted-foreground mt-1">
              <span>5 pts</span><span>50 pts</span>
            </div>
          </div>

          {recError && (
            <p className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2">{recError}</p>
          )}

          <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
            <button onClick={() => setRecognizeOpen(false)} className="rpg-button">Cancel</button>
            <button
              onClick={submitRecognition}
              disabled={recognizeMutation.isPending}
              className="rpg-button rpg-button-primary flex items-center gap-2"
            >
              {recognizeMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Star size={14} />}
              Send Recognition
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
