import { NextResponse } from "next/server";
import { adminClient, rateLimited, userFromRequest } from "@/lib/serverAuth";
import { MAX_ACTIVE, hashToken, newToken } from "@/lib/mcpTokens";
import { plainDb } from "@/lib/plainDb";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST { action: "create", name } -> { id, name, token }: the only time the key is ever shown.   POST { action: "revoke", id } -> { message }
// Always about the signed-in person's own keys. A key can do no more than its owner: every tool checks the membership again.
const say = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(req: Request) {
  const user = await userFromRequest(req); if (!user) return say({ error: "Please sign in again." }, 401);
  if (rateLimited("mcpkeys:" + user.id, 20)) return say({ error: "Too many changes in a short time. Wait a few minutes and try again." }, 429);
  const b: any = await req.json().catch(() => null); if (!b || typeof b !== "object") return say({ error: "Bad request." }, 400);
  const db = adminClient(); if (!db) return say({ error: "Assistant keys are not switched on yet. Ask your web helper to add the server key of the database in Vercel." }, 501);
  const active = () => db.from("mcp_tokens").select("id", { count: "exact" }).eq("user_id", user.id).is("revoked_at", null).limit(1);

  if (b.action === "create") {
    const name = (typeof b.name === "string" ? b.name : "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "My assistant";
    const full = `You already have ${MAX_ACTIVE} active keys. Switch off one you no longer use first.`, n = await active();
    if (n.error) return say({ error: plainDb(n.error) }, 502);
    if ((n.count || 0) >= MAX_ACTIVE) return say({ error: full }, 409);
    const token = newToken(), r = await db.from("mcp_tokens").insert({ user_id: user.id, name, token_hash: hashToken(token) }).select("id"), id = r.data?.[0]?.id;
    if (r.error || !id) return say({ error: plainDb(r.error) }, 502);
    const again = await active();                                                  // two clicks at the same moment cannot get past the limit
    if (again.error || (again.count || 0) > MAX_ACTIVE) { await db.from("mcp_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", id); return say({ error: again.error ? plainDb(again.error) : full }, again.error ? 502 : 409); }
    return say({ id, name, token });
  }
  if (b.action === "revoke") {
    if (!Number.isSafeInteger(b.id) || b.id < 1) return say({ error: "Choose a key." }, 400);
    const r = await db.from("mcp_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", b.id).eq("user_id", user.id).is("revoked_at", null).select("id");
    if (r.error) return say({ error: plainDb(r.error) }, 502);
    return r.data?.length ? say({ message: "Switched off. An app that uses this key can no longer connect." }) : say({ error: "We could not find that key. It may already be switched off." }, 404);
  }
  return say({ error: "Bad request." }, 400);
}
