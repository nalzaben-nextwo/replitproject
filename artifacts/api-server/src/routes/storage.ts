import { Router, type IRouter, type Request, type Response } from "express";
import { Readable } from "stream";
import {
  RequestUploadUrlBody,
  RequestUploadUrlResponse,
} from "@workspace/api-zod";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";
import { requireAuth } from "../middlewares/auth";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import "../types";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

/**
 * Authorise private-object access by cross-referencing the object path with
 * known document attachments and completion evidence in the DB.
 *
 * Rules (SUPER_ADMIN bypasses this function entirely):
 *  - Document attachment  → caller must share the document's departmentId.
 *  - Completion evidence  → caller is the evidence owner OR shares the
 *                           document's departmentId (manager view).
 *  - Orphaned object      → deny (object not linked to any known record).
 */
async function canAccessPrivateObject(
  objectPath: string,
  userId: number,
  departmentId: number | null,
): Promise<boolean> {
  // 1. Check if this path is a document attachment.
  const docRows = await db.execute(sql`
    SELECT department_id FROM documents
    WHERE file_url = ${objectPath}
    LIMIT 1
  `);
  if (docRows.rows.length > 0) {
    const row = docRows.rows[0] as { department_id: number };
    return departmentId !== null && row.department_id === departmentId;
  }

  // 2. Check if this path is completion evidence.
  const compRows = await db.execute(sql`
    SELECT pc.user_id, d.department_id
    FROM policy_completions pc
    JOIN documents d ON d.id = pc.document_id
    WHERE pc.file_url = ${objectPath}
    LIMIT 1
  `);
  if (compRows.rows.length > 0) {
    const row = compRows.rows[0] as { user_id: number; department_id: number };
    // Employee who submitted it, or any user in the document's department.
    return row.user_id === userId || (departmentId !== null && row.department_id === departmentId);
  }

  // 3. Object exists but is not referenced by any authorised record — deny.
  return false;
}

/**
 * POST /storage/uploads/request-url
 *
 * Request a presigned URL for file upload.
 * The client sends JSON metadata (name, size, contentType) — NOT the file.
 * Then uploads the file directly to the returned presigned URL.
 */
router.post("/storage/uploads/request-url", requireAuth, async (req: Request, res: Response) => {
  const parsed = RequestUploadUrlBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Missing or invalid required fields" });
    return;
  }

  try {
    const { name, size, contentType } = parsed.data;

    const uploadURL = await objectStorageService.getObjectEntityUploadURL();
    const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);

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
 * - SUPER_ADMIN may access any object; other roles are checked against
 *   the documents / policy_completions tables via canAccessPrivateObject().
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
      const allowed = await canAccessPrivateObject(
        objectPath,
        currentUser.id,
        currentUser.departmentId ?? null,
      );
      if (!allowed) {
        res.status(403).json({ error: "Forbidden" });
        return;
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
