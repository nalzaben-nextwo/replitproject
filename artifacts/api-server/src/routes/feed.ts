import { Router, type IRouter } from "express";
import { db, feedPostsTable, usersTable, type FeedPost } from "@workspace/db";
import { eq, desc, type SQL } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

function formatPost(post: FeedPost, author?: { username: string; avatarEmoji: string } | null) {
  return {
    id: post.id,
    content: post.content,
    authorId: post.authorId,
    authorName: author?.username ?? null,
    authorAvatar: author?.avatarEmoji ?? null,
    departmentId: post.departmentId,
    isAutomatedAchievement: post.isAutomatedAchievement,
    reactions: post.reactions,
    createdAt: post.createdAt.toISOString(),
  };
}

router.get("/feed", requireAuth, async (req, res) => {
  try {
    const currentUser = req.user!;

    if (currentUser.role === "SUPER_ADMIN") {
      const requestedDeptId = req.query.departmentId ? Number(req.query.departmentId) : undefined;
      const conditions: SQL[] = [];
      if (requestedDeptId) {
        conditions.push(eq(feedPostsTable.departmentId, requestedDeptId));
      }
      const posts = conditions.length > 0
        ? await db.select().from(feedPostsTable).where(conditions[0]).orderBy(desc(feedPostsTable.createdAt)).limit(50)
        : await db.select().from(feedPostsTable).orderBy(desc(feedPostsTable.createdAt)).limit(50);
      const authorIds = [...new Set(posts.map(p => p.authorId).filter(Boolean))] as number[];
      type AuthorRow = { id: number; username: string; avatarEmoji: string };
      let allAuthors: AuthorRow[] = [];
      if (authorIds.length > 0) {
        allAuthors = await db.select({ id: usersTable.id, username: usersTable.username, avatarEmoji: usersTable.avatarEmoji }).from(usersTable);
      }
      const authorMap = new Map<number, AuthorRow>(allAuthors.map(a => [a.id, a]));
      return void res.json(posts.map(p => formatPost(p, p.authorId ? (authorMap.get(p.authorId) ?? null) : null)));
    }

    if (!currentUser.departmentId) {
      return void res.json([]);
    }

    const posts = await db.select().from(feedPostsTable)
      .where(eq(feedPostsTable.departmentId, currentUser.departmentId))
      .orderBy(desc(feedPostsTable.createdAt))
      .limit(50);

    type AuthorRow = { id: number; username: string; avatarEmoji: string };
    const allAuthors: AuthorRow[] = await db.select({ id: usersTable.id, username: usersTable.username, avatarEmoji: usersTable.avatarEmoji }).from(usersTable);
    const authorMap = new Map<number, AuthorRow>(allAuthors.map(a => [a.id, a]));

    res.json(posts.map(p => formatPost(p, p.authorId ? (authorMap.get(p.authorId) ?? null) : null)));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/feed", requireAuth, async (req, res) => {
  try {
    const { content } = req.body as { content: string };
    if (!content || typeof content !== "string" || content.trim().length === 0) {
      res.status(400).json({ message: "Content is required" });
      return;
    }

    const currentUser = req.user!;

    const [post] = await db.insert(feedPostsTable).values({
      content: content.trim(),
      authorId: currentUser.id,
      departmentId: currentUser.departmentId ?? null,
      isAutomatedAchievement: false,
      reactions: { fire: 0, party: 0, rocket: 0 },
    }).returning();

    res.status(201).json(formatPost(post, { username: currentUser.username, avatarEmoji: currentUser.avatarEmoji }));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/feed/:id/react", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { reaction } = req.body as { reaction: string };

    if (!["fire", "party", "rocket"].includes(reaction)) {
      res.status(400).json({ message: "Invalid reaction. Must be fire, party, or rocket" });
      return;
    }

    const [post] = await db.select().from(feedPostsTable).where(eq(feedPostsTable.id, id)).limit(1);
    if (!post) {
      res.status(404).json({ message: "Post not found" });
      return;
    }

    const currentUser = req.user!;

    if (currentUser.role !== "SUPER_ADMIN") {
      if (!currentUser.departmentId) {
        res.status(403).json({ message: "You must be assigned to a department to react to posts" });
        return;
      }
      if (post.departmentId !== null && post.departmentId !== undefined && post.departmentId !== currentUser.departmentId) {
        res.status(403).json({ message: "You can only react to posts in your own department" });
        return;
      }
    }

    const current = post.reactions ?? { fire: 0, party: 0, rocket: 0 };
    const updated = {
      ...current,
      [reaction]: (current[reaction as keyof typeof current] ?? 0) + 1,
    };

    const [updatedPost] = await db.update(feedPostsTable)
      .set({ reactions: updated })
      .where(eq(feedPostsTable.id, id))
      .returning();

    const author = post.authorId
      ? (await db.select({ id: usersTable.id, username: usersTable.username, avatarEmoji: usersTable.avatarEmoji })
          .from(usersTable).where(eq(usersTable.id, post.authorId)).limit(1))[0] ?? null
      : null;

    res.json(formatPost(updatedPost, author));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

export async function postAchievementToFeed(content: string, authorId: number | null, departmentId: number | null) {
  try {
    await db.insert(feedPostsTable).values({
      content,
      authorId,
      departmentId,
      isAutomatedAchievement: true,
      reactions: { fire: 0, party: 0, rocket: 0 },
    });
  } catch {
    // Non-critical, don't fail the main operation
  }
}

export default router;
