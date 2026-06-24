// SecureLogin (Authentik) machine login + reins session acquisition.
// Best-effort: works when the Authentik auth flow is username+password only
// (no MFA, no captcha). Needs live iteration against the real flow slug.
import type { IntegrationConfig } from "./integrationSettings";

const FLOW_SLUG = process.env.AUTHENTIK_FLOW_SLUG || "default-authentication-flow";
const REDIRECTS = 8;

// Per-host cookie jar.
export class CookieJar {
  private jar = new Map<string, Map<string, string>>();
  store(host: string, setCookies: string[]) {
    if (!setCookies?.length) return;
    const m = this.jar.get(host) ?? new Map<string, string>();
    for (const sc of setCookies) {
      const first = sc.split(";")[0];
      const eq = first.indexOf("=");
      if (eq > 0) m.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
    }
    this.jar.set(host, m);
  }
  header(host: string): string {
    const m = this.jar.get(host);
    return m ? [...m].map(([k, v]) => k + "=" + v).join("; ") : "";
  }
  value(host: string, name: string): string { return this.jar.get(host)?.get(name) ?? ""; }
}

function hostOf(u: string): string { return new URL(u).host; }

// fetch that applies jar cookies and captures Set-Cookie; manual redirect follow.
async function jfetch(jar: CookieJar, url: string, init: RequestInit = {}, follow = false): Promise<Response> {
  let current = url;
  for (let i = 0; i < (follow ? REDIRECTS : 1); i++) {
    const host = hostOf(current);
    const headers = new Headers(init.headers || {});
    const cookie = jar.header(host);
    if (cookie) headers.set("cookie", cookie);
    const res = await fetch(current, { ...init, headers, redirect: "manual" });
    jar.store(host, res.headers.getSetCookie?.() ?? []);
    if (follow && res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return res;
      current = new URL(loc, current).toString();
      init = { ...init, method: "GET", body: undefined };
      continue;
    }
    return res;
  }
  throw new Error("Too many redirects during SecureLogin");
}

interface Challenge { component?: string; type?: string; to?: string; response_errors?: unknown; }

export async function authentikLogin(cfg: IntegrationConfig, jar: CookieJar): Promise<void> {
  const base = cfg.secureLoginUrl;
  const execUrl = `${base}/api/v3/flows/executor/${FLOW_SLUG}/?query=`;
  const json = { "content-type": "application/json", accept: "application/json" };

  // 1) start flow
  let res = await jfetch(jar, execUrl, { method: "GET", headers: json });
  if (!res.ok) throw new Error(`SecureLogin start failed (HTTP ${res.status}) - check URL/flow slug`);
  let ch = (await res.json()) as Challenge;

  const csrf = () => jar.value(hostOf(base), "authentik_csrf");
  const post = async (body: Record<string, unknown>) => {
    const r = await jfetch(jar, execUrl, {
      method: "POST",
      headers: { ...json, "X-Authentik-CSRF": csrf() },
      body: JSON.stringify(body),
    });
    return r;
  };

  // 2) walk identification + password stages (a few hops max)
  for (let i = 0; i < 5; i++) {
    if (ch.type === "redirect") break;
    if (ch.component === "ak-stage-identification") {
      res = await post({ component: "ak-stage-identification", uid_field: cfg.secureLoginUser, password: cfg.secureLoginPassword });
    } else if (ch.component === "ak-stage-password") {
      res = await post({ component: "ak-stage-password", password: cfg.secureLoginPassword });
    } else if (ch.component === "ak-stage-user-login") {
      break; // logged in
    } else if (ch.component && (ch.component.includes("authenticator") || ch.component.includes("mfa"))) {
      throw new Error(`SecureLogin flow requires MFA (${ch.component}). A server login cannot complete OTP - exempt the replit service account from MFA in the Authentik flow policy, or add an Authentik bypass-path for the Odoo API.`);
    } else {
      throw new Error(`Unsupported SecureLogin stage: ${ch.component || "unknown"}`);
    }
    if (!res.ok) throw new Error(`SecureLogin stage failed (HTTP ${res.status})`);
    ch = (await res.json()) as Challenge;
    if (ch.response_errors) throw new Error("SecureLogin rejected the username/password");
  }
}

// After Authentik login, hit reins so the proxy issues the reins session cookie.
export async function acquireReinsSession(cfg: IntegrationConfig, jar: CookieJar): Promise<void> {
  await jfetch(jar, `${cfg.odooUrl}/web/login`, { method: "GET", headers: { accept: "text/html" } }, true);
}

export async function buildAuthedJar(cfg: IntegrationConfig): Promise<CookieJar> {
  const jar = new CookieJar();
  if (cfg.secureLoginUrl && cfg.secureLoginUser) {
    await authentikLogin(cfg, jar);
    await acquireReinsSession(cfg, jar);
  }
  return jar;
}
