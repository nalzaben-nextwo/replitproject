import React, { useState, useEffect, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/hooks/use-auth-context";
import { Plus, Edit2, Trash2, X, Save, Download, Swords, Skull, Shield, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";

// ─── Types ────────────────────────────────────────────────────────────────────
interface Boss {
  id: number;
  title: string;
  description: string | null;
  bossEmoji: string;
  departmentId: number | null;
  createdBy: number | null;
  createdByName: string | null;
  status: string;
  currentValue: number;
  dueDate: string | null;
  createdAt: string;
}

interface BountyUser {
  id: number;
  username: string;
  avatarEmoji: string;
}

interface Bounty {
  id: number;
  bossId: number;
  title: string;
  description: string | null;
  type: string;
  assignedUserId: number | null;
  assignedUser: BountyUser | null;
  progressPercentage: number;
  status: string;
  weight: number;
  dueDate: string | null;
  managerComment: string | null;
}

interface DamageEntry {
  id: number;
  bountyTitle: string;
  progressBefore: number;
  progressAfter: number;
  damageDealt: number;
  note: string | null;
  loggedAt: string;
}

interface Department { id: number; name: string; }
interface UserOption  { id: number; username: string; avatarEmoji: string; }

// ─── Helpers ──────────────────────────────────────────────────────────────────
const BASE = import.meta.env.BASE_URL;
const apiFetch = (path: string, opts?: RequestInit) =>
  fetch(`${BASE}${path}`, { credentials: "include", ...opts });

function hpColor(pct: number) {
  if (pct >= 80) return "#22c55e";
  if (pct >= 50) return "#f59e0b";
  if (pct >= 25) return "#ef4444";
  return "#dc2626";
}

function statusBadge(status: string) {
  const map: Record<string, string> = {
    active:    "bg-emerald-500/15 text-emerald-400 border-emerald-500/25",
    completed: "bg-violet-500/15 text-violet-400 border-violet-500/25",
    archived:  "bg-white/5 text-muted-foreground border-border",
    pending:   "bg-white/5 text-muted-foreground border-border",
    in_progress: "bg-blue-500/15 text-blue-400 border-blue-500/25",
    blocked:   "bg-red-500/15 text-red-400 border-red-500/25",
  };
  return map[status] ?? "bg-white/5 text-muted-foreground border-border";
}

function typeBadge(type: string) {
  return type === "QUEST"
    ? "bg-amber-500/15 text-amber-400 border-amber-500/25"
    : "bg-blue-500/15 text-blue-400 border-blue-500/25";
}

function relativeTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

// ─── Boss Health Bar ──────────────────────────────────────────────────────────
function BossHealthBar({ value, prevValue }: { value: number; prevValue: number }) {
  const remaining = Math.max(0, 100 - value);
  const color = hpColor(remaining);
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs font-black">
        <span style={{ color }}>HP {Math.round(remaining)}%</span>
        <span className="text-muted-foreground">{Math.round(value)}% damage dealt</span>
      </div>
      <div className="relative h-5 rounded-full bg-white/5 border border-white/10 overflow-hidden">
        {/* Damage flash */}
        {value > prevValue && (
          <motion.div
            className="absolute inset-0 bg-red-400/30 rounded-full"
            initial={{ opacity: 0.8 }} animate={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
          />
        )}
        {/* HP bar */}
        <motion.div
          className="h-full rounded-full"
          style={{ background: `linear-gradient(90deg, ${color}cc, ${color})` }}
          initial={{ width: `${100 - prevValue}%` }}
          animate={{ width: `${remaining}%` }}
          transition={{ duration: 0.8, ease: "easeOut" }}
        />
        {/* Tick marks */}
        {[25, 50, 75].map(t => (
          <div key={t} className="absolute top-0 bottom-0 w-px bg-white/10" style={{ left: `${t}%` }} />
        ))}
      </div>
    </div>
  );
}

// ─── Bounty Card ─────────────────────────────────────────────────────────────
function BountyCard({
  bounty, canManage, users, editMode, onProgressChange, onDelete, onEdit,
}: {
  bounty: Bounty;
  canManage: boolean;
  users: UserOption[];
  editMode: boolean;
  onProgressChange: (id: number, val: number) => void;
  onDelete: (id: number) => void;
  onEdit: (b: Bounty) => void;
}) {
  const [localPct, setLocalPct] = useState(bounty.progressPercentage);
  const [expanded, setExpanded] = useState(false);
  const sliderRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setLocalPct(bounty.progressPercentage); }, [bounty.progressPercentage]);

  const pct = localPct;
  const barColor = pct >= 100 ? "#22c55e" : pct >= 50 ? "#3b82f6" : "#6366f1";

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("roblox-card p-4 transition-all", bounty.status === "completed" ? "opacity-60" : "")}
    >
      <div className="flex items-start gap-3">
        {/* Type icon */}
        <div className={cn("text-lg w-8 h-8 rounded-lg flex items-center justify-center border flex-shrink-0 mt-0.5",
          bounty.type === "QUEST" ? "bg-amber-500/10 border-amber-500/20" : "bg-blue-500/10 border-blue-500/20")}>
          {bounty.type === "QUEST" ? "📜" : "⚔️"}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-black text-foreground">{bounty.title}</span>
            <span className={cn("text-[10px] font-black px-1.5 py-0.5 rounded-full border", typeBadge(bounty.type))}>
              {bounty.type}
            </span>
            <span className={cn("text-[10px] font-black px-1.5 py-0.5 rounded-full border", statusBadge(bounty.status))}>
              {bounty.status.replace("_", " ")}
            </span>
            {bounty.weight !== 1 && (
              <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full border bg-violet-500/10 text-violet-400 border-violet-500/20">
                ×{bounty.weight} weight
              </span>
            )}
          </div>

          {bounty.assignedUser && (
            <div className="flex items-center gap-1.5 mt-1">
              <span className="text-base">{bounty.assignedUser.avatarEmoji}</span>
              <span className="text-xs text-muted-foreground font-bold">{bounty.assignedUser.username}</span>
            </div>
          )}

          {/* Progress slider */}
          <div className="mt-3 space-y-1.5">
            <div className="flex justify-between text-xs font-bold">
              <span className="text-muted-foreground">Progress</span>
              <span style={{ color: barColor }} className="font-black">{pct}%</span>
            </div>
            <div className="relative h-2 rounded-full bg-white/5 overflow-hidden">
              <motion.div
                className="h-full rounded-full"
                style={{ background: `linear-gradient(90deg, ${barColor}99, ${barColor})` }}
                animate={{ width: `${pct}%` }}
                transition={{ duration: 0.3 }}
              />
            </div>
            <input
              ref={sliderRef}
              type="range" min={0} max={100} step={5}
              value={localPct}
              onChange={e => setLocalPct(Number(e.target.value))}
              onMouseUp={() => onProgressChange(bounty.id, localPct)}
              onTouchEnd={() => onProgressChange(bounty.id, localPct)}
              className="w-full h-1 accent-primary cursor-pointer"
              style={{ accentColor: barColor }}
            />
          </div>

          {bounty.description && (
            <button className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground mt-2 transition-colors"
              onClick={() => setExpanded(e => !e)}>
              {expanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
              {expanded ? "Hide" : "Details"}
            </button>
          )}
          <AnimatePresence>
            {expanded && bounty.description && (
              <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }} className="text-xs text-muted-foreground mt-1.5 overflow-hidden">
                {bounty.description}
              </motion.p>
            )}
          </AnimatePresence>

          {bounty.managerComment && (
            <p className="text-xs text-amber-400 mt-2 bg-amber-500/10 border border-amber-500/20 px-2 py-1.5 rounded-lg">
              💬 {bounty.managerComment}
            </p>
          )}
        </div>

        {/* Actions */}
        {editMode && canManage && (
          <div className="flex gap-1 flex-shrink-0">
            <button onClick={() => onEdit(bounty)}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors">
              <Edit2 size={13} />
            </button>
            <button onClick={() => onDelete(bounty.id)}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors">
              <Trash2 size={13} />
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ─── Boss Form Modal ──────────────────────────────────────────────────────────
function BossFormModal({
  existing, departments, onClose, onSaved,
}: {
  existing?: Boss;
  departments: Department[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState({
    title: existing?.title ?? "",
    description: existing?.description ?? "",
    bossEmoji: existing?.bossEmoji ?? "👹",
    departmentId: existing?.departmentId?.toString() ?? "",
    dueDate: existing?.dueDate ?? "",
    status: existing?.status ?? "active",
  });
  const [saving, setSaving] = useState(false);

  const BOSS_EMOJIS = ["👹","👾","🐉","💀","👿","🦹","🧟","🐺","🔱","⚡","🔥","💣","☠️","🦇","🌑"];

  async function save() {
    if (!form.title.trim()) { toast({ title: "Title required", variant: "destructive" }); return; }
    setSaving(true);
    try {
      const body = { ...form, departmentId: form.departmentId ? Number(form.departmentId) : null, dueDate: form.dueDate || null };
      const res = existing
        ? await apiFetch(`api/campaigns/${existing.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        : await apiFetch("api/campaigns", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json()).message);
      toast({ title: existing ? "Campaign updated!" : "Campaign spawned!" });
      onSaved();
    } catch (e) {
      toast({ title: String(e), variant: "destructive" });
    } finally { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
        className="roblox-card w-full max-w-md p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-black text-foreground">{existing ? "Edit Campaign" : "⚔️ Spawn New Boss"}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        {/* Emoji picker */}
        <div>
          <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-2 block">Boss Avatar</label>
          <div className="flex flex-wrap gap-2">
            {BOSS_EMOJIS.map(e => (
              <button key={e} onClick={() => setForm(f => ({ ...f, bossEmoji: e }))}
                className={cn("text-2xl w-10 h-10 rounded-xl border transition-all hover:scale-110",
                  form.bossEmoji === e ? "border-primary bg-primary/15 scale-110" : "border-border hover:border-primary/40")}>
                {e}
              </button>
            ))}
            <input value={form.bossEmoji} onChange={e => setForm(f => ({ ...f, bossEmoji: e.target.value }))}
              className="rpg-input w-12 text-center text-xl" maxLength={2} placeholder="✏️" />
          </div>
        </div>

        <div>
          <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Campaign Title *</label>
          <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
            className="rpg-input w-full" placeholder="Q3 Revenue Growth" />
        </div>

        <div>
          <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Description</label>
          <textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
            className="rpg-input w-full resize-none" rows={2} placeholder="What must the team achieve?" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Department</label>
            <select value={form.departmentId} onChange={e => setForm(f => ({ ...f, departmentId: e.target.value }))}
              className="rpg-input w-full">
              <option value="">— All departments —</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Due Date</label>
            <input type="date" value={form.dueDate} onChange={e => setForm(f => ({ ...f, dueDate: e.target.value }))}
              className="rpg-input w-full" />
          </div>
        </div>

        {existing && (
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Status</label>
            <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))} className="rpg-input w-full">
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        )}

        <div className="flex gap-3 pt-2">
          <button onClick={save} disabled={saving}
            className="flex-1 rpg-btn-primary flex items-center justify-center gap-2">
            <Save size={14} />{saving ? "Saving…" : existing ? "Save Changes" : "Spawn Boss"}
          </button>
          <button onClick={onClose} className="rpg-btn-secondary">Cancel</button>
        </div>
      </motion.div>
    </div>
  );
}

// ─── Bounty Form Modal ────────────────────────────────────────────────────────
function BountyFormModal({
  existing, bossId, users, onClose, onSaved,
}: {
  existing?: Bounty;
  bossId: number;
  users: UserOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState({
    title: existing?.title ?? "",
    description: existing?.description ?? "",
    type: existing?.type ?? "TASK",
    assignedUserId: existing?.assignedUserId?.toString() ?? "",
    weight: existing?.weight?.toString() ?? "1",
    dueDate: existing?.dueDate ?? "",
    managerComment: existing?.managerComment ?? "",
  });
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!form.title.trim()) { toast({ title: "Title required", variant: "destructive" }); return; }
    setSaving(true);
    try {
      const body = {
        ...form,
        assignedUserId: form.assignedUserId ? Number(form.assignedUserId) : null,
        weight: Number(form.weight) || 1,
        dueDate: form.dueDate || null,
      };
      const res = existing
        ? await apiFetch(`api/bounties/${existing.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        : await apiFetch(`api/campaigns/${bossId}/bounties`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json()).message);
      toast({ title: existing ? "Bounty updated!" : "Bounty posted!" });
      onSaved();
    } catch (e) {
      toast({ title: String(e), variant: "destructive" });
    } finally { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
        className="roblox-card w-full max-w-md p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-black text-foreground">{existing ? "Edit Bounty" : "📋 Post New Bounty"}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        <div>
          <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Title *</label>
          <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
            className="rpg-input w-full" placeholder="Complete onboarding document" />
        </div>

        <div>
          <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Description</label>
          <textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
            className="rpg-input w-full resize-none" rows={2} placeholder="Additional details…" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Type</label>
            <select value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))} className="rpg-input w-full">
              <option value="TASK">⚔️ Task</option>
              <option value="QUEST">📜 Quest</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Weight</label>
            <input type="number" min={0.1} max={10} step={0.1} value={form.weight}
              onChange={e => setForm(f => ({ ...f, weight: e.target.value }))} className="rpg-input w-full" />
          </div>
        </div>

        <div>
          <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Assign To</label>
          <select value={form.assignedUserId} onChange={e => setForm(f => ({ ...f, assignedUserId: e.target.value }))} className="rpg-input w-full">
            <option value="">— Unassigned —</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.avatarEmoji} {u.username}</option>)}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Due Date</label>
            <input type="date" value={form.dueDate} onChange={e => setForm(f => ({ ...f, dueDate: e.target.value }))} className="rpg-input w-full" />
          </div>
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-muted-foreground mb-1.5 block">Comment</label>
            <input value={form.managerComment} onChange={e => setForm(f => ({ ...f, managerComment: e.target.value }))}
              className="rpg-input w-full" placeholder="Optional note…" />
          </div>
        </div>

        <div className="flex gap-3 pt-2">
          <button onClick={save} disabled={saving}
            className="flex-1 rpg-btn-primary flex items-center justify-center gap-2">
            <Save size={14} />{saving ? "Saving…" : existing ? "Save Changes" : "Post Bounty"}
          </button>
          <button onClick={onClose} className="rpg-btn-secondary">Cancel</button>
        </div>
      </motion.div>
    </div>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────
export function CampaignDashboardPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const canManage = user?.role === "SUPER_ADMIN" || user?.role === "MANAGER";

  const [bosses, setBosses]           = useState<Boss[]>([]);
  const [bounties, setBounties]       = useState<Bounty[]>([]);
  const [damageLog, setDamageLog]     = useState<DamageEntry[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers]             = useState<UserOption[]>([]);
  const [selectedBossId, setSelectedBossId] = useState<number | null>(null);
  const [loadingBosses, setLoadingBosses]   = useState(true);
  const [loadingBounties, setLoadingBounties] = useState(false);
  const [editMode, setEditMode]       = useState(false);
  const [prevBossValue, setPrevBossValue] = useState(0);

  // Modals
  const [bossModal, setBossModal]     = useState<"new" | Boss | null>(null);
  const [bountyModal, setBountyModal] = useState<"new" | Bounty | null>(null);

  const selectedBoss = bosses.find(b => b.id === selectedBossId) ?? null;

  // Load bosses + departments + users
  const loadBosses = useCallback(async () => {
    setLoadingBosses(true);
    try {
      const [bRes, dRes, uRes] = await Promise.all([
        apiFetch("api/campaigns"),
        apiFetch("api/departments"),
        apiFetch("api/users"),
      ]);
      if (bRes.ok) {
        const data: Boss[] = await bRes.json();
        setBosses(data);
        if (data.length > 0 && !selectedBossId) {
          setSelectedBossId(data[0].id);
          setPrevBossValue(data[0].currentValue);
        }
      }
      if (dRes.ok) setDepartments(await dRes.json());
      if (uRes.ok) {
        const raw = await uRes.json();
        setUsers(raw.map((u: { id: number; username: string; avatarEmoji: string }) => ({
          id: u.id, username: u.username, avatarEmoji: u.avatarEmoji,
        })));
      }
    } finally { setLoadingBosses(false); }
  }, [selectedBossId]);

  useEffect(() => { loadBosses(); }, []);

  // Load bounties + damage log when boss changes
  const loadBossData = useCallback(async (bossId: number) => {
    setLoadingBounties(true);
    try {
      const [bRes, lRes] = await Promise.all([
        apiFetch(`api/campaigns/${bossId}/bounties`),
        apiFetch(`api/campaigns/${bossId}/damage-log`),
      ]);
      if (bRes.ok) setBounties(await bRes.json());
      if (lRes.ok) setDamageLog(await lRes.json());
    } finally { setLoadingBounties(false); }
  }, []);

  useEffect(() => {
    if (selectedBossId) loadBossData(selectedBossId);
    else { setBounties([]); setDamageLog([]); }
  }, [selectedBossId, loadBossData]);

  // Select a boss
  function selectBoss(boss: Boss) {
    setPrevBossValue(boss.currentValue);
    setSelectedBossId(boss.id);
  }

  // Refresh boss list and keep current boss fresh
  async function refresh() {
    const res = await apiFetch("api/campaigns");
    if (!res.ok) return;
    const data: Boss[] = await res.json();
    setBosses(data);
    if (selectedBossId) {
      const fresh = data.find(b => b.id === selectedBossId);
      if (fresh) {
        setPrevBossValue(selectedBoss?.currentValue ?? fresh.currentValue);
      }
      await loadBossData(selectedBossId);
    }
  }

  // Progress update
  async function updateProgress(bountyId: number, val: number) {
    const res = await apiFetch(`api/bounties/${bountyId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ progressPercentage: val }),
    });
    if (!res.ok) { toast({ title: "Failed to save", variant: "destructive" }); return; }
    await refresh();
  }

  // Delete bounty
  async function deleteBounty(id: number) {
    if (!confirm("Remove this bounty?")) return;
    await apiFetch(`api/bounties/${id}`, { method: "DELETE" });
    await refresh();
    toast({ title: "Bounty removed" });
  }

  // Delete boss
  async function deleteBoss(id: number) {
    if (!confirm("Delete this campaign and all its bounties?")) return;
    await apiFetch(`api/campaigns/${id}`, { method: "DELETE" });
    const remaining = bosses.filter(b => b.id !== id);
    setBosses(remaining);
    if (remaining.length > 0) selectBoss(remaining[0]);
    else { setSelectedBossId(null); setBounties([]); setDamageLog([]); }
    toast({ title: "Campaign deleted" });
  }

  // Export report
  async function exportReport() {
    if (!selectedBossId) return;
    const res = await apiFetch(`api/campaigns/${selectedBossId}/report`);
    if (!res.ok) return;
    const { text, bossTitle } = await res.json();
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${bossTitle.replace(/[^a-z0-9]/gi, "_")}_report.txt`;
    a.click(); URL.revokeObjectURL(url);
    toast({ title: "Report exported!" });
  }

  // ── Render ───────────────────────────────────────────────────────────────────
  if (loadingBosses) {
    return (
      <div className="flex flex-col items-center justify-center py-32 gap-4">
        <div className="text-6xl animate-bounce">⚔️</div>
        <p className="text-muted-foreground font-bold">Loading campaigns…</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* ── Header ── */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-4xl text-foreground">⚔️ Campaign Dashboard</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {bosses.length} campaign{bosses.length !== 1 ? "s" : ""} · Defeat the bosses to win the quarter
          </p>
        </div>
        <div className="flex gap-2">
          {canManage && (
            <>
              <button onClick={() => setEditMode(e => !e)}
                className={cn("rpg-btn-secondary flex items-center gap-2 text-sm",
                  editMode ? "border-primary/40 text-primary bg-primary/10" : "")}>
                <Shield size={14} />{editMode ? "Exit Edit Mode" : "Edit Mode"}
              </button>
              <button onClick={() => setBossModal("new")}
                className="rpg-btn-primary flex items-center gap-2 text-sm">
                <Plus size={14} />New Campaign
              </button>
            </>
          )}
        </div>
      </div>

      {/* ── Campaign selector tabs ── */}
      {bosses.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {bosses.map(boss => {
            const hp = Math.max(0, 100 - boss.currentValue);
            const col = hpColor(hp);
            return (
              <button key={boss.id}
                onClick={() => selectBoss(boss)}
                className={cn("flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-bold transition-all",
                  selectedBossId === boss.id
                    ? "border-primary/40 bg-primary/10 text-foreground"
                    : "border-border text-muted-foreground hover:border-primary/30 hover:text-foreground hover:bg-white/3")}>
                <span className="text-base">{boss.bossEmoji}</span>
                <span className="max-w-[120px] truncate">{boss.title}</span>
                <span className="text-xs font-black" style={{ color: col }}>{Math.round(hp)}% HP</span>
              </button>
            );
          })}
        </div>
      )}

      {/* ── No campaigns ── */}
      {bosses.length === 0 && (
        <div className="roblox-card p-20 text-center">
          <div className="text-6xl mb-4">🏜️</div>
          <p className="font-black text-xl text-foreground">No Active Campaigns</p>
          <p className="text-muted-foreground text-sm mt-2">
            {canManage ? "Spawn your first boss to get the team fighting." : "No campaigns have been assigned to you yet."}
          </p>
          {canManage && (
            <button onClick={() => setBossModal("new")} className="rpg-btn-primary mt-6 flex items-center gap-2 mx-auto">
              <Plus size={14} />Spawn First Boss
            </button>
          )}
        </div>
      )}

      {/* ── Main layout: left (boss + bounties) + right (damage log) ── */}
      {selectedBoss && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* ── LEFT: Boss + Bounties ── */}
          <div className="lg:col-span-2 space-y-4">
            {/* Boss Card */}
            <motion.div layout className="roblox-card p-5 space-y-4" style={{
              borderColor: selectedBoss.status === "completed" ? "#7c3aed40" : "#ffffff20",
              boxShadow: selectedBoss.status === "completed" ? "0 0 30px #7c3aed20" : undefined,
            }}>
              <div className="flex items-start gap-4">
                <motion.div
                  animate={selectedBoss.status !== "completed" ? { rotate: [0, -5, 5, -3, 3, 0] } : {}}
                  transition={{ repeat: Infinity, duration: 4, ease: "easeInOut" }}
                  className="text-6xl flex-shrink-0"
                >
                  {selectedBoss.bossEmoji}
                </motion.div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-2xl font-black text-foreground">{selectedBoss.title}</h2>
                    <span className={cn("text-xs font-black px-2 py-0.5 rounded-full border", statusBadge(selectedBoss.status))}>
                      {selectedBoss.status}
                    </span>
                  </div>
                  {selectedBoss.description && (
                    <p className="text-sm text-muted-foreground mt-1">{selectedBoss.description}</p>
                  )}
                  <div className="flex gap-3 mt-2 text-xs text-muted-foreground">
                    {selectedBoss.dueDate && (
                      <span>📅 Due: {new Date(selectedBoss.dueDate).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                    )}
                    {selectedBoss.createdByName && (
                      <span>⚔️ Spawned by {selectedBoss.createdByName}</span>
                    )}
                    <span>🎯 {bounties.length} bounties</span>
                  </div>
                </div>

                {editMode && canManage && (
                  <div className="flex gap-1">
                    <button onClick={() => setBossModal(selectedBoss)}
                      className="p-2 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors">
                      <Edit2 size={14} />
                    </button>
                    <button onClick={() => deleteBoss(selectedBoss.id)}
                      className="p-2 rounded-lg text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors">
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>

              {/* Boss health bar */}
              <BossHealthBar value={selectedBoss.currentValue} prevValue={prevBossValue} />

              {/* Bounty summary */}
              {bounties.length > 0 && (
                <div className="grid grid-cols-3 gap-2 text-center">
                  {[
                    { label: "Pending",     val: bounties.filter(b => b.status === "pending").length,     color: "text-muted-foreground" },
                    { label: "In Progress", val: bounties.filter(b => b.status === "in_progress").length, color: "text-blue-400" },
                    { label: "Completed",   val: bounties.filter(b => b.status === "completed").length,   color: "text-emerald-400" },
                  ].map(s => (
                    <div key={s.label} className="bg-white/3 rounded-xl p-2 border border-border">
                      <p className={cn("text-xl font-black", s.color)}>{s.val}</p>
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{s.label}</p>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>

            {/* Bounties */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-lg font-black text-foreground flex items-center gap-2">
                  <Swords size={16} className="text-primary" /> Active Bounties
                </h3>
                {editMode && canManage && (
                  <button onClick={() => setBountyModal("new")}
                    className="rpg-btn-primary text-xs flex items-center gap-1.5 px-3 py-1.5">
                    <Plus size={12} />Add Bounty
                  </button>
                )}
              </div>

              {loadingBounties ? (
                <div className="flex justify-center py-10"><div className="text-3xl animate-bounce">📋</div></div>
              ) : bounties.length === 0 ? (
                <div className="roblox-card p-12 text-center text-muted-foreground">
                  <div className="text-4xl mb-3">📭</div>
                  <p className="font-black">No bounties posted</p>
                  {canManage && <p className="text-sm mt-1">Add bounties so the team can fight this boss.</p>}
                </div>
              ) : (
                <div className="space-y-3">
                  <AnimatePresence>
                    {bounties.map(b => (
                      <BountyCard
                        key={b.id}
                        bounty={b}
                        canManage={canManage}
                        users={users}
                        editMode={editMode}
                        onProgressChange={updateProgress}
                        onDelete={deleteBounty}
                        onEdit={b => setBountyModal(b)}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              )}
            </div>
          </div>

          {/* ── RIGHT: Damage Log ── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-foreground flex items-center gap-2">
                <Skull size={16} className="text-red-400" /> Damage Log
              </h3>
              {canManage && (
                <button onClick={exportReport}
                  className="rpg-btn-secondary text-xs flex items-center gap-1.5 px-3 py-1.5">
                  <Download size={12} />Export Report
                </button>
              )}
            </div>

            <div className="roblox-card p-4 space-y-2 max-h-[70vh] overflow-y-auto">
              {damageLog.length === 0 ? (
                <div className="py-10 text-center text-muted-foreground">
                  <div className="text-3xl mb-2">📜</div>
                  <p className="text-sm font-bold">No activity yet</p>
                  <p className="text-xs mt-1">Updates will appear here as bounties progress.</p>
                </div>
              ) : (
                <AnimatePresence>
                  {damageLog.map(entry => {
                    const dmg = entry.damageDealt;
                    const positive = dmg > 0;
                    return (
                      <motion.div key={entry.id}
                        initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }}
                        className="flex gap-2.5 py-2 border-b border-border/50 last:border-0">
                        <div className="text-lg flex-shrink-0 mt-0.5">
                          {entry.progressAfter >= 100 ? "💀" : positive ? "⚔️" : "🛡️"}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs text-foreground leading-snug">{entry.note}</p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className={cn("text-[11px] font-black tabular-nums",
                              positive ? "text-red-400" : "text-blue-400")}>
                              {positive ? "-" : "+"}{Math.abs(Math.round(dmg * 100) / 100)} HP
                            </span>
                            <span className="text-[10px] text-muted-foreground">{relativeTime(entry.loggedAt)}</span>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Modals ── */}
      <AnimatePresence>
        {bossModal && (
          <BossFormModal
            existing={bossModal === "new" ? undefined : bossModal}
            departments={departments}
            onClose={() => setBossModal(null)}
            onSaved={async () => { setBossModal(null); await loadBosses(); }}
          />
        )}
        {bountyModal && selectedBoss && (
          <BountyFormModal
            existing={bountyModal === "new" ? undefined : bountyModal}
            bossId={selectedBoss.id}
            users={users}
            onClose={() => setBountyModal(null)}
            onSaved={async () => { setBountyModal(null); await refresh(); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
