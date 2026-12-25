// SERVER ONLY. Keys for connected assistants (table mcp_tokens). Only the sha-256 fingerprint is stored; the key itself is shown once and never logged.
import { createHash, randomBytes } from "crypto";
export const MAX_ACTIVE = 10;
const SHAPE = /^seo_[A-Za-z0-9_-]{43}$/;                                          // "seo_" + 32 random bytes
export const newToken = () => "seo_" + randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export type Caller = { ok: true; id: number; userId: string } | { ok: false; error?: any };
/** Who does this key belong to? Unknown, malformed and revoked keys are all just "no"; `error` is set only when the database could not answer. */
export async function callerOf(admin: any, header: string | null): Promise<Caller> {
  const t = (header || "").match(/^Bearer +(\S+) *$/i)?.[1] || ""; if (!SHAPE.test(t)) return { ok: false };
  const r = await admin.from("mcp_tokens").select("id,user_id,last_used_at").eq("token_hash", hashToken(t)).is("revoked_at", null).maybeSingle();
  if (r.error) return { ok: false, error: r.error };
  if (!r.data) return { ok: false };
  if (!r.data.last_used_at || Date.now() - +new Date(r.data.last_used_at) > 60_000)  // at most once a minute
    await admin.from("mcp_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", r.data.id);
  return { ok: true, id: r.data.id, userId: r.data.user_id };
}
