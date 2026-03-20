import React from "react";
import { useGetRecognitionLeaderboard } from "@workspace/api-client-react";
import { Loader2, Trophy, Star, Medal } from "lucide-react";
import { cn } from "@/lib/utils";

const RANK_COLORS = ["text-yellow-400", "text-slate-300", "text-amber-600"];
const RANK_ICONS = ["🥇", "🥈", "🥉"];

export function LeaderboardPage() {
  const { data: entries, isLoading } = useGetRecognitionLeaderboard();

  if (isLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className="border-b border-border/50 pb-4">
        <h1 className="text-3xl font-display text-primary flex items-center gap-3">
          <Trophy className="text-yellow-400" />
          Recognition Leaderboard
        </h1>
        <p className="text-sm text-muted-foreground uppercase tracking-widest mt-1">
          Top recognised team members
        </p>
      </div>

      {/* Podium for top 3 */}
      {entries && entries.length >= 3 && (
        <div className="grid grid-cols-3 gap-4 mb-6">
          {/* 2nd place */}
          <div className="flex flex-col items-center mt-8">
            <div className="text-4xl mb-2">{entries[1].avatarEmoji}</div>
            <div className="text-2xl mb-1">🥈</div>
            <p className="text-sm font-bold text-foreground text-center">{entries[1].username}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{entries[1].recognitionPoints} pts</p>
            <div className="w-full bg-slate-400/20 border border-slate-400/20 rounded-t-xl mt-3 py-4 text-center">
              <p className="text-2xl font-display text-slate-300">2</p>
            </div>
          </div>
          {/* 1st place */}
          <div className="flex flex-col items-center">
            <div className="text-5xl mb-2">{entries[0].avatarEmoji}</div>
            <div className="text-3xl mb-1">🥇</div>
            <p className="text-sm font-bold text-foreground text-center">{entries[0].username}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{entries[0].recognitionPoints} pts</p>
            <div className="w-full bg-yellow-500/15 border border-yellow-500/20 rounded-t-xl mt-3 py-6 text-center">
              <p className="text-3xl font-display text-yellow-400">1</p>
            </div>
          </div>
          {/* 3rd place */}
          <div className="flex flex-col items-center mt-12">
            <div className="text-3xl mb-2">{entries[2].avatarEmoji}</div>
            <div className="text-xl mb-1">🥉</div>
            <p className="text-sm font-bold text-foreground text-center">{entries[2].username}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{entries[2].recognitionPoints} pts</p>
            <div className="w-full bg-amber-700/20 border border-amber-700/20 rounded-t-xl mt-3 py-3 text-center">
              <p className="text-xl font-display text-amber-600">3</p>
            </div>
          </div>
        </div>
      )}

      {/* Full table */}
      <div className="rpg-panel overflow-hidden">
        <div className="px-6 py-4 border-b border-white/[0.06] flex items-center gap-2">
          <Star className="text-primary w-4 h-4" />
          <span className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">Full Rankings</span>
        </div>
        {!entries || entries.length === 0 ? (
          <div className="py-16 text-center text-muted-foreground">
            <Trophy className="w-12 h-12 mx-auto mb-3 text-muted-foreground/20" />
            <p className="font-semibold">No recognitions yet.</p>
            <p className="text-sm mt-1">Start recognising teammates on the Hype Board!</p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.04]">
            {entries.map((entry) => (
              <div
                key={entry.id}
                className={cn(
                  "flex items-center gap-4 px-6 py-4 transition-colors hover:bg-white/[0.02]",
                  entry.rank <= 3 && "bg-gradient-to-r from-amber-500/[0.03] to-transparent"
                )}
              >
                <div className={cn(
                  "w-8 h-8 rounded-lg flex items-center justify-center font-display font-bold text-sm shrink-0",
                  entry.rank === 1 ? "bg-yellow-500/15 text-yellow-400 border border-yellow-500/20" :
                  entry.rank === 2 ? "bg-slate-400/10 text-slate-300 border border-slate-400/15" :
                  entry.rank === 3 ? "bg-amber-700/15 text-amber-600 border border-amber-700/20" :
                  "bg-white/[0.04] text-muted-foreground border border-white/[0.06]"
                )}>
                  {entry.rank <= 3 ? RANK_ICONS[entry.rank - 1] : entry.rank}
                </div>

                <div className="text-2xl shrink-0">{entry.avatarEmoji}</div>

                <div className="flex-1 min-w-0">
                  <p className={cn(
                    "text-sm font-bold",
                    entry.rank <= 3 ? RANK_COLORS[entry.rank - 1] : "text-foreground"
                  )}>
                    {entry.username}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">{entry.title}</p>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-sm font-mono font-bold text-amber-400">{entry.recognitionPoints} pts</p>
                  <p className="text-xs text-muted-foreground">{entry.recognitionsReceived} received</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
