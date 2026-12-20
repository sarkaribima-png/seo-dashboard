import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { adminClient, rateLimited, userFromRequest } from "@/lib/serverAuth";
import { parseAction, plainError } from "@/lib/team";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Every call runs AS THE SIGNED-IN PERSON (their own token), so the database rules decide what they may see or change:
// an owner of site A gets "no access" for site B no matter what this route is sent. The server key is used for one thing only,
// sending the invitation e-mail after the database has accepted the invitation.
function asUser(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !key) return null;
  return createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
}
const NO_STORE = { "Cache-Control": "no-store" };
const json = (body: any, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

// GET /api/team            -> the sites this person belongs to (with their role)
// GET /api/team?site=<id>  -> that site's people, open invitations and the latest access log (log only for owners)
export async function GET(req: Request) {
  const user = await userFromRequest(req); const db = asUser(req);
  if (!user || !db) return json({ error: "Please sign in again." }, 401);
  await db.rpc("team_claim_invites");                       // an invitation sent to this e-mail becomes access now
  const acc = await db.rpc("team_my_access");
  if (acc.error) return json({ error: plainError(acc.error.message) }, 500);
  const url = new URL(req.url); const site = url.searchParams.get("site");
  const out: any = { me: { id: user.id, email: user.email }, sites: acc.data || [] };
  if (site) {
    const mine = (acc.data || []).find((s: any) => s.site_id === site);
    if (!mine) return json({ error: "You do not have access to this site." }, 403);
    const list = await db.rpc("team_list", { p_site: site });
    if (list.error) return json({ error: plainError(list.error.message) }, 403);
    out.people = list.data || [];
    if (mine.can_manage) {
      const log = await db.from("access_audit").select("id,at,actor_email,via,action,target_email,old_value,new_value").eq("site_id", site).order("id", { ascending: false }).limit(60);
      out.log = log.data || [];
    }
  }
  return json(out);
}

export async function POST(req: Request) {
  const user = await userFromRequest(req); const db = asUser(req);
  if (!user || !db) return json({ error: "Please sign in again." }, 401);
  if (rateLimited("team:" + user.id, 60)) return json({ error: "Too many changes in a short time. Wait a few minutes." }, 429);
  let body: any; try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400); }
  const p = parseAction(body); if ("error" in p) return json({ error: p.error }, 400);
  const a = p.a;
  const res = a.action === "add" ? await db.rpc("team_add_member", { p_site: a.site, p_email: a.email, p_role: a.role })
    : a.action === "set_role" ? await db.rpc("team_set_role", { p_site: a.site, p_user: a.user_id, p_role: a.role })
    : a.action === "remove" ? await db.rpc("team_remove_member", { p_site: a.site, p_user: a.user_id })
    : a.action === "cancel_invite" ? await db.rpc("team_cancel_invite", { p_site: a.site, p_invite: a.invite_id })
    : await db.rpc("team_set_can_review", { p_site: a.site, p_user: a.user_id, p_value: a.value });
  if (res.error) return json({ error: plainError(res.error.message) }, 403);
  const r: any = res.data || {};
  let message: string = r.message || "Saved.";
  if (a.action === "add" && r.status === "invited") {
    // The invitation is stored. Send the sign-in e-mail only if the server is set up for it; never claim an e-mail went out if it did not.
    const admin = adminClient();
    if (admin) {
      const sent = await admin.auth.admin.inviteUserByEmail(a.email, process.env.NEXT_PUBLIC_SITE_URL ? { redirectTo: process.env.NEXT_PUBLIC_SITE_URL } : undefined);
      message = sent.error ? `${a.email} is invited, but the e-mail could not be sent. Ask them to sign in with this address and they will get access.` : `Invitation e-mail sent to ${a.email}. They get access as soon as they sign in.`;
    }
  }
  return json({ ok: true, status: r.status || "ok", message });
}
