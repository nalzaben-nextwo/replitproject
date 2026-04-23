import { Router, type IRouter, type Request, type Response } from "express";
import { Readable } from "stream";
import {
  RequestUploadUrlBody,
  RequestUploadUrlResponse,
} from "@workspace/api-zod";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";
import { requireAuth } from "../middlewares/auth";
import { db, objectUploadGrantsTable } from "@workspace/db";
import { sql, eq } from "drizzle-orm";
import "../types";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

/**
 * POST /storage/uploads/request-url
 *
 * Request a presigned URL for file upload.
 * The client sends JSON metadata (name, size, contentType) — NOT the file.
 * Then uploads the file directly to the returned presigned URL.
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

  try {
    const { name, size, contentType } = parsed.data;
    const currentUser = req.user!;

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

      // Allow the original uploader, or any user sharing the uploader's department.
      const isOwner = grant.userId === currentUser.id;
      const sameDept =
        grant.departmentId !== null &&
        currentUser.departmentId !== null &&
        grant.departmentId === currentUser.departmentId;

      if (!isOwner && !sameDept) {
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
