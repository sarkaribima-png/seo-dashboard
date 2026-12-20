// System check: shared types, the list of what must exist in the database, and PURE functions that turn raw facts into plain-English results.
// No network or secrets in here (so it is easy to test). The server route (app/api/selfcheck/route.ts) gathers the facts.
// Owner-facing fields (title, what, why, fix) never name keys, tokens or services. Technical hints live in `tech`, which the page only
// offers through "Copy details for my web helper".
export type Status = "ok" | "warn" | "fail";
export type Group = "setup" | "database" | "websites" | "data" | "agent";
export type FixHint = { label: string; href?: string; action?: "run_agent" | "recheck" };
export type Check = {
  id: string; group: Group; site_id?: string; domain?: string; status: Status;
  title: string; what: string; why: string; fix: string; fixHint?: FixHint; tech?: string;
};
export const GROUP_TITLE: Record<Group, string> = {
  setup: "Dashboard set-up", database: "Database", websites: "Website connections", data: "Your data and plan", agent: "The background worker",
};
const mk = (c: Check): Check => c;

// ---------------------------------------------------------------- what the database must contain (from schema_v31-v36 and the code)
// since = the numbered database update that creates it. critical=false means a missing table only weakens a feature.
export type TableSpec = { cols: string[]; since: number; critical?: boolean; label: string };
export const TABLES: Record<string, TableSpec> = {
  sites: { label: "Websites", since: 2, cols: ["id", "domain", "type", "mode", "active", "niche", "wp_base", "gsc_property", "posts_per_day", "autopilot", "reviewer_name", "reviewer_required", "ftp_protocol", "ftp_root", "blog_path", "template_url", "secrets_prefix"] },
  competitor_uploads: { label: "Uploaded files", since: 31, cols: ["id", "site_id", "kind", "filename", "source_tool", "competitor_domain", "rows_ok", "rows_bad", "status", "reason", "details", "created_at"] },
  competitor_pages: { label: "Competitor pages", since: 31, cols: ["site_id", "competitor", "url", "traffic", "keywords_count", "competitor_domain", "source_tool", "upload_id"] },
  competitor_keywords: { label: "Competitor keywords", since: 31, cols: ["site_id", "competitor", "keyword", "volume", "kd", "difficulty", "competitor_domain", "source_tool", "upload_id"] },
  content_plan: { label: "Content plan", since: 32, cols: ["id", "site_id", "week_start", "publish_date", "title", "primary_keyword", "post_type", "score", "why", "confidence", "evidence", "status", "reason", "idea_id", "intent", "secondary_keywords", "source_url", "volume", "difficulty", "est_traffic", "updated_at"] },
  site_settings_owner: { label: "Posting preferences", since: 33, cols: ["site_id", "max_posts_per_week", "posts_per_day_cap", "review_capacity_per_week", "updated_at"] },
  task_status: { label: "Task status", since: 34, cols: ["id", "site_id", "task", "label", "state", "reason_code", "reason_plain", "fix_hint", "retry_action", "detail", "created_at"] },
  site_members: { label: "Who can use each website", since: 35, cols: ["user_id", "site_id", "role", "created_at", "created_by"] },
  site_credentials: { label: "Saved website logins", since: 35, cols: ["site_id", "kind", "ciphertext", "key_version", "updated_at", "last_test_at", "last_test_ok", "last_test_msg"] },
  vault_audit: { label: "Login change history", since: 35, critical: false, cols: ["id", "site_id", "kind", "action", "actor", "ok", "created_at"] },
  system_checks: { label: "System check results", since: 36, critical: false, cols: ["id", "run_id", "check_id", "site_id", "status", "title", "what", "why", "fix", "fix_label", "fix_href", "tech", "created_at"] },
  // from earlier updates, used by the code today
  content_ideas: { label: "Content ideas", since: 0, cols: ["id", "site_id", "title", "primary_keyword", "status", "decided_at"] },
  content_posts: { label: "Posts", since: 0, cols: ["id", "site_id", "title", "status", "reviewed_at", "published_at", "publish_url", "issues"] },
  publish_log: { label: "Publishing history", since: 0, critical: false, cols: ["site_id", "url", "post_id", "published_at", "index_status"] },
  agent_runs: { label: "Background worker history", since: 26, critical: false, cols: ["agent", "site_id", "ok", "seconds", "detail", "created_at"] },
  llm_usage: { label: "Writing assistant usage", since: 0, critical: false, cols: ["agent", "site_id", "model", "created_at"] },
};
// Functions that must exist. args are harmless probes: the database answers "not allowed / not found" for them without changing anything.
export type FnSpec = { args: Record<string, unknown>; since: number; label: string };
export const FUNCTIONS: Record<string, FnSpec> = {
  approve_content_plan_item: { args: { p_id: -1 }, since: 32, label: "Approve a suggested post" },
  is_site_member: { args: { sid: "__selfcheck__" }, since: 35, label: "Website access check" },
  is_site_owner: { args: { sid: "__selfcheck__" }, since: 35, label: "Website owner check" },
  is_any_member: { args: {}, since: 35, label: "Any-access check" },
  add_site_member: { args: { p_site: "__selfcheck__", p_email: "nobody@invalid.example", p_role: "admin" }, since: 35, label: "Add a person to a website" },
  credential_status: { args: { p_site: "__selfcheck__" }, since: 35, label: "Saved login status" },
};
export const NEEDED_WORKFLOWS: { file: string; core: boolean }[] = [
  { file: "content.yml", core: true }, { file: "content-post.yml", core: true }, { file: "content-plan.yml", core: true }, { file: "publisher.yml", core: true },
  { file: "daily.yml", core: false }, { file: "rank.yml", core: false }, { file: "track.yml", core: false }, { file: "watch.yml", core: false }, { file: "serp.yml", core: false },
  { file: "postperf.yml", core: false }, { file: "onpage.yml", core: false }, { file: "keywords.yml", core: false }, { file: "tech-audit.yml", core: false },
  { file: "report.yml", core: false }, { file: "orchestrator.yml", core: false }, { file: "technical-fixer.yml", core: false }, { file: "evaluator.yml", core: false },
  { file: "selfcheck.yml", core: false },
];

// ---------------------------------------------------------------- 1. dashboard set-up (environment) -- presence only, never values
export function evalEnv(env: Record<string, string | undefined>): Check[] {
  const has = (k: string) => !!(env[k] && String(env[k]).trim());
  const out: Check[] = [];
  const base = has("NEXT_PUBLIC_SUPABASE_URL") && has("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  out.push(base
    ? mk({ id: "env_public", group: "setup", status: "ok", title: "Dashboard can reach its database", what: "The address and public key of the database are set.", why: "Pages can load your data.", fix: "" })
    : mk({ id: "env_public", group: "setup", status: "fail", title: "Dashboard can reach its database", what: "The dashboard does not know where its database is.", why: "No page can load any data.", fix: "Ask your web helper to finish the one-time hosting set-up.", fixHint: { label: "Copy details for my web helper" }, tech: "Missing: " + ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"].filter(k => !has(k)).join(", ") }));
  out.push(has("SUPABASE_SERVICE_KEY")
    ? mk({ id: "env_service", group: "setup", status: "ok", title: "Dashboard can add websites and save logins", what: "The private database key is set on the server.", why: "Adding a website, saving its logins and this check all need it.", fix: "" })
    : mk({ id: "env_service", group: "setup", status: "fail", title: "Dashboard can add websites and save logins", what: "The private database key is missing on the server.", why: "You cannot add a website, save logins or run most of this check.", fix: "Ask your web helper to add it once in the hosting settings.", fixHint: { label: "Copy details for my web helper" }, tech: "Missing: SUPABASE_SERVICE_KEY" }));
  const repoOk = /^[\w.-]+\/[\w.-]+$/.test((env.GITHUB_REPO || "").trim());
  const gh = has("GITHUB_TOKEN") && has("GITHUB_REPO");
  out.push(gh && repoOk
    ? mk({ id: "env_run", group: "setup", status: "ok", title: "Run buttons are switched on", what: "The dashboard has what it needs to start tasks for you.", why: "Buttons like Create plan and Retry can work.", fix: "" })
    : mk({ id: "env_run", group: "setup", status: "warn", title: "Run buttons are switched on", what: gh ? "The place where tasks live is written in a way we cannot use." : "The Run buttons are not switched on yet.", why: "Buttons like Create plan and Retry will not start anything. Tasks that run on a schedule still work.", fix: "Ask your web helper to finish the one-time set-up of the Run buttons.", fixHint: { label: "Copy details for my web helper" }, tech: gh ? "GITHUB_REPO must look like owner/repo" : "Missing: " + ["GITHUB_TOKEN", "GITHUB_REPO"].filter(k => !has(k)).join(", ") }));
  out.push(has("SEO_VAULT_KEY")
    ? mk({ id: "env_vault", group: "setup", status: "ok", title: "Safe storage for website logins", what: "The key that locks saved logins is set.", why: "Logins you type in the dashboard are stored locked.", fix: "" })
    : mk({ id: "env_vault", group: "setup", status: "warn", title: "Safe storage for website logins", what: "The key that locks saved logins is not set.", why: "You cannot save new website logins in the dashboard, and the dashboard cannot test saved ones. Everything already working keeps working.", fix: "Optional. Ask your web helper to add it once if you want to add websites here.", fixHint: { label: "Copy details for my web helper" }, tech: "Missing (optional): SEO_VAULT_KEY" }));
  return out;
}

// ---------------------------------------------------------------- 2. the key that starts tasks (GitHub), read-only facts in -> result out
export type GhFacts = { status: number | "network" | "bad_repo" | "no_token"; workflows?: string[]; scopes?: string | null; expires?: string | null };
export function evalGithub(f: GhFacts, nowMs = Date.now()): Check[] {
  const title = "The key that starts tasks";
  const help = { label: "Copy details for my web helper" };
  if (f.status === "no_token") return []; // already reported by evalEnv
  if (f.status === "bad_repo") return [mk({ id: "gh_key", group: "setup", status: "fail", title, what: "The place where tasks live is written in a way we cannot use.", why: "Run buttons cannot work.", fix: "Ask your web helper to correct it.", fixHint: help, tech: "GITHUB_REPO must look like owner/repo" })];
  if (f.status === "network") return [mk({ id: "gh_key", group: "setup", status: "warn", title, what: "We could not reach the service that runs tasks, so we could not check the key.", why: "This is usually a short internet problem.", fix: "Press Check again in a minute.", fixHint: { label: "Check again", action: "recheck" } })];
  if (f.status === 401) return [mk({ id: "gh_key", group: "setup", status: "fail", title, what: "The key that lets this page start tasks has expired or was removed.", why: "Run buttons will not work. Scheduled tasks are not affected.", fix: "Ask your web helper to renew it.", fixHint: help, tech: "GitHub answered 401: GITHUB_TOKEN invalid or expired" })];
  if (f.status === 403) return [mk({ id: "gh_key", group: "setup", status: "fail", title, what: "The key is not allowed to look at the place where tasks live.", why: "Run buttons will not work.", fix: "Ask your web helper to renew the key with permission to run tasks.", fixHint: help, tech: "GitHub answered 403 on GET actions/workflows (permission or rate limit)" })];
  if (f.status === 404) return [mk({ id: "gh_key", group: "setup", status: "fail", title, what: "The key cannot find the place where tasks live.", why: "Run buttons will not work.", fix: "Ask your web helper to check the name and that the key has access to it.", fixHint: help, tech: "GitHub answered 404 for the repo (wrong GITHUB_REPO or token has no access)" })];
  if (typeof f.status !== "number" || f.status !== 200) return [mk({ id: "gh_key", group: "setup", status: "warn", title, what: "The service that runs tasks gave an unexpected answer.", why: "Run buttons may not work right now.", fix: "Check again in a few minutes.", fixHint: { label: "Check again", action: "recheck" }, tech: "GitHub answered " + f.status })];

  const out: Check[] = []; let st: Status = "ok"; const notes: string[] = []; const tech: string[] = [];
  if (f.scopes != null && f.scopes !== undefined && f.scopes.trim() !== "" && !/\b(repo|workflow|public_repo)\b/.test(f.scopes)) { st = "warn"; notes.push("The key can look but may not be allowed to start tasks."); tech.push("classic token scopes: " + f.scopes); }
  if (f.expires) {
    const t = Date.parse(String(f.expires).replace(" UTC", "Z").replace(" ", "T"));
    if (!isNaN(t)) { const d = Math.floor((t - nowMs) / 864e5);
      if (d < 0) { st = "fail"; notes.push("The key has expired."); } else if (d <= 14) { if (st === "ok") st = "warn"; notes.push(`The key stops working in ${d} day${d === 1 ? "" : "s"}.`); }
      tech.push("token expires " + new Date(t).toISOString().slice(0, 10)); }
  }
  out.push(mk({ id: "gh_key", group: "setup", status: st, title, what: st === "ok" ? "The key works and can see where your tasks live." : notes.join(" "),
    why: st === "ok" ? "Run buttons can start tasks. (We do not start a task just to test it.)" : "Run buttons may stop working.", fix: st === "ok" ? "" : "Ask your web helper to renew the key.",
    fixHint: st === "ok" ? undefined : help, tech: tech.join("; ") || undefined }));

  const have = new Set((f.workflows || []).map(p => p.split("/").pop()!));
  const missing = NEEDED_WORKFLOWS.filter(w => !have.has(w.file));
  const core = missing.filter(w => w.core);
  out.push(missing.length === 0
    ? mk({ id: "gh_tasks", group: "setup", status: "ok", title: "Background tasks are installed", what: "Every task the buttons can start is in place.", why: "", fix: "" })
    : mk({ id: "gh_tasks", group: "setup", status: core.length ? "fail" : "warn", title: "Background tasks are installed",
        what: core.length ? "Writing or planning tasks are not installed, so those buttons will fail." : `${missing.length} smaller task${missing.length > 1 ? "s are" : " is"} not installed.`,
        why: core.length ? "No new posts or plans can be started from the dashboard." : "Those buttons will not do anything. The main flow is unaffected.",
        fix: "Ask your web helper to update the task files.", fixHint: help, tech: "Missing workflow files: " + missing.map(w => w.file).join(", ") }));
  return out;
}

// ---------------------------------------------------------------- 3. database tables, columns and helper functions
export type TableFact = { exists: boolean; missing: string[]; unreadable?: boolean };
export type FnFact = { exists: boolean; unreadable?: boolean };
const upd = (ns: number[]) => { const u = Array.from(new Set(ns.filter(n => n > 0))).sort((a, b) => a - b); return u.length ? ` (database update${u.length > 1 ? "s" : ""} ${u.join(", ")})` : ""; };
export function evalSchema(tables: Record<string, TableFact>, fns: Record<string, FnFact>): Check[] {
  const help = { label: "Copy details for my web helper" };
  const crit: string[] = [], soft: string[] = [], nums: number[] = [], tech: string[] = []; let unread = 0;
  for (const [t, spec] of Object.entries(TABLES)) {
    const f = tables[t]; if (!f) continue;
    if (f.unreadable) { unread++; continue; }
    if (f.exists && f.missing.length === 0) continue;
    (spec.critical === false ? soft : crit).push(spec.label); nums.push(spec.since);
    tech.push(f.exists ? `${t}: missing columns ${f.missing.join(", ")}` : `${t}: table missing`);
  }
  const out: Check[] = [];
  if (unread && !crit.length && !soft.length) out.push(mk({ id: "db_tables", group: "database", status: "warn", title: "Database is up to date", what: "We could not read part of the database to check it.", why: "The check could not finish.", fix: "Press Check again.", fixHint: { label: "Check again", action: "recheck" } }));
  else if (!crit.length && !soft.length) out.push(mk({ id: "db_tables", group: "database", status: "ok", title: "Database is up to date", what: "Every table and field the dashboard needs is there.", why: "", fix: "" }));
  else out.push(mk({ id: "db_tables", group: "database", status: crit.length ? "fail" : "warn", title: "Database is up to date",
    what: `Some parts of the database are missing: ${[...crit, ...soft].join(", ")}.`,
    why: crit.length ? "Pages that use them will show errors or stay empty." : "Only minor features are affected.",
    fix: `Ask your web helper to run the missing database update${upd(nums)}. It is safe to run again.`, fixHint: help, tech: tech.join("; ") }));

  const fmiss: string[] = [], fn: number[] = [], ft: string[] = []; let fun = 0;
  for (const [n, spec] of Object.entries(FUNCTIONS)) { const f = fns[n]; if (!f) continue; if (f.unreadable) { fun++; continue; } if (!f.exists) { fmiss.push(spec.label); fn.push(spec.since); ft.push(n); } }
  out.push(fmiss.length
    ? mk({ id: "db_functions", group: "database", status: "fail", title: "Database helpers are in place", what: `Some built-in helpers are missing: ${fmiss.join(", ")}.`, why: "Approving posts or managing who can see a website may fail.", fix: `Ask your web helper to run the missing database update${upd(fn)}.`, fixHint: help, tech: "functions missing: " + ft.join(", ") })
    : fun ? mk({ id: "db_functions", group: "database", status: "warn", title: "Database helpers are in place", what: "We could not confirm every built-in helper.", why: "The check could not finish.", fix: "Press Check again.", fixHint: { label: "Check again", action: "recheck" } })
    : mk({ id: "db_functions", group: "database", status: "ok", title: "Database helpers are in place", what: "Every built-in helper the dashboard uses is there.", why: "", fix: "" }));
  return out;
}
export const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache|Could not find the table/i.test(String(e.message || "")) && !/column/i.test(String(e.message || "")));
export const isMissingColumn = (e: any) => !!e && (e.code === "42703" || /column .* does not exist|Could not find the '.*' column/i.test(String(e.message || "")));
export const isMissingFunction = (e: any) => !!e && (e.code === "PGRST202" || e.code === "42883" || /Could not find the function|function .* does not exist/i.test(String(e.message || "")));

// ---------------------------------------------------------------- 4. per-site facts
export type SiteRow = { id: string; domain?: string; type?: string; mode?: string; active?: boolean; wp_base?: string; ftp_protocol?: string; ftp_root?: string | null; blog_path?: string | null; template_url?: string | null; ftp_port?: number | null; secrets_prefix?: string };
const D = (s: SiteRow) => ({ site_id: s.id, domain: s.domain || s.id });
const dom = (s: SiteRow) => s.domain || s.id;

export type ConnFacts = { paused?: boolean; vault: "off" | "ok"; missingKinds: string[]; result?: { ok: boolean; summary: string; fix: string; verified: "full" | "partial" } };
export function evalConnection(s: SiteRow, f: ConnFacts): Check {
  const base = { id: "site_conn", group: "websites" as Group, ...D(s), title: `Connection to ${dom(s)}` };
  if (f.paused) return mk({ ...base, status: "ok", what: "This website is paused on purpose, so it was not tested.", why: "Nothing is published or changed while it is paused.", fix: "" });
  if (f.vault === "off") return mk({ ...base, status: "warn", what: "We cannot test this connection from the dashboard yet.", why: "The key that unlocks saved logins is not set here. The agent checks the logins itself when it runs.", fix: "Optional. Ask your web helper to add the storage key, then test again.", fixHint: { label: "Open Sites", href: "/sites" }, tech: "SEO_VAULT_KEY missing on the dashboard server" });
  if (f.missingKinds.length) return mk({ ...base, status: "fail", what: "The logins for this website are not saved yet.", why: "The agent cannot publish or fix anything here until they are added.", fix: "Open Sites, enter the website logins, and press Test connection.", fixHint: { label: "Open Sites", href: "/sites" }, tech: "missing: " + f.missingKinds.join(", ") });
  const r = f.result; if (!r) return mk({ ...base, status: "warn", what: "The connection test did not finish.", why: "We do not know yet if this website can be reached.", fix: "Press Check again.", fixHint: { label: "Check again", action: "recheck" } });
  if (!r.ok) return mk({ ...base, status: "fail", what: r.summary, why: "The agent cannot publish or fix anything on this website until this works.", fix: r.fix || "Open Sites and test the connection.", fixHint: { label: "Open Sites", href: "/sites" } });
  if (r.verified === "partial") return mk({ ...base, status: "warn", what: r.summary, why: "The server answers, but the login could only be confirmed when the agent next works on the site.", fix: "No action needed unless a post fails to publish.", fixHint: { label: "Open Sites", href: "/sites" } });
  return mk({ ...base, status: "ok", what: r.summary, why: "The agent can work on this website.", fix: "" });
}

export type DataFacts = { uploadsDone: number; uploadsAny: number; lastFailedReason?: string | null; keywordRows: number; planRows: { status: string; day: string | null }[]; todayIso: string };
export function evalCompetitor(s: SiteRow, f: DataFacts): Check {
  const base = { id: "site_competitor", group: "data" as Group, ...D(s), title: `Competitor data for ${dom(s)}` };
  if (f.uploadsDone > 0 || f.keywordRows > 0) return mk({ ...base, status: "ok", what: "Competitor data has been uploaded.", why: "The plan can pick topics from real search numbers.", fix: "" });
  if (f.uploadsAny > 0) return mk({ ...base, status: "fail", what: "Files were uploaded but none could be used." + (f.lastFailedReason ? " " + f.lastFailedReason : ""), why: "No plan can be made without usable data.", fix: "Open Upload data and try again with a different export.", fixHint: { label: "Upload data", href: "/upload" } });
  return mk({ ...base, status: "warn", what: "No competitor data has been uploaded yet.", why: "Without it the plan has nothing real to work from. We never invent numbers.", fix: "Export your competitors' pages or keywords from your SEO tool and upload them.", fixHint: { label: "Upload data", href: "/upload" } });
}
export function evalPlan(s: SiteRow, f: DataFacts): Check {
  const base = { id: "site_plan", group: "data" as Group, ...D(s), title: `Content plan for ${dom(s)}` };
  const live = f.planRows.filter(r => !["skipped", "failed"].includes(r.status));
  const upcoming = live.filter(r => r.day && r.day >= f.todayIso);
  if (upcoming.length) return mk({ ...base, status: "ok", what: `There are ${upcoming.length} planned topic${upcoming.length > 1 ? "s" : ""} from today onward.`, why: "", fix: "" });
  if (live.length) return mk({ ...base, status: "warn", what: "The plan has run out of upcoming topics.", why: "No new posts will be written until there is a new plan.", fix: "Create a new plan.", fixHint: { label: "Create plan", href: "/plan" } });
  const noData = f.uploadsDone === 0 && f.keywordRows === 0;
  return mk({ ...base, status: "warn", what: "There is no content plan yet.", why: "Nothing will be written until a plan exists.", fix: noData ? "Upload competitor data first, then create the plan." : "Create the plan.", fixHint: noData ? { label: "Upload data", href: "/upload" } : { label: "Create plan", href: "/plan" } });
}

export type RunFacts = { rows: { created_at: string; ok: boolean }[] | null; error?: boolean };
export function evalLastRun(f: RunFacts, nowMs = Date.now()): Check {
  const base = { id: "last_run", group: "agent" as Group, title: "Background worker ran recently" };
  if (f.error) return mk({ ...base, status: "warn", what: "We could not read the worker's history.", why: "We cannot tell when it last ran.", fix: "Ask your web helper to check the latest database update was applied.", fixHint: { label: "Copy details for my web helper" }, tech: "agent_runs unreadable (database update 26)" });
  if (!f.rows || !f.rows.length) return mk({ ...base, status: "warn", what: "DATA NOT AVAILABLE: the worker has not recorded any run yet.", why: "Either it has not started or it is not saving its history.", fix: "Press Create plan or wait for the next scheduled run, then check again.", fixHint: { label: "Check again", action: "recheck" } });
  const last = f.rows[0]; const t = Date.parse(last.created_at); const h = (nowMs - t) / 36e5;
  const ago = h < 1 ? "less than an hour ago" : h < 48 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`;
  const recentFails = f.rows.filter(r => !r.ok && nowMs - Date.parse(r.created_at) < 864e5).length;
  if (h > 24 * 7) return mk({ ...base, status: "fail", what: `The worker last ran ${ago}.`, why: "Daily work (checks, drafts, publishing) has stopped.", fix: "Ask your web helper to check the schedule is switched on.", fixHint: { label: "Copy details for my web helper" }, tech: "latest agent_runs row " + last.created_at });
  if (h > 36) return mk({ ...base, status: "warn", what: `The worker last ran ${ago}.`, why: "It normally runs every day.", fix: "Check Needs attention; if it is empty, check again tomorrow.", fixHint: { label: "Needs attention", href: "/status" } });
  if (recentFails) return mk({ ...base, status: "warn", what: `The worker ran ${ago}, but ${recentFails} of its latest steps did not finish.`, why: "Some work may be missing.", fix: "Open Needs attention for the reason and a Retry button.", fixHint: { label: "Needs attention", href: "/status" } });
  return mk({ ...base, status: "ok", what: `The worker last ran ${ago} and finished normally.`, why: "", fix: "" });
}

export type AgentRow = { run_id: string; check_id: string; site_id: string | null; status: string; title: string; what: string | null; why: string | null; fix: string | null; fix_label: string | null; fix_href: string | null; tech: string | null; created_at: string };
export function evalAgentChecks(rows: AgentRow[] | null, state: "ok" | "no_table" | "error", ghUsable: boolean, domainOf: Record<string, string>, nowMs = Date.now()): Check[] {
  const run: FixHint = ghUsable ? { label: "Run the check now", action: "run_agent" } : { label: "Copy details for my web helper" };
  if (state === "no_table") return [mk({ id: "agent_checks", group: "agent", status: "warn", title: "Worker self-check", what: "The place where the worker saves its self-check is not set up.", why: "We cannot show whether the writing assistant and other worker settings are fine.", fix: "Ask your web helper to run database update 36.", fixHint: { label: "Copy details for my web helper" }, tech: "system_checks table missing (schema_v36.sql)" })];
  if (state === "error") return [mk({ id: "agent_checks", group: "agent", status: "warn", title: "Worker self-check", what: "We could not read the worker's self-check.", why: "We cannot tell if its settings are fine.", fix: "Press Check again.", fixHint: { label: "Check again", action: "recheck" } })];
  if (!rows || !rows.length) return [mk({ id: "agent_checks", group: "agent", status: "warn", title: "Worker self-check", what: "The worker has not checked itself yet.", why: "Only the worker can tell if the writing assistant key and other settings are in place.", fix: ghUsable ? "Press Run the check now. Results appear in 1 to 2 minutes." : "Ask your web helper to run it once.", fixHint: run })];
  const out: Check[] = rows.map(r => mk({ id: r.check_id, group: "agent", site_id: r.site_id || undefined, domain: r.site_id ? domainOf[r.site_id] || r.site_id : undefined,
    status: (["ok", "warn", "fail"].includes(r.status) ? r.status : "warn") as Status, title: r.title, what: r.what || "", why: r.why || "", fix: r.fix || "",
    fixHint: r.fix_label || r.fix_href ? { label: r.fix_label || "Open", href: r.fix_href || undefined } : undefined, tech: r.tech || undefined }));
  const age = (nowMs - Date.parse(rows[0].created_at)) / 864e5;
  if (age > 3) out.push(mk({ id: "agent_checks_age", group: "agent", status: "warn", title: "Worker self-check is recent", what: `The worker last checked itself ${Math.round(age)} days ago.`, why: "These results may be out of date.", fix: ghUsable ? "Run it again now." : "Ask your web helper to check the schedule.", fixHint: run }));
  return out;
}


export function summarize(checks: Check[]) {
  const n = { ok: 0, warn: 0, fail: 0 }; for (const c of checks) n[c.status]++;
  const headline = n.fail ? `${n.fail} thing${n.fail > 1 ? "s" : ""} need${n.fail > 1 ? "" : "s"} fixing` : n.warn ? `Working, with ${n.warn} thing${n.warn > 1 ? "s" : ""} to look at` : "Everything is working";
  return { ...n, headline, overall: (n.fail ? "fail" : n.warn ? "warn" : "ok") as Status };
}
const RANK: Record<Status, number> = { fail: 0, warn: 1, ok: 2 };
export const bySeverity = (a: Check, b: Check) => RANK[a.status] - RANK[b.status];

// "Copy details for my web helper": one plain block, technical text already free of secrets (the server scrubs it).
export function helperText(c: Check, when = ""): string {
  return [`Check: ${c.title}${c.domain ? " (" + c.domain + ")" : ""}`, `Result: ${c.status.toUpperCase()}`, `What: ${c.what}`, c.tech ? `Details: ${c.tech}` : "", `To fix: ${c.fix}`, when ? `Checked: ${when}` : ""].filter(Boolean).join("\n");
}

// ---------------------------------------------------------------- "Getting started" steps, from real database facts
export type StepKey = "connect" | "upload" | "plan" | "approve" | "live";
export type StartFacts = { siteExists: boolean; loginsOk: boolean | null; uploads: number; plan: number; approved: number; published: number };
export type StartStep = { key: StepKey; title: string; hint: string; href: string; cta: string; done: boolean };
export function startSteps(f: StartFacts): StartStep[] {
  return [
    { key: "connect", title: "Connect your website", hint: "Add the website and its logins so the agent can work on it.", href: "/sites", cta: "Connect website", done: f.siteExists && f.loginsOk !== false },
    { key: "upload", title: "Upload your data", hint: "Upload a competitor file from your SEO tool.", href: "/upload", cta: "Upload data", done: f.uploads > 0 },
    { key: "plan", title: "Create your plan", hint: "The agent turns your data into topic suggestions.", href: "/plan", cta: "Create plan", done: f.plan > 0 },
    { key: "approve", title: "Approve your first post", hint: "Pick a topic you like. It will be written for you.", href: "/today", cta: "Choose a topic", done: f.approved > 0 },
    { key: "live", title: "Your first post goes live", hint: "Health posts are read by the doctor first, then published.", href: "/posts", cta: "See posts", done: f.published > 0 },
  ];
}
export const currentStep = (steps: StartStep[]) => steps.find(s => !s.done)?.key || null;
