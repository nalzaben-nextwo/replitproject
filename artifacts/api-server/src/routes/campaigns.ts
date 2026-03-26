import { Router, type IRouter } from "express";
import { db, campaignBossesTable, bountiesTable, damageLogTable, usersTable } from "@workspace/db";
import { eq, desc, and, or } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";

const router: IRouter = Router();

// ─── Helper: recompute boss.current_value from bounty progresses ──────────────
async function recalcBossProgress(bossId: number) {
  const bounties = await db.select().from(bountiesTable).where(eq(bountiesTable.bossId, bossId));
  if (bounties.length === 0) {
    await db.update(campaignBossesTable).set({ currentValue: 0, updatedAt: new Date() }).where(eq(campaignBossesTable.id, bossId));
    return;
  }
  const totalWeight = bounties.reduce((s, b) => s + b.weight, 0);
  const weightedProgress = bounties.reduce((s, b) => s + b.progressPercentage * b.weight, 0);
  const progress = totalWeight > 0 ? weightedProgress / totalWeight : 0;
  const newStatus = progress >= 100 ? "completed" : "active";
  await db.update(campaignBossesTable)
    .set({ currentValue: Math.min(100, progress), updatedAt: new Date(), status: newStatus })
    .where(eq(campaignBossesTable.id, bossId));
}

// ─── GET /api/campaigns ───────────────────────────────────────────────────────
router.get("/campaigns", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const canManage = user.role === "SUPER_ADMIN" || user.role === "MANAGER";

    let bosses;
    if (canManage) {
      bosses = await db.select().from(campaignBossesTable).orderBy(desc(campaignBossesTable.createdAt));
    } else {
      // Employees only see bosses where they have a bounty
      const myBounties = await db.select({ bossId: bountiesTable.bossId })
        .from(bountiesTable).where(eq(bountiesTable.assignedUserId, user.id));
      const bossIds = [...new Set(myBounties.map(b => b.bossId))];
      if (bossIds.length === 0) { res.json([]); return; }
      bosses = await db.select().from(campaignBossesTable)
        .where(or(...bossIds.map(id => eq(campaignBossesTable.id, id))))
        .orderBy(desc(campaignBossesTable.createdAt));
    }

    // Attach creator username
    const creatorIds = [...new Set(bosses.map(b => b.createdBy).filter(Boolean))];
    const creators = creatorIds.length > 0
      ? await db.select({ id: usersTable.id, username: usersTable.username }).from(usersTable)
          .where(or(...creatorIds.map(id => eq(usersTable.id, id!))))
      : [];
    const creatorMap = Object.fromEntries(creators.map(c => [c.id, c.username]));

    res.json(bosses.map(b => ({ ...b, createdByName: creatorMap[b.createdBy ?? 0] ?? null })));
  } catch (e) { res.status(500).json({ message: String(e) }); }
});

// ─── POST /api/campaigns ──────────────────────────────────────────────────────
router.post("/campaigns", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const { title, description, bossEmoji, departmentId, dueDate } = req.body;
    if (!title?.trim()) { res.status(400).json({ message: "Title required" }); return; }
    const [boss] = await db.insert(campaignBossesTable).values({
      title: title.trim(),
      description: description?.trim() || null,
      bossEmoji: bossEmoji?.trim() || "👹",
      departmentId: departmentId ? Number(departmentId) : null,
      createdBy: req.user!.id,
      dueDate: dueDate || null,
    }).returning();
    res.status(201).json(boss);
  } catch (e) { res.status(500).json({ message: String(e) }); }
});

// ─── PATCH /api/campaigns/:id ─────────────────────────────────────────────────
router.patch("/campaigns/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { title, description, bossEmoji, departmentId, dueDate, status } = req.body;
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (title !== undefined) updates.title = title.trim();
    if (description !== undefined) updates.description = description?.trim() || null;
    if (bossEmoji !== undefined) updates.bossEmoji = bossEmoji.trim() || "👹";
    if (departmentId !== undefined) updates.departmentId = departmentId ? Number(departmentId) : null;
    if (dueDate !== undefined) updates.dueDate = dueDate || null;
    if (status !== undefined) updates.status = status;
    const [boss] = await db.update(campaignBossesTable).set(updates).where(eq(campaignBossesTable.id, id)).returning();
    if (!boss) { res.status(404).json({ message: "Campaign not found" }); return; }
    res.json(boss);
  } catch (e) { res.status(500).json({ message: String(e) }); }
});

// ─── DELETE /api/campaigns/:id ────────────────────────────────────────────────
router.delete("/campaigns/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(campaignBossesTable).where(eq(campaignBossesTable.id, id));
    res.json({ message: "Campaign deleted" });
  } catch (e) { res.status(500).json({ message: String(e) }); }
});

// ─── GET /api/campaigns/:id/bounties ─────────────────────────────────────────
router.get("/campaigns/:id/bounties", requireAuth, async (req, res) => {
  try {
    const bossId = Number(req.params.id);
    const bounties = await db.select().from(bountiesTable)
      .where(eq(bountiesTable.bossId, bossId))
      .orderBy(bountiesTable.createdAt);

    // Attach assigned user info
    const userIds = [...new Set(bounties.map(b => b.assignedUserId).filter(Boolean))];
    const users = userIds.length > 0
      ? await db.select({ id: usersTable.id, username: usersTable.username, avatarEmoji: usersTable.avatarEmoji })
          .from(usersTable).where(or(...userIds.map(id => eq(usersTable.id, id!))))
      : [];
    const userMap = Object.fromEntries(users.map(u => [u.id, u]));

    res.json(bounties.map(b => ({
      ...b,
      assignedUser: b.assignedUserId ? userMap[b.assignedUserId] ?? null : null,
    })));
  } catch (e) { res.status(500).json({ message: String(e) }); }
});

// ─── POST /api/campaigns/:id/bounties ────────────────────────────────────────
router.post("/campaigns/:id/bounties", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const bossId = Number(req.params.id);
    const { title, description, type, assignedUserId, weight, dueDate } = req.body;
    if (!title?.trim()) { res.status(400).json({ message: "Title required" }); return; }
    const [bounty] = await db.insert(bountiesTable).values({
      bossId,
      title: title.trim(),
      description: description?.trim() || null,
      type: type || "TASK",
      assignedUserId: assignedUserId ? Number(assignedUserId) : null,
      weight: weight ? Number(weight) : 1.0,
      dueDate: dueDate || null,
    }).returning();
    await recalcBossProgress(bossId);
    res.status(201).json(bounty);
  } catch (e) { res.status(500).json({ message: String(e) }); }
});

// ─── PATCH /api/bounties/:id ──────────────────────────────────────────────────
router.patch("/bounties/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const user = req.user!;
    const canManage = user.role === "SUPER_ADMIN" || user.role === "MANAGER";

    const [current] = await db.select().from(bountiesTable).where(eq(bountiesTable.id, id)).limit(1);
    if (!current) { res.status(404).json({ message: "Bounty not found" }); return; }

    // Employees can only update their own bounties
    if (!canManage && current.assignedUserId !== user.id) {
      res.status(403).json({ message: "This bounty is not assigned to you" }); return;
    }

    const { progressPercentage, status, managerComment, title, description, type, assignedUserId, weight, dueDate } = req.body;
    const updates: Record<string, unknown> = { updatedAt: new Date() };

    if (title !== undefined && canManage) updates.title = title.trim();
    if (description !== undefined && canManage) updates.description = description?.trim() || null;
    if (type !== undefined && canManage) updates.type = type;
    if (assignedUserId !== undefined && canManage) updates.assignedUserId = assignedUserId ? Number(assignedUserId) : null;
    if (weight !== undefined && canManage) updates.weight = Number(weight);
    if (dueDate !== undefined && canManage) updates.dueDate = dueDate || null;
    if (managerComment !== undefined && canManage) updates.managerComment = managerComment?.trim() || null;
    if (status !== undefined) updates.status = status;

    if (progressPercentage !== undefined) {
      const newProgress = Math.max(0, Math.min(100, Number(progressPercentage)));
      const oldProgress = current.progressPercentage;
      updates.progressPercentage = newProgress;

      // Auto-status
      if (newProgress >= 100) updates.status = "completed";
      else if (newProgress > 0) updates.status = "in_progress";
      else updates.status = "pending";

      // Log damage if progress increased
      if (newProgress !== oldProgress) {
        const damageDealt = ((newProgress - oldProgress) / 100) * current.weight;
        const action = newProgress >= 100 ? "completed" : newProgress > oldProgress ? "dealt damage to" : "retreated from";
        const note = `${user.username} ${action} "${current.title}" (${oldProgress}% → ${newProgress}%)`;
        await db.insert(damageLogTable).values({
          bountyId: id,
          bossId: current.bossId,
          userId: user.id,
          bountyTitle: current.title,
          progressBefore: oldProgress,
          progressAfter: newProgress,
          damageDealt,
          note,
        });
      }
    }

    const [updated] = await db.update(bountiesTable).set(updates).where(eq(bountiesTable.id, id)).returning();
    await recalcBossProgress(current.bossId);
    res.json(updated);
  } catch (e) { res.status(500).json({ message: String(e) }); }
});

// ─── DELETE /api/bounties/:id ─────────────────────────────────────────────────
router.delete("/bounties/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [bounty] = await db.select({ bossId: bountiesTable.bossId }).from(bountiesTable).where(eq(bountiesTable.id, id)).limit(1);
    if (!bounty) { res.status(404).json({ message: "Bounty not found" }); return; }
    await db.delete(bountiesTable).where(eq(bountiesTable.id, id));
    await recalcBossProgress(bounty.bossId);
    res.json({ message: "Bounty deleted" });
  } catch (e) { res.status(500).json({ message: String(e) }); }
});

// ─── GET /api/campaigns/:id/damage-log ───────────────────────────────────────
router.get("/campaigns/:id/damage-log", requireAuth, async (req, res) => {
  try {
    const bossId = Number(req.params.id);
    const logs = await db.select().from(damageLogTable)
      .where(eq(damageLogTable.bossId, bossId))
      .orderBy(desc(damageLogTable.loggedAt))
      .limit(100);
    res.json(logs);
  } catch (e) { res.status(500).json({ message: String(e) }); }
});

// ─── GET /api/campaigns/:id/report ───────────────────────────────────────────
// Returns last 7 days of damage log formatted as a weekly report text
router.get("/campaigns/:id/report", requireAuth, async (req, res) => {
  try {
    const bossId = Number(req.params.id);
    const [boss] = await db.select().from(campaignBossesTable).where(eq(campaignBossesTable.id, bossId)).limit(1);
    if (!boss) { res.status(404).json({ message: "Campaign not found" }); return; }

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const logs = await db.select().from(damageLogTable)
      .where(and(eq(damageLogTable.bossId, bossId)))
      .orderBy(damageLogTable.loggedAt);

    const recentLogs = logs.filter(l => l.loggedAt >= sevenDaysAgo);

    const lines: string[] = [
      `WEEKLY CAMPAIGN REPORT`,
      `Campaign: ${boss.bossEmoji} ${boss.title}`,
      `Period: ${sevenDaysAgo.toDateString()} – ${new Date().toDateString()}`,
      `Boss Progress: ${Math.round(boss.currentValue)}%`,
      ``,
      `─── DAMAGE LOG ─────────────────────────────────`,
    ];

    if (recentLogs.length === 0) {
      lines.push("No activity this week.");
    } else {
      const byDay: Record<string, typeof recentLogs> = {};
      for (const log of recentLogs) {
        const day = new Date(log.loggedAt).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
        if (!byDay[day]) byDay[day] = [];
        byDay[day].push(log);
      }
      for (const [day, entries] of Object.entries(byDay)) {
        lines.push(`\n${day}:`);
        for (const e of entries) {
          const dmg = e.damageDealt >= 0 ? `+${Math.round(e.damageDealt * 100) / 100} dmg` : `${Math.round(e.damageDealt * 100) / 100} dmg`;
          lines.push(`  • ${e.note} [${dmg}]`);
        }
      }
    }

    lines.push(`\n─────────────────────────────────────────────────`);
    lines.push(`Total damage this week: ${Math.round(recentLogs.reduce((s, l) => s + (l.damageDealt > 0 ? l.damageDealt : 0), 0) * 100) / 100}`);
    lines.push(`Generated: ${new Date().toLocaleString()}`);

    res.json({ text: lines.join("\n"), bossTitle: boss.title, period: "Last 7 days" });
  } catch (e) { res.status(500).json({ message: String(e) }); }
});

export default router;
