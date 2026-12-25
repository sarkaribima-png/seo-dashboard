import { NextResponse } from "next/server";
import { mayActOnSite, userFromRequest } from "@/lib/serverAuth";
import { SITE_ID, dispatchWorker, knownCommand } from "@/lib/dispatch";
export const dynamic = "force-dynamic";

// Starts one task for one website. Which tasks exist and how they are started: lib/dispatch.ts.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Please sign in again.", code: "401" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "bad request", code: "400" }, { status: 400 });
  const { limit, keyword } = body; const command = body.command ? String(body.command) : ""; const site = String(body.site || "all");
  if (command && !knownCommand(command)) return NextResponse.json({ error: "bad command", code: "unknown command" }, { status: 400 });
  if (!SITE_ID.test(site)) return NextResponse.json({ error: "bad site", code: "unknown site" }, { status: 400 });
  if (!(await mayActOnSite(req, user.id, site))) return NextResponse.json({ error: "You do not have access to this website. Ask its owner to add you.", code: "no access" }, { status: 403 });
  const r = await dispatchWorker(command, site, { limit, keyword });
  if (r.ok === true) return NextResponse.json({ message: r.message });
  return NextResponse.json({ error: r.error, code: r.code, ...(r.detail ? { detail: r.detail } : {}) }, { status: r.status });
}
