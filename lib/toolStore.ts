// SERVER ONLY. The saved keys and addresses behind /connections, and the one check every route here starts with.
// A saved key belongs to the address it was tested with. That address is written into last_test_msg, a column only the server can write; sites.cms and
// site_settings_owner.tools can be changed from a browser, so before a saved key is used the two are compared. Different address = the key must be typed again.
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient, mayActOnSite, rateLimited, userFromRequest } from "@/lib/serverAuth";
import { siteSecret } from "@/lib/outside";
import { LATEST_SQL } from "@/lib/plainDb";
import { encryptSecret, vaultConfigured, type Kind } from "@/lib/vault";

export const SITE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const say = (body: any, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
export const no = (error: string, status = 400, more: any = {}) => say({ error, ...more }, status);
export const str = (v: any, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : "");
export async function bodyOf(req: Request): Promise<any | null> { try { const b = await req.json(); return b && typeof b === "object" && !Array.isArray(b) ? b : null; } catch { return null; } }

type Admin = SupabaseClient<any, any, any>;
export type Gate = { user?: { id: string }; admin?: Admin; stop?: NextResponse };      // stop = the answer to send instead
/** Signed in, a real site id, allowed on that site, not too fast, server set up. */
export async function gate(req: Request, site: string, bucket: string, max = 60): Promise<Gate> {
  const user = await userFromRequest(req); if (!user) return { stop: no("Please sign in again.", 401) };
  if (!SITE_ID.test(site) || site === "all") return { stop: no("Choose a website first.") };
  if (!(await mayActOnSite(req, user.id, site))) return { stop: no("You do not have access to this website.", 403) };
  if (rateLimited(`${bucket}:${user.id}`, max)) return { stop: no("Too many requests in a short time. Wait a few minutes and try again.", 429) };
  const admin = adminClient(); if (!admin) return { stop: no("This dashboard is not fully set up yet (server key missing). Ask your web helper once.", 501) };
  if (!vaultConfigured()) return { stop: no("Secure storage for keys is not set up yet (SEO_VAULT_KEY). Ask your web helper once.", 501) };
  return { user, admin: admin as Admin };
}

const schemaOld = (e: any) => /42703|42P01|23514|PGRST20\d/.test(String(e?.code || "")) || /does not exist|schema cache/i.test(String(e?.message || ""));
export const dbFail = (e: any) => (schemaOld(e) ? no(LATEST_SQL, 409, { update_needed: true }) : no("The database did not answer. Please try again in a minute.", 502));

const mark = (address: string) => ` Checked with ${address}`;
/** The saved key, but only for the address it was saved for. */
export async function keyFor(admin: Admin, site: string, kind: Kind, address: string): Promise<string | null> {
  const r = await admin.from("site_credentials").select("last_test_msg").eq("site_id", site).eq("kind", kind).maybeSingle();
  if (!address || !String(r.data?.last_test_msg || "").endsWith(mark(address))) return null;
  return siteSecret(site, kind);
}
type Tested = { ok: boolean | null; msg: string; address: string };
export const credentialRows = (site: string, user: string, list: [Kind, string][], t: Tested) => { const now = new Date().toISOString();
  return list.map(([kind, v]) => ({ site_id: site, kind, ciphertext: encryptSecret(v, site, kind), updated_by: user, updated_at: now, last_test_at: now, last_test_ok: t.ok, last_test_msg: t.msg + mark(t.address) })); };
export async function saveKeys(admin: Admin, site: string, user: string, list: [Kind, string][], t: Tested) {
  const up = await admin.from("site_credentials").upsert(credentialRows(site, user, list, t), { onConflict: "site_id,kind" }); if (up.error) return up.error;
  await admin.from("vault_audit").insert(list.map(([kind]) => ({ site_id: site, kind, action: "put", actor: user, ok: true })));
  return null;
}
export async function noteTest(admin: Admin, site: string, kinds: Kind[], t: Tested) {
  await admin.from("site_credentials").update({ last_test_at: new Date().toISOString(), last_test_ok: t.ok, last_test_msg: t.msg + mark(t.address) }).eq("site_id", site).in("kind", kinds);
}
export async function dropKeys(admin: Admin, site: string, user: string, kinds: Kind[]) {
  const r = await admin.from("site_credentials").delete().eq("site_id", site).in("kind", kinds); if (r.error) return r.error;
  await admin.from("vault_audit").insert(kinds.map(kind => ({ site_id: site, kind, action: "delete", actor: user, ok: true })));
  return null;
}
/** What the page shows about a test: without the address part. */
export const shownMsg = (m: any) => String(m || "").replace(/ Checked with \S+$/, "");

export type Tools = { citestream?: { url: string; brand: string; name?: string }; gmb?: { url: string; location_id: string; name?: string } };
export async function readTools(admin: Admin, site: string): Promise<{ tools: Tools; autoblog: any; error: any }> {
  const r = await admin.from("site_settings_owner").select("tools,autoblog").eq("site_id", site).maybeSingle();
  return { tools: (r.data?.tools || {}) as Tools, autoblog: r.data?.autoblog || {}, error: r.error };
}
/** Only the server's own part of `tools` is changed. The weekly plan keeps its own copy of the CiteStream address, so it is moved along (or emptied): a new key must not go to an old address. */
export async function writeTool(admin: Admin, site: string, tool: "citestream" | "gmb", value: any | null) {
  const cur = await readTools(admin, site); if (cur.error) return cur.error;
  const tools: any = { ...cur.tools }; if (value) tools[tool] = value; else delete tools[tool];
  const row: any = { site_id: site, tools, updated_at: new Date().toISOString() };
  if (tool === "citestream" && cur.autoblog?.citestream_url) row.autoblog = { ...cur.autoblog, citestream_url: value?.url || "", citestream_brand: value?.brand || "" };
  return (await admin.from("site_settings_owner").upsert(row, { onConflict: "site_id" })).error;
}
/** "https://tool.example.com/app/..." -> "https://tool.example.com". Null when it is not a plain https address. */
export function toolAddress(v: any): string | null {
  let t = str(v, 500); if (!t) return null; if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = "https://" + t;
  try { const u = new URL(t); return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes(".") ? u.origin : null; } catch { return null; }
}
