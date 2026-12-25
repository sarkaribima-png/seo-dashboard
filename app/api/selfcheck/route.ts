import { NextResponse } from "next/server";
import { adminClient, firstSetup, rateLimited, userFromRequest } from "@/lib/serverAuth";
import { runCheck, scrub, type Cfg } from "@/lib/conncheck";
import { checkCms, cleanCms, cmsAddress } from "@/lib/cmscheck";
import { keyFor } from "@/lib/toolStore";
import { decryptSecret, vaultConfigured, type Kind } from "@/lib/vault";
import {
  Check, FUNCTIONS, TABLES, bySeverity, evalAgentChecks, evalCompetitor, evalConnection, evalEnv, evalGithub, evalLastRun, evalPlan, evalSchema, isMissingColumn, isMissingFunction,
  isMissingTable, summarize, type FnFact, type GhFacts, type SiteRow, type TableFact,
} from "@/lib/selfcheck";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET  /api/selfcheck?part=core|sites|all   -> { checked_at, checks[], summary }   (read-only; never returns a key, token, password or raw server message)
// POST { action: "run_agent" }              -> starts the worker's own self-check (it saves into system_checks; refresh the page 1-2 minutes later)
// Who: a signed-in person who belongs to at least one website (or, on a brand-new install, anyone signed in). They only see the websites they belong to.
type Admin = NonNullable<ReturnType<typeof adminClient>>;
const NO_STORE = { "Cache-Control": "no-store" };
const SECRETS = () => [process.env.GITHUB_TOKEN, process.env.SUPABASE_SERVICE_KEY, process.env.SEO_VAULT_KEY, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY];
const clean = (t: unknown) => scrub(String(t ?? ""), SECRETS());
const today = () => new Date().toISOString().slice(0, 10);

async function who(req: Request) {
  const user = await userFromRequest(req); if (!user) return { err: NextResponse.json({ error: "Please sign in again." }, { status: 401 }) };
  const admin = adminClient();
  if (!admin) return { err: NextResponse.json({ error: "The check needs the dashboard's private database key, and it is not set. Ask your web helper to add it once.", setup_needed: true, checks: evalEnv(process.env as any), summary: summarize(evalEnv(process.env as any)) }, { status: 200 }) };
  const mine = await admin.from("site_members").select("site_id").eq("user_id", user.id);
  let ids: string[] | null = null;                       // null = all sites (first-ever set-up, or membership table not there yet)
  if (mine.error) ids = null; else if ((mine.data || []).length) ids = mine.data!.map((r: any) => r.site_id);
  else if (!(await firstSetup(admin))) return { err: NextResponse.json({ error: "You do not have access to the system check." }, { status: 403 }) };
  return { user, admin, ids };
}
async function sitesFor(admin: Admin, ids: string[] | null): Promise<SiteRow[]> {
  const r = await admin.from("sites").select("*").order("id");
  return ((r.data || []) as SiteRow[]).filter(s => s.active !== false && (!ids || ids.includes(s.id))).slice(0, 12);
}

// ---- GitHub (read-only): can the key see the repository's workflows? ----
async function githubFacts(): Promise<GhFacts> {
  const t = (process.env.GITHUB_TOKEN || "").trim(), repo = (process.env.GITHUB_REPO || "").trim();
  if (!t || !repo) return { status: "no_token" };
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return { status: "bad_repo" };
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows?per_page=100`, { headers: { Authorization: `Bearer ${t}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "SEO-Agent-Check" }, signal: ctl.signal });
    if (r.status !== 200) return { status: r.status };
    const j: any = await r.json().catch(() => ({}));
    return { status: 200, workflows: (j.workflows || []).map((w: any) => String(w.path || "")), scopes: r.headers.get("x-oauth-scopes"), expires: r.headers.get("github-authentication-token-expiration") };
  } catch { return { status: "network" }; } finally { clearTimeout(timer); }
}

// ---- database shape ----
async function probeTable(admin: Admin, t: string, cols: string[]): Promise<TableFact> {
  const all = await admin.from(t).select(cols.join(",")).limit(0);
  if (!all.error) return { exists: true, missing: [] };
  if (isMissingTable(all.error)) return { exists: false, missing: [] };
  if (!isMissingColumn(all.error)) return { exists: true, missing: [], unreadable: true };
  const miss: string[] = [];
  await Promise.all(cols.map(async c => { const r = await admin.from(t).select(c).limit(0); if (r.error && isMissingColumn(r.error)) miss.push(c); }));
  return { exists: true, missing: cols.filter(c => miss.includes(c)) };
}
async function probeFn(admin: Admin, n: string, args: Record<string, unknown>): Promise<FnFact> {
  const r = await admin.rpc(n, args as any);
  if (!r.error) return { exists: true };
  return isMissingFunction(r.error) ? { exists: false } : { exists: true };   // any other error (e.g. "only the owner may") proves it exists
}

async function head(admin: Admin, t: string, f: (q: any) => any): Promise<number> {
  const r = await f(admin.from(t).select("*", { count: "exact", head: true })); return r.error ? 0 : r.count || 0;
}

async function coreChecks(admin: Admin, sites: SiteRow[], ghUsable: { v: boolean }): Promise<Check[]> {
  const out: Check[] = [...evalEnv(process.env as any)];
  const [gh, tf, ff] = await Promise.all([
    githubFacts(),
    Promise.all(Object.entries(TABLES).map(async ([t, s]) => [t, await probeTable(admin, t, s.cols)] as const)),
    Promise.all(Object.entries(FUNCTIONS).map(async ([n, s]) => [n, await probeFn(admin, n, s.args)] as const)),
  ]);
  ghUsable.v = gh.status === 200;
  out.push(...evalGithub(gh), ...evalSchema(Object.fromEntries(tf), Object.fromEntries(ff)));

  // per-site data: competitor files and the plan
  await Promise.all(sites.map(async s => {
    const [done, any, kw, last, plan] = await Promise.all([
      head(admin, "competitor_uploads", q => q.eq("site_id", s.id).in("status", ["done", "partial"])),
      head(admin, "competitor_uploads", q => q.eq("site_id", s.id)),
      head(admin, "competitor_keywords", q => q.eq("site_id", s.id)),
      admin.from("competitor_uploads").select("reason").eq("site_id", s.id).eq("status", "failed").order("created_at", { ascending: false }).limit(1),
      admin.from("content_plan").select("status,publish_date,week_start").eq("site_id", s.id).gte("week_start", new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10)).limit(300),
    ]);
    const facts = { uploadsDone: done, uploadsAny: any, keywordRows: kw, lastFailedReason: clean((last.data as any)?.[0]?.reason || "") || null,
      planRows: ((plan.data || []) as any[]).map(r => ({ status: String(r.status), day: (r.publish_date || r.week_start || null) as string | null })), todayIso: today() };
    out.push(evalCompetitor(s, facts), evalPlan(s, facts));
  }));

  // last worker run + the worker's own self-check
  const runs = await admin.from("agent_runs").select("created_at,ok").order("created_at", { ascending: false }).limit(60);
  out.push(evalLastRun({ rows: runs.error ? null : (runs.data as any), error: !!runs.error }));
  const domainOf = Object.fromEntries(sites.map(s => [s.id, s.domain || s.id]));
  const latest = await admin.from("system_checks").select("*").order("created_at", { ascending: false }).limit(1);
  if (latest.error) out.push(...evalAgentChecks(null, isMissingTable(latest.error) ? "no_table" : "error", ghUsable.v, domainOf));
  else if (!latest.data?.length) out.push(...evalAgentChecks([], "ok", ghUsable.v, domainOf));
  else {
    const rows = await admin.from("system_checks").select("*").eq("run_id", (latest.data[0] as any).run_id).order("id").limit(200);
    const mine = ((rows.data || []) as any[]).filter(r => !r.site_id || domainOf[r.site_id]).map(r => ({ ...r, tech: r.tech ? clean(r.tech) : null }));
    out.push(...evalAgentChecks(rows.error ? null : mine, rows.error ? "error" : "ok", ghUsable.v, domainOf));
  }
  return out;
}

// ---- each website's connection (same test as the Sites page) ----
const KINDS_WP: Kind[] = ["wp_user", "wp_app_password"], KINDS_FTP: Kind[] = ["ftp_host", "ftp_user", "ftp_password"];
async function connectionCheck(admin: Admin, s: SiteRow): Promise<Check> {
  if (s.mode === "paused") return evalConnection(s, { paused: true, vault: "ok", missingKinds: [] });
  if (!vaultConfigured()) return evalConnection(s, { vault: "off", missingKinds: [] });
  if (s.type === "cms") {                                     // Shopify, Ghost, Webflow, webhook: the saved key, and only for the address it was saved for
    const c = cleanCms((s as any).cms).cms; if (!c) return evalConnection(s, { vault: "ok", missingKinds: ["cms"] });
    const at = cmsAddress(c, String(s.domain || "")), [key, secret] = await Promise.all([keyFor(admin as any, s.id, "cms_key", at), keyFor(admin as any, s.id, "cms_secret", at)]);
    if (!(c.platform === "webhook" ? secret : key)) return { ...evalConnection(s, { vault: "ok", missingKinds: ["cms_key"] }), fix: "Open Connections and enter the key of this website.", fixHint: { label: "Open Connections", href: "/connections" } };
    const r = await checkCms(c, { key: key || "", secret: secret || "" }, String(s.domain || "")), e = evalConnection(s, { vault: "ok", missingKinds: [], result: { ...r, summary: clean(r.summary), fix: clean(r.fix) } });
    return e.fixHint ? { ...e, fixHint: { label: "Open Connections", href: "/connections" } } : e;
  }
  const wp = s.type === "wordpress"; const need = wp ? KINDS_WP : KINDS_FTP;
  const r = await admin.from("site_credentials").select("kind,ciphertext").eq("site_id", s.id);
  if (r.error) return evalConnection(s, { vault: "ok", missingKinds: [] });             // "did not finish"
  const have: Record<string, string> = {}; for (const x of (r.data || []) as any[]) have[x.kind] = x.ciphertext;
  const missingKinds = need.filter(k => !have[k]); if (missingKinds.length) return evalConnection(s, { vault: "ok", missingKinds });
  const val: Record<string, string> = {};
  try { for (const k of need) val[k] = decryptSecret(have[k], s.id, k); }
  catch { return { ...evalConnection(s, { vault: "ok", missingKinds: [] }), status: "fail", what: "The saved logins for this website cannot be unlocked.", why: "The storage key may have been changed. The agent cannot use these logins.", fix: "Open Sites and enter the logins again.", fixHint: { label: "Open Sites", href: "/sites" }, tech: "vault decrypt failed (key changed or data damaged)" }; }
  const cfg: Cfg = wp
    ? { type: "wordpress", base: s.wp_base || "https://" + s.domain, wp_user: val.wp_user, wp_app_password: val.wp_app_password }
    : { type: "html", base: s.wp_base || "https://" + s.domain, ftp_protocol: (["ftp", "ftps", "sftp"].includes(s.ftp_protocol || "") ? s.ftp_protocol : "ftp") as any, ftp_host: val.ftp_host, ftp_user: val.ftp_user, ftp_password: val.ftp_password,
        ftp_port: s.ftp_port || undefined, ftp_root: s.ftp_root ?? "public_html", blog_path: s.blog_path || "blog", template_url: s.template_url || undefined };
  try { const res = await runCheck(cfg); return evalConnection(s, { vault: "ok", missingKinds: [], result: { ok: res.ok, summary: clean(res.summary), fix: clean(res.fix), verified: res.verified } }); }
  catch { return evalConnection(s, { vault: "ok", missingKinds: [] }); }
}

export async function GET(req: Request) {
  const w = await who(req); if ("err" in w && w.err) return w.err;
  const { user, admin, ids } = w as { user: any; admin: Admin; ids: string[] | null };
  if (rateLimited("sc:" + user.id, 40)) return NextResponse.json({ error: "Too many checks in a short time. Wait a few minutes and try again." }, { status: 429 });
  const part = new URL(req.url).searchParams.get("part") || "all";
  const sites = await sitesFor(admin, ids);
  const checks: Check[] = []; const ghUsable = { v: false };
  try {
    const jobs: Promise<Check[]>[] = [];
    if (part === "core" || part === "all") jobs.push(coreChecks(admin, sites, ghUsable));
    if (part === "sites" || part === "all") jobs.push(Promise.all(sites.map(s => connectionCheck(admin, s))));
    for (const j of await Promise.all(jobs)) checks.push(...j);
  } catch { return NextResponse.json({ error: "The check could not finish. Please try again in a minute." }, { status: 502, headers: NO_STORE }); }
  // belt and braces: nothing secret-looking leaves the server
  for (const c of checks) { c.what = clean(c.what); c.why = clean(c.why); c.fix = clean(c.fix); if (c.tech) c.tech = clean(c.tech); }
  checks.sort(bySeverity);
  return NextResponse.json({ checked_at: new Date().toISOString(), part, checks, summary: summarize(checks), no_sites: sites.length === 0 }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  const w = await who(req); if ("err" in w && w.err) return w.err;
  const { user } = w as { user: any };
  if (rateLimited("scrun:" + user.id, 5)) return NextResponse.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  let b: any = {}; try { b = await req.json(); } catch { /* empty body */ }
  if (b.action !== "run_agent") return NextResponse.json({ error: "Unknown request." }, { status: 400 });
  const gh = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPO;
  if (!gh || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return NextResponse.json({ error: "The Run buttons are not switched on yet. Ask your web helper to finish the one-time set-up." }, { status: 501 });
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/selfcheck.yml/dispatches`, { method: "POST", headers: { Authorization: `Bearer ${gh}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "SEO-Agent-Check" }, body: JSON.stringify({ ref: "main" }) });
  if (r.status === 204) return NextResponse.json({ message: "Started. Press Check again in 1 to 2 minutes to see the worker's results." });
  return NextResponse.json({ error: r.status === 401 || r.status === 403 ? "The key that lets this page start tasks has expired. Ask your web helper to renew it." : r.status === 404 ? "The worker's self-check is not installed yet. Ask your web helper to update the task files." : "The check could not be started. Wait a few minutes and try again." }, { status: 502 });
}
