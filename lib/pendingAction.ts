// SERVER ONLY. "Ask" proposes an action, a person presses the button. The proposal is signed, so the button can only do exactly what was shown:
// same person, same website, same tool, same inputs, within 10 minutes. The signing key is made from the server's database key and never leaves the server.
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
export const VALID_MS = 10 * 60_000;
export type Pending = { user: string; site: string; tool: string; args: Record<string, any>; exp: number; nonce: string };
const sign = (body: string) => {
  const k = process.env.SUPABASE_SERVICE_KEY; if (!k) throw new Error("no server key");
  return createHmac("sha256", createHmac("sha256", k).update("seo-tool pending action v1").digest()).update(body).digest();
};
export function signAction(a: Omit<Pending, "exp" | "nonce">, now = Date.now()): { token: string; exp: number } {
  const exp = now + VALID_MS, body = Buffer.from(JSON.stringify({ ...a, exp, nonce: randomBytes(12).toString("base64url") })).toString("base64url");
  return { token: `${body}.${sign(body).toString("base64url")}`, exp };
}
const used = new Map<string, number>();   // a second click on this server does nothing; on another server the tools themselves refuse a double start
export function openAction(token: unknown, user: string, site: string, now = Date.now()): { ok: true; a: Pending } | { ok: false; error: string } {
  const bad = { ok: false as const, error: "This button is no longer valid. Please ask again." };
  const [body, mac, more] = typeof token === "string" ? token.split(".") : []; if (!body || !mac || more !== undefined) return bad;
  const want = sign(body), got = Buffer.from(mac, "base64url"); if (got.length !== want.length || !timingSafeEqual(got, want)) return bad;
  let a: Pending; try { a = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return bad; }
  if (a.user !== user || a.site !== site) return bad;
  if (!(a.exp > now)) return { ok: false, error: "This button has expired. Please ask again." };
  used.forEach((t, k) => { if (t < now) used.delete(k); });
  if (used.has(a.nonce)) return { ok: false, error: "This was already started." };
  used.set(a.nonce, a.exp); return { ok: true, a };
}
