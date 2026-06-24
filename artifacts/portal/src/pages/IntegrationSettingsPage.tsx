import React, { useEffect, useState } from "react";
import { toast } from "@/hooks/use-toast";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

interface SettingsState {
  odooUrl: string; odooDb: string; odooUser: string; odooPassword: string; odooPasswordSet: boolean;
  secureLoginUrl: string; secureLoginUser: string; secureLoginPassword: string; secureLoginPasswordSet: boolean;
}

const EMPTY: SettingsState = {
  odooUrl: "", odooDb: "", odooUser: "", odooPassword: "", odooPasswordSet: false,
  secureLoginUrl: "", secureLoginUser: "", secureLoginPassword: "", secureLoginPasswordSet: false,
};

export default function IntegrationSettingsPage() {
  const [s, setS] = useState<SettingsState>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    fetch(`${API}/api/integration/odoo-settings`, { credentials: "include" })
      .then((r) => r.json())
      .then((d: Partial<SettingsState>) => setS((p) => ({
        ...p,
        odooUrl: d.odooUrl || "", odooDb: d.odooDb || "", odooUser: d.odooUser || "",
        odooPasswordSet: !!d.odooPasswordSet,
        secureLoginUrl: d.secureLoginUrl || "", secureLoginUser: d.secureLoginUser || "",
        secureLoginPasswordSet: !!d.secureLoginPasswordSet,
      })))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const set = (k: keyof SettingsState, v: string) => setS((p) => ({ ...p, [k]: v }));

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`${API}/api/integration/odoo-settings`, {
        method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          odooUrl: s.odooUrl, odooDb: s.odooDb, odooUser: s.odooUser, odooPassword: s.odooPassword,
          secureLoginUrl: s.secureLoginUrl, secureLoginUser: s.secureLoginUser, secureLoginPassword: s.secureLoginPassword,
        }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !d.ok) throw new Error(d.message || `HTTP ${res.status}`);
      toast({ title: "Saved", description: "Integration settings updated." });
      setS((p) => ({
        ...p, odooPassword: "", secureLoginPassword: "",
        odooPasswordSet: p.odooPasswordSet || !!p.odooPassword,
        secureLoginPasswordSet: p.secureLoginPasswordSet || !!p.secureLoginPassword,
      }));
    } catch (e) {
      toast({ title: "Save failed", description: e instanceof Error ? e.message : "Error", variant: "destructive" });
    } finally { setSaving(false); }
  };

  const test = async () => {
    setTesting(true);
    try {
      const res = await fetch(`${API}/api/integration/odoo-settings/test`, { method: "POST", credentials: "include" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; uid?: number; sampleEmployeeCount?: number; message?: string };
      if (!res.ok || !d.ok) throw new Error(d.message || `HTTP ${res.status}`);
      toast({ title: "Connection OK", description: `Connected (uid ${d.uid}). Active employees seen: ${d.sampleEmployeeCount}.` });
    } catch (e) {
      toast({ title: "Connection failed", description: e instanceof Error ? e.message : "Error", variant: "destructive" });
    } finally { setTesting(false); }
  };

  const field = (label: string, value: string, onChange: (v: string) => void, type = "text", placeholder = "") => (
    <label className="block mb-3">
      <span className="block text-xs font-black text-muted-foreground mb-1">{label}</span>
      <input type={type} value={value} placeholder={placeholder} autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2 text-sm rounded-lg bg-white/[0.05] border border-white/[0.12] text-foreground focus:outline-none focus:border-primary/40" />
    </label>
  );

  if (loading) return <div className="p-8 text-muted-foreground">Loading…</div>;

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="font-display text-2xl text-foreground">Integration Settings</h1>
        <p className="text-sm text-muted-foreground mt-1">Connect the portal to Odoo (reins) through SecureLogin. Admin only — passwords are encrypted and never shown again.</p>
      </div>

      <section className="rpg-panel p-5 rounded-xl border border-white/[0.08]">
        <h2 className="font-black text-foreground mb-3">SecureLogin (Authentik)</h2>
        {field("Site URL", s.secureLoginUrl, (v) => set("secureLoginUrl", v), "text", "https://secure.nextwo.net")}
        {field("Username", s.secureLoginUser, (v) => set("secureLoginUser", v))}
        {field(s.secureLoginPasswordSet ? "Password (leave blank to keep current)" : "Password", s.secureLoginPassword, (v) => set("secureLoginPassword", v), "password", s.secureLoginPasswordSet ? "saved" : "")}
      </section>

      <section className="rpg-panel p-5 rounded-xl border border-white/[0.08]">
        <h2 className="font-black text-foreground mb-3">Odoo (reins)</h2>
        {field("Site URL", s.odooUrl, (v) => set("odooUrl", v), "text", "https://reins.nextwo.net")}
        {field("Database", s.odooDb, (v) => set("odooDb", v), "text", "nextwo")}
        {field("Username", s.odooUser, (v) => set("odooUser", v))}
        {field(s.odooPasswordSet ? "Password (leave blank to keep current)" : "Password", s.odooPassword, (v) => set("odooPassword", v), "password", s.odooPasswordSet ? "saved" : "")}
      </section>

      <div className="flex items-center gap-3">
        <button onClick={save} disabled={saving} className="px-4 py-2 text-sm rounded-lg bg-primary text-white font-black disabled:opacity-50">{saving ? "Saving…" : "Save"}</button>
        <button onClick={test} disabled={testing} className="px-4 py-2 text-sm rounded-lg border border-white/[0.12] text-foreground disabled:opacity-50">{testing ? "Testing…" : "Test connection"}</button>
      </div>
    </div>
  );
}
