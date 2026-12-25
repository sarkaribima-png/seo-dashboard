import { NextResponse } from "next/server";
import { adminClient, rateLimited, userFromRequest } from "@/lib/serverAuth";
import { noPlansYet } from "@/lib/plan";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: any, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const TRIAL_DAYS = 14;

// POST: gives a newly signed-up person their trial account, once. Nothing from the request body is used: plan, status and end date are decided here.
export async function POST(req: Request) {
  const user = await userFromRequest(req); if (!user) return json({ error: "Please sign in again." }, 401);
  if (rateLimited("account:" + user.id, 20)) return json({ error: "Too many attempts. Wait a few minutes." }, 429);
  const admin = adminClient(); if (!admin) return json({ error: "Sign-up is not set up on this server yet. Please contact us." }, 501);
  const have = await admin.from("accounts").select("status").eq("user_id", user.id).maybeSingle();
  if (have.error) return json({ error: noPlansYet(have.error) ? "Sign-up is not ready yet. Please contact us." : "We could not read your account. Please try again in a minute." }, noPlansYet(have.error) ? 501 : 500);
  if (have.data) return json({ ok: true, created: false });
  if (process.env.NEXT_PUBLIC_SIGNUP_OPEN !== "1") return json({ error: "Sign-up is by invitation." }, 403);
  if (!user.email_confirmed_at) return json({ error: "Please confirm your e-mail address first. Open the link we sent you." }, 403);
  // Never let a stranger in while an old rule still shows every account all websites.
  const open = await admin.rpc("v41_open_tables");
  if (open.error || (open.data || []).length) { console.error("sign-up refused, open tables:", open.error?.message || open.data); return json({ error: "Sign-up is not ready yet. Please contact us." }, 503); }
  const ins = await admin.from("accounts").insert({ user_id: user.id, plan_id: "trial", status: "trial", trial_ends_at: new Date(Date.now() + TRIAL_DAYS * 864e5).toISOString() });
  if (ins.error && ins.error.code !== "23505") return json({ error: "We could not create your account. Please try again in a minute." }, 500);
  return json({ ok: true, created: !ins.error });
}
