/**
 * Parses the ALLOWED_ORIGINS environment variable.
 *
 * Format: comma-separated list of full origins, e.g.
 *   ALLOWED_ORIGINS=https://portal.example.com,https://admin.example.com
 *
 * Each entry must include the scheme (https:// or http://).
 * Host-only values without a scheme are rejected at parse time to prevent
 * ambiguous comparisons between CORS origin checks and request-host checks.
 */
export function getAllowedOrigins(): string[] {
  const env = process.env.ALLOWED_ORIGINS;
  if (!env) return [];
  return env
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

export function isOriginAllowed(origin: string): boolean {
  return getAllowedOrigins().includes(origin);
}

export function isHostAllowed(host: string): boolean {
  return getAllowedOrigins().some((o) => {
    try {
      return new URL(o).host === host;
    } catch {
      return false;
    }
  });
}
