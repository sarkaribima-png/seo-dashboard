// SERVER ONLY. Read-only links to one client report: a random 32-byte key in the address, only its fingerprint (sha-256) in the database.
import { createHash, randomBytes } from "crypto";
import { adminClient } from "@/lib/serverAuth";
import type { Report } from "@/lib/clientReport";
export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
/** The report behind a link, or null when the link is wrong, expired or stopped. What only the team should see is left out. */
export async function openShare(token: string): Promise<Report | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const admin = adminClient(); if (!admin) return null;
  const s = await admin.from("report_shares").select("site_id,month,expires_at,revoked_at").eq("token_hash", hashToken(token)).maybeSingle();
  if (s.error || !s.data || s.data.revoked_at || !(+new Date(s.data.expires_at) > Date.now())) return null;
  const r = await admin.rpc("client_report", { p_site: s.data.site_id, p_month: s.data.month });
  if (r.error || !r.data) return null;
  const d = r.data as Report; return { ...d, next: { approved: d.next.approved, topics: d.next.topics } };
}
