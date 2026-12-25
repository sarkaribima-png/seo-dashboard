import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// GET /api/status[?site=<id>]  ->  what needs attention, what is only waiting (skipped by design), and how many tasks are fine.
// Reads task_status (schema_v34.sql) with the signed-in person's own token, so row security applies. Newest row per (site, task) is the current status.
const RETRY_OK = ["agent", "make", "write", "publish", "rank", "track", "watch", "serp", "postperf", "onpage", "briefs", "keywords", "tech", "report", "plan", "fixer", "evaluate", "contentplan", "publisher"];   // = /api/content-run commands
const FAILED_MAX_DAYS = 30;   // an old failure nobody retried stops being shown
const WAITING_MAX_DAYS = 3;   // a wait that was never repeated is stale (the post was published or removed)
const DAY = 86400000;

export async function GET(req: Request) {
  const token = (req.headers.get("authorization") || "").replace("Bearer ", "");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ error: "Status is not set up yet. Ask your web helper." }, { status: 501 });
  const sb = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: u, error: ue } = await sb.auth.getUser(token);
  if (ue || !u.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const site = new URL(req.url).searchParams.get("site") || "";
  let q = sb.from("task_status").select("id,site_id,task,label,state,reason_code,reason_plain,fix_hint,retry_action,detail,created_at").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1500);
  if (site && site !== "all") q = q.eq("site_id", site);
  const r = await q;
  if (r.error) {
    const missing = /task_status|schema cache|does not exist/i.test(r.error.message);
    return NextResponse.json({ setup_needed: missing, error: missing ? "Status tracking is not switched on yet. Ask your web helper to finish the latest update." : "Could not load status. Please refresh in a minute." }, { status: missing ? 200 : 502 });
  }
  const sites = await sb.from("sites").select("id,domain");
  const domain: Record<string, string> = {}; for (const s of sites.data || []) domain[s.id] = s.domain;

  const latest = new Map<string, any>();
  for (const row of r.data || []) { const k = `${row.site_id}|${row.task}`; if (!latest.has(k)) latest.set(k, row); }   // rows arrive newest first
  const now = Date.now(); const attention: any[] = [], waiting: any[] = []; let ok = 0, skipped = 0;
  const shape = (row: any) => ({
    key: `${row.site_id}|${row.task}`, site_id: row.site_id, domain: domain[row.site_id] || row.site_id || "All sites", task: row.task,
    what: row.label || "A task did not finish", code: row.reason_code, why: row.reason_plain || "", fix: row.fix_hint || "",
    retry_action: RETRY_OK.includes(row.retry_action) ? row.retry_action : null, detail: row.detail || "", since: row.created_at });
  for (const row of latest.values()) {
    const age = now - new Date(row.created_at).getTime();
    if (row.state === "failed") { if (age <= FAILED_MAX_DAYS * DAY) attention.push(shape(row)); }
    else if (row.state === "waiting") { if (age <= WAITING_MAX_DAYS * DAY) waiting.push(shape(row)); }
    else if (row.state === "skipped") skipped++;
    else ok++;
  }
  const byNew = (a: any, b: any) => (a.since < b.since ? 1 : -1);
  attention.sort(byNew); waiting.sort(byNew);
  return NextResponse.json({ attention, waiting, ok, skipped, checked_at: new Date().toISOString() });
}
