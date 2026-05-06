import type { Request, Response, NextFunction } from "express";
import { isOriginAllowed } from "../lib/allowedOrigins";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function enforceOrigin(req: Request, res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const origin = req.headers.origin as string | undefined;
  const referer = req.headers.referer as string | undefined;
  const host = req.headers.host;

  const sourceHeader = origin ?? referer;
  if (!sourceHeader) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  let sourceOrigin: string;
  try {
    const parsed = new URL(sourceHeader);
    sourceOrigin = parsed.origin;
  } catch {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  let requestOrigin: string;
  try {
    const scheme = req.secure || req.headers["x-forwarded-proto"] === "https" ? "https" : "http";
    requestOrigin = `${scheme}://${host}`;
  } catch {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  if (sourceOrigin === requestOrigin) {
    return next();
  }

  if (isOriginAllowed(sourceOrigin)) {
    return next();
  }

  res.status(403).json({ message: "Forbidden" });
}
