import { Router, type IRouter } from "express";
import type { Request, Response } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";
import { encryptSecret } from "../lib/crypto";
import { clearIntegrationConfigCache } from "../lib/integrationSettings";
import { resetOdooConnection, odooAuth, odooCount } from "../lib/odoo";

const router: IRouter = Router();
const ADMIN = requireRole("SUPER_ADMIN");

async function loadRow(): Promise<Record<string, unknown>> {
  const r = (await db.execute(sql`SELECT * FROM integration_settings WHERE id = 1`)) as unknown as { rows?: Record<string, unknown>[] };
  return r.rows?.[0] ?? {};
}
const str = (v: unknown): string => (typeof v === "string" ? v : "");

// GET current settings (never returns passwords - only whether they are set)
router.get("/integration/odoo-settings", requireAuth, ADMIN, async (_req: Request, res: Response) => {
  const row = await loadRow();
  res.json({
    odooUrl: str(row.odoo_url), odooDb: str(row.odoo_db), odooUser: str(row.odoo_user),
    odooPasswordSet: Boolean(row.odoo_password_enc),
    secureLoginUrl: str(row.securelogin_url), secureLoginUser: str(row.securelogin_user),
    secureLoginPasswordSet: Boolean(row.securelogin_password_enc),
    updatedAt: row.updated_at ?? null,
  });
});

// PUT save settings. Empty password fields keep the existing stored value.
router.put("/integration/odoo-settings", requireAuth, ADMIN, async (req: Request, res: Response) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const current = await loadRow();
  const odooPwdEnc = str(b.odooPassword) ? encryptSecret(str(b.odooPassword)) : str(current.odoo_password_enc);
  const slPwdEnc = str(b.secureLoginPassword) ? encryptSecret(str(b.secureLoginPassword)) : str(current.securelogin_password_enc);
  try {
    await db.execute(sql`
      INSERT INTO integration_settings
        (id, odoo_url, odoo_db, odoo_user, odoo_password_enc, securelogin_url, securelogin_user, securelogin_password_enc, updated_at)
      VALUES (1, ${str(b.odooUrl)}, ${str(b.odooDb)}, ${str(b.odooUser)}, ${odooPwdEnc},
              ${str(b.secureLoginUrl)}, ${str(b.secureLoginUser)}, ${slPwdEnc}, NOW())
      ON CONFLICT (id) DO UPDATE SET
        odoo_url = EXCLUDED.odoo_url, odoo_db = EXCLUDED.odoo_db, odoo_user = EXCLUDED.odoo_user,
        odoo_password_enc = EXCLUDED.odoo_password_enc, securelogin_url = EXCLUDED.securelogin_url,
        securelogin_user = EXCLUDED.securelogin_user, securelogin_password_enc = EXCLUDED.securelogin_password_enc,
        updated_at = NOW()
    `);
    clearIntegrationConfigCache();
    resetOdooConnection();
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, message: e instanceof Error ? e.message : "Save failed" });
  }
});

// POST test the live connection (SecureLogin -> Odoo auth -> tiny read)
router.post("/integration/odoo-settings/test", requireAuth, ADMIN, async (_req: Request, res: Response) => {
  clearIntegrationConfigCache();
  resetOdooConnection();
  try {
    const uid = await odooAuth();
    const employees = await odooCount("hr.employee", [["active", "=", true]]);
    res.json({ ok: true, uid, sampleEmployeeCount: employees });
  } catch (e) {
    res.status(502).json({ ok: false, message: e instanceof Error ? e.message : "Connection failed" });
  }
});

export default router;
