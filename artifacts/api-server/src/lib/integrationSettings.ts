import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { decryptSecret } from "./crypto";

export interface IntegrationConfig {
  odooUrl: string; odooDb: string; odooUser: string; odooPassword: string;
  secureLoginUrl: string; secureLoginUser: string; secureLoginPassword: string;
}

let cache: { cfg: IntegrationConfig; at: number } | null = null;
const TTL_MS = 30_000;

export function clearIntegrationConfigCache(): void { cache = null; }

export async function getIntegrationConfig(): Promise<IntegrationConfig> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.cfg;
  let row: Record<string, unknown> = {};
  try {
    const r = (await db.execute(sql`SELECT * FROM integration_settings WHERE id = 1`)) as unknown as { rows?: Record<string, unknown>[] };
    row = r.rows?.[0] ?? {};
  } catch { row = {}; }
  const env = process.env;
  const s = (v: unknown): string => (typeof v === "string" ? v : "");
  const cfg: IntegrationConfig = {
    odooUrl: (s(row.odoo_url) || env.ODOO_URL || "").replace(/\/+$/, ""),
    odooDb: s(row.odoo_db) || env.ODOO_DB || "",
    odooUser: s(row.odoo_user) || env.ODOO_USER || "",
    odooPassword: row.odoo_password_enc ? decryptSecret(s(row.odoo_password_enc)) : (env.ODOO_PASSWORD || ""),
    secureLoginUrl: (s(row.securelogin_url) || env.SECURELOGIN_URL || "").replace(/\/+$/, ""),
    secureLoginUser: s(row.securelogin_user) || env.SECURELOGIN_USER || "",
    secureLoginPassword: row.securelogin_password_enc ? decryptSecret(s(row.securelogin_password_enc)) : (env.SECURELOGIN_PASSWORD || ""),
  };
  cache = { cfg, at: Date.now() };
  return cfg;
}
