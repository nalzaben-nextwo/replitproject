import { Router, type IRouter, type Request, type Response } from "express";
import { Readable } from "stream";
import {
  RequestUploadUrlBody,
  RequestUploadUrlResponse,
} from "@workspace/api-zod";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";
import { requireAuth } from "../middlewares/auth";
import { db, objectUploadGrantsTable } from "@workspace/db";
import { sql, eq, count, isNull, and, lt } from "drizzle-orm";
import "../types";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

/** Maximum declared file size we will accept for a presigned upload (10 MB). */
const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024;

/**
 * Allowlist of MIME types that may be uploaded through the presigned URL flow.
 * Anything not on this list is rejected before a signed URL is issued.
 */
const ALLOWED_CONTENT_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "application/msword",
  "text/plain",
  "text/csv",
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

/** Maximum number of upload grants a single user may hold in total. */
const MAX_GRANTS_PER_USER = 100;

/**
 * Unverified grants older than this window are treated as abandoned.
 * Matches the signed URL TTL (900 s) plus a grace period for slow clients.
 */
const UNVERIFIED_GRANT_TTL_MS = 30 * 60 * 1000;

/**
 * Purge grants that are older than UNVERIFIED_GRANT_TTL_MS and have never
 * been verified. For each stale grant, attempt to delete the underlying
 * storage object before removing the DB row. Fire-and-forget — errors are
 * logged but do not block the caller.
 */
async function purgeStaleUnverifiedGrants(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - UNVERIFIED_GRANT_TTL_MS);
    const stale = await db
      .select()
      .from(objectUploadGrantsTable)
      .where(
        and(
          isNull(objectUploadGrantsTable.verifiedAt),
          lt(objectUploadGrantsTable.createdAt, cutoff)
        )
      )
      .limit(20);

    for (const grant of stale) {
      try {
        const objectFile = await objectStorageService.getObjectEntityFile(grant.objectPath);
        await objectFile.delete();
      } catch {
        // Object may already be gone — still revoke the grant.
      }
      await db
        .delete(objectUploadGrantsTable)
        .where(eq(objectUploadGrantsTable.objectPath, grant.objectPath));
    }
  } catch (err) {
    console.error("Error purging stale unverified grants:", err);
  }
}

/**
 * POST /storage/uploads/request-url
 *
 * Request a presigned URL for file upload.
 * The client sends JSON metadata (name, size, contentType) — NOT the file.
 * Then uploads the file directly to the returned presigned URL.
 *
 * Enforces:
 *  - Declared file size ≤ MAX_UPLOAD_SIZE_BYTES
 *  - contentType must be in the ALLOWED_CONTENT_TYPES allowlist
 *  - Per-user grant count ≤ MAX_GRANTS_PER_USER
 *
 * Side effect: records (objectPath, userId, departmentId) in object_upload_grants
 * so that the download route can verify ownership without trusting client-controlled
 * file_url strings in other tables.
 */
router.post("/storage/uploads/request-url", requireAuth, async (req: Request, res: Response) => {
  const parsed = RequestUploadUrlBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Missing or invalid required fields" });
    return;
  }

  const { name, size, contentType } = parsed.data;

  if (size > MAX_UPLOAD_SIZE_BYTES) {
    res.status(413).json({
      error: `File too large. Maximum allowed size is ${MAX_UPLOAD_SIZE_BYTES / (1024 * 1024)} MB.`,
    });
    return;
  }

  const normalizedType = contentType.toLowerCase().split(";")[0].trim();
  if (!ALLOWED_CONTENT_TYPES.has(normalizedType)) {
    res.status(415).json({
      error: `Unsupported file type: ${normalizedType}. Only document, spreadsheet, and common image formats are accepted.`,
    });
    return;
  }

  try {
    const currentUser = req.user!;

    // Piggyback: purge stale unverified uploads from all users (fire-and-forget).
    purgeStaleUnverifiedGrants().catch((e) =>
      console.error("Background purge error:", e)
    );

    const [{ grantCount }] = await db
      .select({ grantCount: count() })
      .from(objectUploadGrantsTable)
      .where(eq(objectUploadGrantsTable.userId, currentUser.id));

    if (grantCount >= MAX_GRANTS_PER_USER) {
      res.status(429).json({
        error: "Upload quota exceeded. Please contact an administrator.",
      });
      return;
    }

    const uploadURL = await objectStorageService.getObjectEntityUploadURL();
    const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);

    // Record the issuing user as the authoritative owner of this object path.
    // This row is immutable from the client's perspective — only the server writes it.
    await db.insert(objectUploadGrantsTable).values({
      objectPath,
      userId: currentUser.id,
      departmentId: currentUser.departmentId ?? null,
    }).onConflictDoNothing();

    res.json(
      RequestUploadUrlResponse.parse({
        uploadURL,
        objectPath,
        metadata: { name, size, contentType },
      }),
    );
  } catch (error) {
    console.error("Error generating upload URL:", error);
    res.status(500).json({ error: "Failed to generate upload URL" });
  }
});

/**
 * POST /storage/uploads/verify
 *
 * Server-side post-upload verification. Must be called after the client has
 * PUT the file to the presigned URL.
 *
 * The server fetches the actual object metadata from GCS (real size and
 * content-type), compares them against hard limits, and:
 *  - Deletes the object AND its grant if either limit is violated.
 *  - Returns 422 with a descriptive error for non-compliant objects.
 *  - Returns 200 with actual metadata for compliant objects.
 *
 * Because compliance is also re-checked at download time, skipping this
 * endpoint does not help an attacker — any non-compliant object will be
 * detected and deleted on first download attempt.
 */
router.post("/storage/uploads/verify", requireAuth, async (req: Request, res: Response) => {
  const { objectPath } = req.body as { objectPath?: string };
  if (!objectPath || typeof objectPath !== "string") {
    res.status(400).json({ error: "objectPath is required" });
    return;
  }

  const currentUser = req.user!;

  try {
    const [grant] = await db
      .select()
      .from(objectUploadGrantsTable)
      .where(eq(objectUploadGrantsTable.objectPath, objectPath))
      .limit(1);

    if (!grant) {
      res.status(404).json({ error: "No upload grant found for this object path" });
      return;
    }

    if (grant.userId !== currentUser.id && currentUser.role !== "SUPER_ADMIN") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    let objectFile: import("@google-cloud/storage").File;
    try {
      objectFile = await objectStorageService.getObjectEntityFile(objectPath);
    } catch {
      res.status(404).json({ error: "Object not found in storage" });
      return;
    }

    const [metadata] = await objectFile.getMetadata();
    const actualSize = Number(metadata.size ?? 0);
    const actualContentType = ((metadata.contentType as string) || "application/octet-stream")
      .toLowerCase()
      .split(";")[0]
      .trim();

    const sizeViolation = actualSize > MAX_UPLOAD_SIZE_BYTES;
    const typeViolation = !ALLOWED_CONTENT_TYPES.has(actualContentType);

    if (sizeViolation || typeViolation) {
      try {
        await objectFile.delete();
      } catch (delErr) {
        console.error("Failed to delete non-compliant object:", delErr);
      }
      await db
        .delete(objectUploadGrantsTable)
        .where(eq(objectUploadGrantsTable.objectPath, objectPath));

      const reason = sizeViolation
        ? `File size (${actualSize} bytes) exceeds the ${MAX_UPLOAD_SIZE_BYTES / (1024 * 1024)} MB limit.`
        : `Content type "${actualContentType}" is not permitted.`;
      res.status(422).json({ error: `Upload rejected: ${reason}` });
      return;
    }

    // Mark grant as verified so it is not pruned by the TTL cleanup.
    await db
      .update(objectUploadGrantsTable)
      .set({ verifiedAt: new Date() })
      .where(eq(objectUploadGrantsTable.objectPath, objectPath));

    res.json({ ok: true, size: actualSize, contentType: actualContentType });
  } catch (error) {
    console.error("Error verifying upload:", error);
    res.status(500).json({ error: "Failed to verify upload" });
  }
});

/**
 * GET /storage/public-objects/*
 *
 * Serve public assets from PUBLIC_OBJECT_SEARCH_PATHS.
 * These are unconditionally public — no authentication or ACL checks.
 * IMPORTANT: Always provide this endpoint when object storage is set up.
 */
router.get("/storage/public-objects/*filePath", async (req: Request, res: Response) => {
  try {
    const raw = req.params.filePath;
    const filePath = Array.isArray(raw) ? raw.join("/") : raw;
    const file = await objectStorageService.searchPublicObject(filePath);
    if (!file) {
      res.status(404).json({ error: "File not found" });
      return;
    }

    const response = await objectStorageService.downloadObject(file);

    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));

    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    console.error("Error serving public object:", error);
    res.status(500).json({ error: "Failed to serve public object" });
  }
});

/**
 * MIME types that must never be served inline from the app origin — they can
 * execute script in the browser and would give any uploaded file same-origin
 * access to authenticated API responses.  Force these to
 * application/octet-stream with Content-Disposition: attachment.
 */
const DANGEROUS_CONTENT_TYPES = [
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "text/xml",
  "application/xml",
  "text/javascript",
  "application/javascript",
  "application/x-javascript",
];

function isSafeContentType(ct: string): boolean {
  const lower = ct.toLowerCase().split(";")[0].trim();
  return !DANGEROUS_CONTENT_TYPES.some((t) => lower === t || lower.startsWith(t + ";"));
}

/**
 * GET /storage/objects/*
 *
 * Serve private object entities.
 * - Requires authentication.
 * - Authorization uses the object_upload_grants table (written only at presign
 *   time, never directly by clients) to determine who owns the object.
 *   A non-SUPER_ADMIN user may download an object when they are the uploader
 *   OR they share the uploader's departmentId.
 * - Dangerous MIME types are forced to application/octet-stream so uploaded
 *   HTML/SVG files cannot execute script under the portal origin.
 */
router.get("/storage/objects/*path", requireAuth, async (req: Request, res: Response) => {
  try {
    const raw = req.params.path;
    const wildcardPath = Array.isArray(raw) ? raw.join("/") : raw;
    const objectPath = `/objects/${wildcardPath}`;
    const currentUser = req.user!;

    if (currentUser.role !== "SUPER_ADMIN") {
      // Look up the server-issued grant for this object path.
      const [grant] = await db
        .select()
        .from(objectUploadGrantsTable)
        .where(eq(objectUploadGrantsTable.objectPath, objectPath))
        .limit(1);

      if (!grant) {
        // No grant record — object was not issued through our upload endpoint.
        res.status(403).json({ error: "Forbidden" });
        return;
      }

      // Allow access only when the user's *current* department matches the grant's
      // department. Uploader identity alone is intentionally not sufficient — a user
      // transferred to a different department must not retain access to files that
      // belong to their prior department.
      const sameDept =
        grant.departmentId !== null &&
        currentUser.departmentId !== null &&
        grant.departmentId === currentUser.departmentId;

      if (!sameDept) {
        // Fallback: if the grant has no department (e.g. uploaded by SUPER_ADMIN),
        // check whether the object is referenced by a document or completion that
        // belongs to the caller's department.
        if (grant.departmentId === null && currentUser.departmentId !== null) {
          const ref = await db.execute(sql`
            SELECT 1 FROM documents
            WHERE file_url = ${objectPath} AND department_id = ${currentUser.departmentId}
            UNION ALL
            SELECT 1 FROM policy_completions pc
            JOIN documents d ON d.id = pc.document_id
            WHERE pc.file_url = ${objectPath} AND d.department_id = ${currentUser.departmentId}
            LIMIT 1
          `);
          if (ref.rows.length === 0) {
            res.status(403).json({ error: "Forbidden" });
            return;
          }
        } else {
          res.status(403).json({ error: "Forbidden" });
          return;
        }
      }
    }

    const objectFile = await objectStorageService.getObjectEntityFile(objectPath);

    // Enforce size/type compliance at serve time so that objects bypassing the
    // verify endpoint cannot be downloaded. Non-compliant objects are deleted
    // eagerly, which also revokes the grant.
    const [objectMeta] = await objectFile.getMetadata();
    const actualSize = Number(objectMeta.size ?? 0);
    const actualContentType = ((objectMeta.contentType as string) || "application/octet-stream")
      .toLowerCase()
      .split(";")[0]
      .trim();

    if (actualSize > MAX_UPLOAD_SIZE_BYTES || !ALLOWED_CONTENT_TYPES.has(actualContentType)) {
      try {
        await objectFile.delete();
      } catch (delErr) {
        console.error("Failed to delete non-compliant object during download:", delErr);
      }
      await db
        .delete(objectUploadGrantsTable)
        .where(eq(objectUploadGrantsTable.objectPath, objectPath));
      res.status(403).json({ error: "Object does not meet upload policy and has been removed." });
      return;
    }

    const response = await objectStorageService.downloadObject(objectFile);

    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));

    const ct = (res.getHeader("Content-Type") as string) || "";
    if (!isSafeContentType(ct)) {
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", "attachment");
    }

    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      console.warn("Object not found:", error);
      res.status(404).json({ error: "Object not found" });
      return;
    }
    console.error("Error serving object:", error);
    res.status(500).json({ error: "Failed to serve object" });
  }
});

export default router;
