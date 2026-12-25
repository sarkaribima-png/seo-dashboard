// SERVER ONLY. Starts the worker (GitHub Actions). Used by /api/content-run and by the assistant tools; the caller has already checked who may do this.
// The steps of a post and the website agent ("agent": scan, suggest, apply what was approved) all run through one workflow, content-post.yml, whose `command` input goes straight to the agent.
// Note the names: "make" = "Prepare my posts" (plan, choose, write); "contentplan" = only the topics for posts (agent command "plan"). The older dashboard command "plan" is the weekly orchestrator.
const POST_STEPS: Record<string, string> = { make: "make", contentplan: "plan", write: "write", publish: "publish", agent: "agent" };
const OTHER: Record<string, string> = { siteaddr: "site-addresses.yml", publisher: "publisher.yml", fixer: "technical-fixer.yml", evaluate: "evaluator.yml", keywords: "keywords.yml", tech: "tech-audit.yml",
  report: "report.yml", plan: "orchestrator.yml", onpage: "onpage.yml", briefs: "onpage.yml", postperf: "postperf.yml", serp: "serp.yml", watch: "watch.yml", track: "track.yml", rank: "rank.yml" };
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
export const SITE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;   // this value ends up in a shell command
export const knownCommand = (c: string) => has(POST_STEPS, c) || has(OTHER, c);

export type Dispatched = { ok: true; status: 200; message: string } | { ok: false; status: number; error: string; code: string; detail?: string };
/** Never throws. command "" = the older content.yml run. */
export async function dispatchWorker(command: string, site: string, extra: { limit?: unknown; keyword?: unknown } = {}): Promise<Dispatched> {
  const gh = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPO;
  if (!gh || !repo) return { ok: false, status: 501, error: "The Run button is not switched on yet. Scheduled runs still work. Ask your web helper to finish the one-time setup.", code: "not switched on" };
  const wf = has(POST_STEPS, command) ? "content-post.yml" : command ? OTHER[command] : "content.yml";
  const inputs: Record<string, string> = { site };
  if (has(POST_STEPS, command)) inputs.command = POST_STEPS[command];
  if (command === "onpage" || command === "briefs") {
    inputs.task = command; inputs.limit = String(Math.max(1, Math.min(60, Number(extra.limit) || 20)));
    if (command === "briefs" && typeof extra.keyword === "string" && extra.keyword.trim()) inputs.keyword = extra.keyword.trim().slice(0, 150);
  }
  let r: Response;
  try {
    r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/dispatches`, {
      method: "POST", headers: { Authorization: `Bearer ${gh}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      body: JSON.stringify({ ref: "main", inputs }), cache: "no-store" });
  } catch { return { ok: false, status: 502, error: "The task could not be started: the task server did not answer (code no answer). Wait a few minutes and try again.", code: "no answer" }; }
  if (r.status === 204) return { ok: true, status: 200, message: "Started. Refresh this page in 2-5 minutes." };
  // Always keep the real status code: "could not be started" alone cannot be fixed by anyone.
  const why = await r.json().catch(() => ({})); const detail = `${wf}: ${r.status} ${String(why?.message || "").slice(0, 200)}`.trim();
  const error = r.status === 401 ? "The key that lets this page start tasks has expired (code 401). Ask your web helper to renew it."
    : r.status === 403 ? "The key that lets this page start tasks was refused (code 403). Ask your web helper to check its permissions."
    : `The task could not be started (code ${r.status}). Wait a few minutes and try again.`;
  return { ok: false, status: 502, error, code: String(r.status), detail };
}
