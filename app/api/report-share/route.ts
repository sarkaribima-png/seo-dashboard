import { NextResponse } from "next/server";
import { adminClient, mayActOnSite, rateLimited, userFromRequest } from "@/lib/serverAuth";
import { noPlansYet } from "@/lib/plan";
import { hashToken, newToken } from "@/lib/shares";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: any, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const SITE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, DAYS = [7, 30, 90, 365];

async function begin(req: Request) {
  const user = await userFromRequest(req); if (!user) return { bad: json({ error: "Please sign in again." }, 401) };
  let b: any; try { b = await req.json(); } catch { b = null; }
  if (!b || typeof b.site !== "string" || !SITE.test(b.site)) return { bad: json({ error: "Choose a website first." }, 400) };
  if (!(await mayActOnSite(req, user.id, b.site))) return { bad: json({ error: "You do not have access to this website." }, 403) };
  if (rateLimited("share:" + user.id, 30)) return { bad: json({ error: "Too many links in a short time. Wait a few minutes." }, 429) };
  const admin = adminClient(); if (!admin) return { bad: json({ error: "Links cannot be made yet: the server key is missing. Ask your web helper." }, 501) };
  return { user, b, admin };
}
const dbError = (e: any) => json({ error: noPlansYet(e) ? "Run the latest database update first (schema_v41.sql)." : "The link could not be saved. Please try again in a minute." }, noPlansYet(e) ? 501 : 500);

// POST {site, month: "2026-02", days} -> {token}. The token is shown this one time; the database keeps only its fingerprint.
export async function POST(req: Request) {
  const s = await begin(req); if (s.bad) return s.bad; const { user, b, admin } = s;
  if (typeof b.month !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(b.month)) return json({ error: "Choose a month." }, 400);
  if (!DAYS.includes(b.days)) return json({ error: "Choose how long the link should work." }, 400);
  const token = newToken(), expires_at = new Date(Date.now() + b.days * 864e5).toISOString();
  const r = await admin.from("report_shares").insert({ site_id: b.site, month: b.month + "-01", token_hash: hashToken(token), created_by: user.id, expires_at });
  return r.error ? dbError(r.error) : json({ ok: true, token, expires_at });
}
// DELETE {site, id}: the link stops working at once
export async function DELETE(req: Request) {
  const s = await begin(req); if (s.bad) return s.bad; const { b, admin } = s;
  if (!Number.isInteger(b.id)) return json({ error: "Choose a link." }, 400);
  const r = await admin.from("report_shares").update({ revoked_at: new Date().toISOString() }).eq("id", b.id).eq("site_id", b.site).select("id");
  if (r.error) return dbError(r.error);
  return r.data?.length ? json({ ok: true }) : json({ error: "We could not find that link." }, 404);
}
