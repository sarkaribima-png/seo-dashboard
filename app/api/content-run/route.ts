import { NextResponse } from "next/server";
import { mayActOnSite, userFromRequest } from "@/lib/serverAuth";
export const dynamic = "force-dynamic";

// The steps of a post all run through one workflow, content-post.yml, whose `command` input goes straight to the agent.
// Note the names: "make" = "Prepare my posts" (plan, choose, write); "contentplan" = only the topics for posts (agent command "plan"). The older dashboard command "plan" is the weekly orchestrator.
const POST_STEPS: Record<string, string> = { make: "make", contentplan: "plan", write: "write", publish: "publish" };
const OTHER: Record<string, string> = { siteaddr: "site-addresses.yml", publisher: "publisher.yml", fixer: "technical-fixer.yml", evaluate: "evaluator.yml", keywords: "keywords.yml", tech: "tech-audit.yml",
  report: "report.yml", plan: "orchestrator.yml", onpage: "onpage.yml", briefs: "onpage.yml", postperf: "postperf.yml", serp: "serp.yml", watch: "watch.yml", track: "track.yml", rank: "rank.yml" };
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Please sign in again.", code: "401" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "bad request", code: "400" }, { status: 400 });
  const { limit, keyword } = body; const command = body.command ? String(body.command) : ""; const site = String(body.site || "all");
  if (command && !has(POST_STEPS, command) && !has(OTHER, command)) return NextResponse.json({ error: "bad command", code: "unknown command" }, { status: 400 });
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(site)) return NextResponse.json({ error: "bad site", code: "unknown site" }, { status: 400 });   // this value ends up in a shell command
  if (!(await mayActOnSite(req, user.id, site))) return NextResponse.json({ error: "You do not have access to this website. Ask its owner to add you.", code: "no access" }, { status: 403 });
  const gh = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPO;
  if (!gh || !repo) return NextResponse.json({ error: "The Run button is not switched on yet. Scheduled runs still work. Ask your web helper to finish the one-time setup.", code: "not switched on" }, { status: 501 });

  const wf = has(POST_STEPS, command) ? "content-post.yml" : command ? OTHER[command] : "content.yml";
  const inputs: Record<string, string> = { site };
  if (has(POST_STEPS, command)) inputs.command = POST_STEPS[command];
  if (command === "onpage" || command === "briefs") {
    inputs.task = command; inputs.limit = String(Math.max(1, Math.min(60, Number(limit) || 20)));
    if (command === "briefs" && typeof keyword === "string" && keyword.trim()) inputs.keyword = keyword.trim().slice(0, 150);
  }
  let r: Response;
  try {
    r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/dispatches`, {
      method: "POST", headers: { Authorization: `Bearer ${gh}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      body: JSON.stringify({ ref: "main", inputs }), cache: "no-store" });
  } catch { return NextResponse.json({ error: "The task could not be started: the task server did not answer (code no answer). Wait a few minutes and try again.", code: "no answer" }, { status: 502 }); }
  if (r.status === 204) return NextResponse.json({ message: "Started. Refresh this page in 2-5 minutes." });
  // Always keep the real status code: "could not be started" alone cannot be fixed by anyone.
  const why = await r.json().catch(() => ({})); const detail = `${wf}: ${r.status} ${String(why?.message || "").slice(0, 200)}`.trim();
  const error = r.status === 401 ? "The key that lets this page start tasks has expired (code 401). Ask your web helper to renew it."
    : r.status === 403 ? "The key that lets this page start tasks was refused (code 403). Ask your web helper to check its permissions."
    : `The task could not be started (code ${r.status}). Wait a few minutes and try again.`;
  return NextResponse.json({ error, code: String(r.status), detail }, { status: 502 });
}
