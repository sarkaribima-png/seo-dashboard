import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace("Bearer ", "");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { site, command, limit, keyword } = await req.json();
  if (command && !["write", "publish", "rank", "track", "watch", "serp", "postperf", "onpage", "briefs", "keywords", "tech", "report", "plan", "fixer", "evaluate", "contentplan", "publisher", "siteaddr"].includes(command)) return NextResponse.json({ error: "bad command" }, { status: 400 });
  const gh = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPO;
  if (!gh || !repo) return NextResponse.json({ error: "The Run button is not switched on yet. Scheduled runs still work. Ask your web helper to finish the one-time setup." }, { status: 501 });
  const wf = command === "siteaddr" ? "site-addresses.yml" : command === "contentplan" ? "content-plan.yml" : command === "publisher" ? "publisher.yml" : command === "fixer" ? "technical-fixer.yml" : command === "evaluate" ? "evaluator.yml" : command === "keywords" ? "keywords.yml" : command === "tech" ? "tech-audit.yml" : command === "report" ? "report.yml" : command === "plan" ? "orchestrator.yml" : command === "onpage" || command === "briefs" ? "onpage.yml" : command === "postperf" ? "postperf.yml" : command === "serp" ? "serp.yml" : command === "watch" ? "watch.yml" : command === "track" ? "track.yml" : command === "rank" ? "rank.yml" : command ? "content-post.yml" : "content.yml";
  const inputs: Record<string, string> = { site: String(site || "all") };
  if (command === "contentplan") inputs.weeks = "4";
  if (command && command !== "rank" && command !== "track" && command !== "watch" && command !== "serp" && command !== "postperf" && command !== "onpage" && command !== "briefs" && !["keywords", "tech", "report", "plan", "fixer", "evaluate", "publisher", "siteaddr"].includes(command)) inputs.command = command;
  if (command === "onpage" || command === "briefs") {
    inputs.task = command; inputs.limit = String(Math.max(1, Math.min(60, Number(limit) || 20)));
    if (command === "briefs" && typeof keyword === "string" && keyword.trim()) inputs.keyword = keyword.trim().slice(0, 150);
  }
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/dispatches`, {
    method: "POST", headers: { Authorization: `Bearer ${gh}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    body: JSON.stringify({ ref: "main", inputs }) });
  if (r.status === 204) return NextResponse.json({ message: "Started. Refresh this page in 2-5 minutes." });
  return NextResponse.json({ error: r.status === 401 || r.status === 403 ? "The key that lets this page start tasks has expired. Ask your web helper to renew it." : "The task could not be started (refused " + r.status + "). Wait a few minutes and try again." }, { status: 502 });
}
