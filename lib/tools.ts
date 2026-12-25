// SERVER ONLY. The one list of things an assistant (the "Ask" page or a connected app such as Claude Code) can do. Used by /api/mcp and /api/chat.
// Rules that hold for every tool, enforced in define() so no single tool can forget them:
//   1. the inputs are checked against the schema, 2. the person must be a member of the website, asked from the database on EVERY call, 3. the answer has a maximum size,
//   4. every problem becomes a plain sentence. The database client has full rights, so every query below also names the site.
// There is no tool that approves, publishes, rejects or deletes anything, or that changes settings, keys or people. Do not add one: a person approves every post, in the dashboard.
import { plainDb } from "@/lib/plainDb";
import { whyParts } from "@/lib/owner";
import { paceOf } from "@/lib/dates";
import { SITE_ID, dispatchWorker } from "@/lib/dispatch";
import { rateLimited } from "@/lib/serverAuth";

export type Ctx = { admin: any; userId: string; /** only these websites (the "Ask" page is about one); membership is still checked */ sites?: string[]; maxChars?: number };
type Prop = { type: "string" | "integer" | "boolean"; description: string; enum?: (string | number)[]; minLength?: number; maxLength?: number; minimum?: number; maximum?: number; pattern?: string };
export type Schema = { type: "object"; properties: Record<string, Prop>; required?: string[]; additionalProperties: false };
export type ToolResult = { ok: true; data: any } | { ok: false; error: string };
export type Tool = { name: string; title: string; description: string; schema: Schema; readOnly: boolean; destructive?: boolean; check: (args: any) => string; run: (ctx: Ctx, args: any) => Promise<ToolResult> };
export class ToolError extends Error {}

const MAX_CHARS = 40_000, PART = 20_000, DAY = 864e5;
const NO_ACCESS = "You do not have access to that website, or it does not exist. Use list_websites to see yours.";
const NOTHING_LIVE = "Nothing goes live by itself: a person reads and approves every post in the dashboard, under My posts.";

// ---------------------------------------------------------------- inputs
/** Checks the small part of JSON Schema used here. Returns a sentence, or "" when everything is fine. */
export function badArgs(s: Schema, a: any): string {
  if (!a || typeof a !== "object" || Array.isArray(a)) return "The inputs must be an object.";
  const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  for (const k of Object.keys(a)) if (!own(s.properties, k)) return `Unknown input "${k.slice(0, 40)}". Allowed: ${Object.keys(s.properties).join(", ") || "none"}.`;
  for (const k of s.required || []) if (!own(a, k)) return `The input "${k}" is missing.`;
  for (const [k, v] of Object.entries(a) as [string, any][]) {
    const p = s.properties[k];
    if (p.type === "string" && typeof v !== "string") return `"${k}" must be text.`;
    if (p.type === "integer" && !Number.isSafeInteger(v)) return `"${k}" must be a whole number.`;
    if (p.type === "boolean" && typeof v !== "boolean") return `"${k}" must be true or false.`;
    if (p.enum && !p.enum.includes(v)) return `"${k}" must be one of: ${p.enum.join(", ")}.`;
    if (p.type === "string" && (v.trim().length < (p.minLength || 0) || v.length > (p.maxLength ?? 200))) return `"${k}" must have ${p.minLength || 0} to ${p.maxLength ?? 200} characters.`;
    if (p.type === "string" && /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)) return `"${k}" contains characters that are not allowed.`;
    if (p.pattern && !new RegExp(p.pattern, "u").test(v)) return `"${k}" does not look right.`;
    if (p.type === "integer" && (v < (p.minimum ?? 0) || v > (p.maximum ?? Number.MAX_SAFE_INTEGER))) return `"${k}" must be between ${p.minimum ?? 0} and ${p.maximum}.`;
  }
  return "";
}
const SITE: Prop = { type: "string", description: "Website id, from list_websites", pattern: SITE_ID.source, maxLength: 64 };
const LIMIT = (d: number, max: number): Prop => ({ type: "integer", description: `How many to return (default ${d})`, minimum: 1, maximum: max });
const obj = (properties: Record<string, Prop>, required: string[] = []): Schema => ({ type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false });

// ---------------------------------------------------------------- outputs
/** Makes an answer fit: the longest list is shortened first, then the longest text. Says so with "shortened". */
export function capSize(data: any, max = MAX_CHARS): any {
  if (JSON.stringify(data)?.length <= max) return data;
  const d: any = { ...JSON.parse(JSON.stringify(data)), shortened: "This answer was too long, so a part was left out. Ask for fewer items." };
  for (let i = 0; i < 200 && JSON.stringify(d).length > max; i++) {
    let best: { set: (v: any) => void; v: any; n: number } | null = null;
    const walk = (o: any) => { for (const k of Object.keys(o)) { const v = o[k]; if (v == null || k === "shortened") continue;
      const n = Array.isArray(v) ? (v.length > 1 ? JSON.stringify(v).length : 0) : typeof v === "string" ? (v.length > 200 ? v.length : 0) : 0;
      if (n && (!best || n > best.n)) best = { set: x => { o[k] = x; }, v, n }; if (typeof v === "object") walk(v); } };
    walk(d); if (!best) break;
    const b = best as { set: (v: any) => void; v: any; n: number }; b.set(b.v.slice(0, Math.floor(b.v.length / 2)));
  }
  return JSON.stringify(d).length <= max ? d : { shortened: "This answer was too long to show. Ask for fewer items." };
}
const must = (r: any) => { if (r.error) throw new ToolError(plainDb(r.error)); return r.data; };
const rows = async (q: PromiseLike<any>): Promise<any[]> => must(await q) || [];
/** The database gives at most 1000 rows a time. The query must have a full ordering. */
async function allRows(q: (from: number, to: number) => PromiseLike<any>, max = 10_000): Promise<any[]> {
  const out: any[] = [];
  for (let f = 0; f < max; f += 1000) { const d = await rows(q(f, f + 999)); out.push(...d); if (d.length < 1000) break; }
  return out;
}
const short = (v: any, n = 300) => { const t = String(v ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const like = (t: string) => t.replace(/\*/g, " ").trim().replace(/[\\%_]/g, "\\$&");   // * is a wildcard for the database API and cannot be escaped there
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const plus = (d: string, n: number) => day(Date.parse(d + "T12:00:00Z") + n * DAY);
export function htmlToText(h: string): string {
  return String(h || "").replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<(h[1-6])[^>]*>/gi, "\n\n## ").replace(/<li[^>]*>/gi, "\n- ").replace(/<(p|div|tr|blockquote|table|ul|ol|section)[^>]*>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ---------------------------------------------------------------- access
async function isMemberNow(ctx: Ctx, site: string): Promise<boolean> {
  if (!ctx.userId || (ctx.sites && !ctx.sites.includes(site))) return false;
  const r = await ctx.admin.from("site_members").select("site_id").eq("user_id", ctx.userId).eq("site_id", site).limit(1);
  return !r.error && r.data?.length === 1;                                       // no clear yes = no
}
type Def = Omit<Tool, "check" | "run"> & { check?: (args: any) => string; run: (ctx: Ctx, args: any) => Promise<any> };
function define(d: Def): Tool {
  const check = (args: any) => badArgs(d.schema, args) || d.check?.(args) || "";
  return { ...d, check, run: async (ctx, args) => {
    try {
      const wrong = check(args); if (wrong) return { ok: false, error: wrong };
      if (!ctx?.admin || !ctx.userId) return { ok: false, error: "Please sign in again." };
      if (d.schema.properties.site && !(await isMemberNow(ctx, args.site))) return { ok: false, error: NO_ACCESS };
      return { ok: true, data: capSize(await d.run(ctx, args), Math.min(ctx.maxChars || MAX_CHARS, MAX_CHARS)) };
    } catch (e: any) { return { ok: false, error: e instanceof ToolError ? e.message : "That did not work. Please try again in a minute." }; }
  } };
}

// ---------------------------------------------------------------- the tools
const POST_STATUS: Record<string, string> = { draft: "waiting for a person to read", needs_changes: "needs changes", approved: "approved, goes live on its day", published: "live", rejected: "rejected", failed: "could not be published" };
const TOPIC_STATUS = ["suggested", "approved", "drafting", "in_review", "scheduled", "published", "skipped", "changed", "failed"];
const issuesOf = (p: any) => (Array.isArray(p.issues) ? p.issues : []).slice(0, 12).map((i: any) => short(typeof i === "string" ? i : JSON.stringify(i), 300));

type Sum = { clicks: number; impressions: number; pos: number };
const add = (s: Sum, r: any) => { const i = +r.impressions || 0; s.clicks += +r.clicks || 0; s.impressions += i; s.pos += (+r.position || 0) * i; };
const zero = (): Sum => ({ clicks: 0, impressions: 0, pos: 0 });
const shown = (s: Sum) => ({ clicks: s.clicks, impressions: s.impressions, ctr_percent: s.impressions ? round(100 * s.clicks / s.impressions, 2) : null, average_position: s.impressions ? round(s.pos / s.impressions) : null });

const READ: Tool[] = [
  define({ name: "list_websites", title: "List my websites", readOnly: true, description: "The websites this person may work on, with their ids. Call this first: the other tools need the id.", schema: obj({}),
    run: async ctx => {
      const mine = await rows(ctx.admin.from("site_members").select("site_id,role").eq("user_id", ctx.userId).limit(200)), role = new Map(mine.map(m => [String(m.site_id), m.role]));
      const ids = [...role.keys()].filter(i => !ctx.sites || ctx.sites.includes(i)); if (!ids.length) return { websites: [], note: "This person has no website yet." };
      const s = await rows(ctx.admin.from("sites").select("id,domain,type,mode,active").in("id", ids).order("id"));
      return { websites: s.map(x => ({ id: x.id, domain: x.domain, type: x.type, your_role: role.get(String(x.id)), paused: x.mode === "paused" || x.active === false })) };
    } }),
  define({ name: "list_posts", title: "List posts", readOnly: true, description: "Posts of a website, newest first, with their stage. draft = written and waiting for a person to read and approve.",
    schema: obj({ site: SITE, status: { type: "string", description: "Only this stage (default all)", enum: [...Object.keys(POST_STATUS), "all"] }, limit: LIMIT(20, 50) }, ["site"]),
    run: async (ctx, a) => {
      let q = ctx.admin.from("content_posts").select("id,title,status,language,words,publish_on,published_at,publish_url,edited_at,created_at", { count: "exact" }).eq("site_id", a.site);
      if (a.status && a.status !== "all") q = q.eq("status", a.status);
      const r = await q.order("id", { ascending: false }).limit(a.limit || 20), d = must(r) || [];
      return { total: r.count ?? d.length, posts: d.map((p: any) => ({ id: p.id, title: short(p.title, 200), status: p.status, means: POST_STATUS[p.status] || p.status, language: p.language || "English", words: p.words, goes_live_on: p.publish_on || undefined, live_since: p.published_at || undefined, url: p.publish_url || undefined, written: p.created_at, edited: p.edited_at || undefined })) };
    } }),
  define({ name: "get_post", title: "Read a post", readOnly: true, description: "One post: text, language, meta title and description, and what the quality check said. Long posts come in parts; use format html before edit_post, and read every part first.",
    schema: obj({ site: SITE, post_id: { type: "integer", description: "Post id, from list_posts", minimum: 1 }, format: { type: "string", description: "text (default) or html", enum: ["text", "html"] }, part: { type: "integer", description: "Part of a long post (default 1)", minimum: 1, maximum: 100 } }, ["site", "post_id"]),
    run: async (ctx, a) => {
      const p = must(await ctx.admin.from("content_posts").select("id,title,status,language,words,meta_title,meta_description,html,issues,publish_on,publish_url,doctor_confirmed").eq("site_id", a.site).eq("id", a.post_id).maybeSingle());
      if (!p) throw new ToolError("There is no such post on this website.");
      const size = Math.min(PART, Math.floor((ctx.maxChars || MAX_CHARS) / 2)), body = a.format === "html" ? String(p.html || "") : htmlToText(p.html), parts = Math.max(1, Math.ceil(body.length / size)), n = a.part || 1;
      if (n > parts) throw new ToolError(`This post has only ${parts} ${parts === 1 ? "part" : "parts"}.`);
      return { id: p.id, title: p.title, status: p.status, means: POST_STATUS[p.status] || p.status, language: p.language || "English", words: p.words, meta_title: p.meta_title, meta_description: p.meta_description, goes_live_on: p.publish_on || undefined, url: p.publish_url || undefined,
        doctor_has_read_it: p.doctor_confirmed === true, quality_notes: issuesOf(p), part: n, parts, format: a.format || "text", text: body.slice((n - 1) * size, n * size) };
    } }),
  define({ name: "list_topics", title: "List topic ideas", readOnly: true, description: "Topics from the website's own content plan, best first. suggested (default) = ideas nobody has decided on yet; use these when asked what to write about.",
    schema: obj({ site: SITE, status: { type: "string", description: "Stage of the topic (default suggested)", enum: TOPIC_STATUS }, limit: LIMIT(15, 50) }, ["site"]),
    run: async (ctx, a) => {
      const r = await ctx.admin.from("content_plan").select("id,title,primary_keyword,post_type,score,volume,difficulty,why,status,reason,publish_date", { count: "exact" }).eq("site_id", a.site).eq("status", a.status || "suggested").order("score", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).limit(a.limit || 15);
      const d = must(r) || [];
      return { total: r.count ?? d.length, topics: d.map((t: any) => ({ topic_id: t.id, title: short(t.title, 200), keyword: t.primary_keyword, type: t.post_type || undefined, monthly_searches: t.volume ?? undefined, difficulty: t.difficulty ?? undefined, why: short(whyParts(t.why).reason, 300) || undefined, status: t.status, planned_for: t.publish_date || undefined })),
        ...(d.length ? {} : { note: "No topics in this stage. New ones come from “Prepare my posts” or from competitor files the person uploads." }) };
    } }),
  define({ name: "search_performance", title: "Google search numbers", readOnly: true, description: "Clicks, impressions, click rate and average position from Google Search Console for the last 7, 28 or 90 days with data, compared with the same number of days before, plus the top pages. Lower position is better.",
    schema: obj({ site: SITE, days: { type: "integer", description: "7, 28 (default) or 90", enum: [7, 28, 90] }, pages: LIMIT(10, 20) }, ["site"]),
    run: async (ctx, a) => {
      const n = a.days || 28, t = (tab: string, c: string) => ctx.admin.from(tab).select(c).eq("site_id", a.site);
      const last = (await rows(t("gsc_daily", "date").order("date", { ascending: false }).limit(1)))[0]?.date;
      if (!last) return { data: false, note: "There are no Search Console numbers for this website yet." };
      const end = String(last).slice(0, 10), start = plus(end, 1 - n), pStart = plus(start, -n);
      const daily = await allRows((f, to) => t("gsc_by_day", "date,device,clicks,impressions,position").gte("date", pStart).lte("date", end).order("date").order("device").range(f, to));
      const now = zero(), before = zero(), dn = new Set<string>(), db = new Set<string>();
      daily.forEach(r => { const cur = String(r.date) >= start; add(cur ? now : before, r); (cur ? dn : db).add(String(r.date)); });
      // Which pages: from the busiest rows. Their numbers are then read completely, so they are exact.
      const busy = await allRows((f, to) => t("gsc_daily", "page,clicks,impressions").gte("date", start).lte("date", end).order("clicks", { ascending: false }).order("impressions", { ascending: false }).order("date").order("page").order("device").range(f, to), 10_000);
      const m = new Map<string, [number, number]>(); busy.forEach(r => { const x = m.get(r.page) || [0, 0]; x[0] += +r.clicks || 0; x[1] += +r.impressions || 0; m.set(r.page, x); });
      const top = [...m.entries()].sort((x, y) => y[1][0] - x[1][0] || y[1][1] - x[1][1]).slice(0, a.pages || 10).map(x => x[0]), per = new Map(top.map(p => [p, [zero(), zero()]]));
      if (top.length) (await allRows((f, to) => t("gsc_daily", "date,page,device,clicks,impressions,position").in("page", top).gte("date", pStart).lte("date", end).order("date").order("page").order("device").range(f, to), 15_000))
        .forEach(r => { const x = per.get(r.page); if (x) add(x[String(r.date) >= start ? 0 : 1], r); });
      const change = (x: number, y: number) => (db.size && y ? round(100 * (x - y) / y) : null), old = Math.floor((Date.now() - Date.parse(end)) / DAY);
      return { period: { from: start, to: end, days: n, days_with_data: dn.size }, compared_with: { from: pStart, to: plus(start, -1), days_with_data: db.size }, now: shown(now), before: db.size ? shown(before) : null,
        change_percent: { clicks: change(now.clicks, before.clicks), impressions: change(now.impressions, before.impressions) },
        top_pages: top.map(p => { const [c, b] = per.get(p)!; return { page: p, ...shown(c), clicks_before: db.size ? b.clicks : null, position_before: b.impressions ? round(b.pos / b.impressions) : null }; }),
        notes: [old > 7 ? `The newest numbers are ${old} days old, so the connection to Search Console may have stopped.` : "Google delivers these numbers about 2 to 3 days late.", ...(db.size < n * 0.8 || dn.size < n * 0.8 ? ["Some days have no data, so the comparison is not complete."] : [])] };
    } }),
  define({ name: "keyword_rankings", title: "Positions of tracked keywords", readOnly: true, description: "Average Google position of the keywords the person tracks, desktop and mobile: the last 3 days with data against the 7 before. Lower is better.",
    schema: obj({ site: SITE, limit: LIMIT(30, 50) }, ["site"]),
    run: async (ctx, a) => {
      const k = await rows(ctx.admin.from("tracked_keywords").select("keyword,page_url,priority").eq("site_id", a.site).eq("active", true).order("priority", { ascending: false }).order("keyword").limit(a.limit || 30));
      if (!k.length) return { keywords: [], note: "No keywords are tracked for this website yet. They can be added under Results, Keyword positions." };
      const words = [...new Set(k.map(x => x.keyword))], since = day(Date.now() - 45 * DAY);
      const r = await allRows((f, to) => ctx.admin.from("rank_daily").select("keyword,day,device,position").eq("site_id", a.site).in("keyword", words).gte("day", since).order("day").order("keyword").order("device").range(f, to));
      const avg = (l: any[]) => (l.length ? round(l.reduce((s, x) => s + +x.position, 0) / l.length) : null);
      return { keywords: k.map(x => ({ keyword: x.keyword, page: x.page_url || undefined, urgent: x.priority === "urgent" || undefined, ...Object.fromEntries(["desktop", "mobile"].map(d => {
        const l = r.filter(y => y.keyword === x.keyword && String(y.device).toLowerCase() === d && y.position != null), now = avg(l.slice(-3)), was = avg(l.slice(-10, -3));
        return [d, now == null ? null : { position: now, before: was, last_day: l[l.length - 1].day }]; })) })), note: "null = Google did not show the website for this keyword in the last 45 days, or no data was collected." };
    } }),
  define({ name: "list_problems", title: "What needs attention", readOnly: true, description: "Tasks of the SEO agent that did not finish, with the reason and what to do, and tasks that are only waiting.", schema: obj({ site: SITE }, ["site"]),
    run: async (ctx, a) => {
      const r = await rows(ctx.admin.from("task_status").select("id,task,label,state,reason_plain,fix_hint,created_at").eq("site_id", a.site).order("id", { ascending: false }).limit(1000)), seen = new Set<string>();
      const latest = r.filter(x => !seen.has(x.task) && seen.add(x.task)), age = (x: any) => (Date.now() - +new Date(x.created_at)) / DAY;   // same limits as the Problems page
      const show = (x: any) => ({ what: short(x.label || "A task did not finish", 200), why: short(x.reason_plain), what_to_do: short(x.fix_hint) || undefined, since: x.created_at });
      const bad = latest.filter(x => x.state === "failed" && age(x) <= 30), wait = latest.filter(x => x.state === "waiting" && age(x) <= 3);
      return { needs_attention: bad.slice(0, 20).map(show), only_waiting: wait.slice(0, 20).map(show), where: "The Problems page has a “Try again” button for these." };
    } }),
  define({ name: "website_health", title: "Technical health", readOnly: true, description: "Open technical SEO problems by kind (worst first), open findings on old pages, and what the last page audit counted.", schema: obj({ site: SITE }, ["site"]),
    run: async (ctx, a) => {
      const part = async (f: () => Promise<any>) => { try { return await f(); } catch (e) { return { not_available: e instanceof ToolError ? e.message : "This part could not be read." }; } };
      const group = (l: any[], url: string) => { const m = new Map<string, any[]>(); l.forEach(x => { const k = String(x.issue || x.kind || "Other"); m.set(k, [...(m.get(k) || []), x]); }); return [...m.entries()].map(([k, v]) => ({ k, v, urls: v.slice(0, 3).map(x => x[url]).filter(Boolean) })); };
      const SEV = ["Critical", "High", "Medium", "Low"], rank = (s: any) => { const i = SEV.indexOf(s); return i < 0 ? 9 : i; };
      const [tech, old, audit] = await Promise.all([
        part(async () => { const l = await allRows((f, t) => ctx.admin.from("tech_issues").select("*").eq("site_id", a.site).eq("status", "open").order("id").range(f, t), 5000);
          return { open: l.length, by_severity: Object.fromEntries(SEV.map(s => [s, l.filter(x => x.severity === s).length])), checked: l.reduce((t, x) => (String(x.found_at || "") > t ? String(x.found_at) : t), "") || undefined,
            problems: group(l, "url").map(g => ({ problem: g.k, severity: g.v.map(x => x.severity).sort((x, y) => rank(x) - rank(y))[0], pages: g.v.length, why: short(g.v[0].why) || undefined, fix: short(g.v[0].fix) || undefined, examples: g.urls })).sort((x, y) => rank(x.severity) - rank(y.severity) || y.pages - x.pages).slice(0, 15) }; }),
        part(async () => { const l = await allRows((f, t) => ctx.admin.from("onpage_findings").select("*").eq("site_id", a.site).eq("status", "open").order("id").range(f, t), 2000);
          return { open: l.length, findings: group(l, "page").map(g => ({ finding: g.k, pages: g.v.length, detail: short(typeof g.v[0].detail === "string" ? g.v[0].detail : "") || undefined, examples: g.urls })).sort((x, y) => y.pages - x.pages).slice(0, 10) }; }),
        part(async () => { const l = await allRows((f, t) => ctx.admin.from("page_audits_latest").select("page,audited_at,h1,words,images,images_no_alt").eq("site_id", a.site).order("page").range(f, t), 3000);
          return { pages_checked: l.length, last_check: l.reduce((t, x) => (String(x.audited_at || "") > t ? String(x.audited_at) : t), "") || undefined, pages_without_exactly_one_main_heading: l.filter(x => x.h1 != null && x.h1 !== 1).length, pictures: l.reduce((s, x) => s + (x.images || 0), 0), pictures_without_description: l.reduce((s, x) => s + (x.images_no_alt || 0), 0) }; })]);
      return { technical: tech, old_pages: old, page_audit: audit, note: "Zero can also mean that this check has not run yet; look at the dates." };
    } }),
  define({ name: "competitor_keywords", title: "Keywords of competitors", readOnly: true, description: "Keywords competitors rank for, from the files the person uploaded, most searched first. For research only: never put a competitor's name in an article.",
    schema: obj({ site: SITE, contains: { type: "string", description: "Only keywords that contain this text", minLength: 2, maxLength: 60 }, limit: LIMIT(30, 50) }, ["site"]),
    run: async (ctx, a) => {
      let q = ctx.admin.from("competitor_keywords").select("keyword,competitor,volume,difficulty,kd,position,url", { count: "exact" }).eq("site_id", a.site);
      if (a.contains && like(a.contains)) q = q.ilike("keyword", `%${like(a.contains)}%`);
      const r = await q.order("volume", { ascending: false, nullsFirst: false }).order("id").limit(a.limit || 30), d = must(r) || [];
      return { total: r.count ?? d.length, keywords: d.map((x: any) => ({ keyword: short(x.keyword, 150), competitor: x.competitor, monthly_searches: x.volume ?? null, difficulty: x.difficulty ?? x.kd ?? null, their_position: x.position ?? null, their_page: short(x.url, 300) || undefined })),
        ...(d.length ? {} : { note: a.contains ? "No uploaded keyword contains this text." : "No competitor files have been uploaded for this website yet." }) };
    } }),
  define({ name: "latest_report", title: "Newest report", readOnly: true, description: "The newest weekly or monthly SEO report that was already made: summary, numbers, alerts and next steps.",
    schema: obj({ site: SITE, period: { type: "string", description: "week or month (default: the newest of both)", enum: ["week", "month"] } }, ["site"]),
    run: async (ctx, a) => {
      let q = ctx.admin.from("reports").select("*").eq("site_id", a.site); if (a.period) q = q.eq("period", a.period);
      const r = (await rows(q.order("period_end", { ascending: false }).order("id", { ascending: false }).limit(1)))[0];
      if (!r) return { report: null, note: "No report has been made for this website yet." };
      const j = r.json && typeof r.json === "object" ? r.json : null, list = (v: any) => (Array.isArray(v) ? v : []);
      return { period: r.period, from: r.period_start, to: r.period_end, ...(j ? { summary: short(j.summary, 1500), compared_with: j.compared_with, confidence: j.confidence, numbers: list(j.table).slice(0, 15), alerts: list(j.alerts).slice(0, 10).map((x: any) => ({ severity: x?.severity, title: short(x?.title) })), next_steps: list(j.actions).slice(0, 8).map((x: any) => short(x, 400)) } : { text: String(r.markdown || "").slice(0, 12_000) }) };
    } }),
  define({ name: "autoblog_status", title: "Autoblog status", readOnly: true, description: "Whether the autoblog (posts prepared by themselves on chosen days) is on, its days and topic source, and how many posts wait to be read. Settings can only be changed in the dashboard.", schema: obj({ site: SITE }, ["site"]),
    run: async (ctx, a) => {
      const s = must(await ctx.admin.from("site_settings_owner").select("autoblog,autoblog_last").eq("site_id", a.site).maybeSingle()), c = s?.autoblog && typeof s.autoblog === "object" ? s.autoblog : {};
      const w = await ctx.admin.from("content_posts").select("id", { count: "exact" }).eq("site_id", a.site).in("status", ["draft", "needs_changes"]).limit(1); must(w);
      const last = (await rows(ctx.admin.from("task_status").select("state,reason_plain,created_at").eq("site_id", a.site).eq("task", "autoblog").order("id", { ascending: false }).limit(1)))[0];
      const D = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
      return { on: c.on === true, days: (Array.isArray(c.days) ? c.days : []).map((x: any) => D[+x]).filter(Boolean), posts_per_day: c.count ?? null, topics_from: c.source || null, language: c.language || "English", tone: c.tone || undefined, keywords_in_list: Array.isArray(c.keywords) ? c.keywords.length : 0,
        last_ran_on: s?.autoblog_last || null, last_result: last ? { state: last.state, reason: short(last.reason_plain) || undefined, at: last.created_at } : null, posts_waiting_to_be_read: w.count ?? null, note: NOTHING_LIVE };
    } }),
];

// ---------------------------------------------------------------- tools that start or change something
async function mustBeActive(ctx: Ctx, site: string) {
  const s = must(await ctx.admin.from("sites").select("mode,active").eq("id", site).maybeSingle());
  if (!s) throw new ToolError(NO_ACCESS);
  if (s.mode === "paused" || s.active === false) throw new ToolError("This website is paused, so nothing is written. A person can change that in the dashboard, under More, All projects.");
}
const made = new Map<string, number>();   // website -> when "prepare" was last started here (per server; the database row above it covers the rest)
const LATER = "The writer could not be started just now. Nothing is lost: it is written by itself at the next scheduled run, every day at 09:30 IST.";

const WRITE: Tool[] = [
  define({ name: "write_article", title: "Write an article", readOnly: false,
    description: `Starts writing one article, from a topic of the plan (topic_id) or a new title. It takes about 2 to 5 minutes. ${NOTHING_LIVE} Never promise rankings or results in the title.`,
    schema: obj({ site: SITE, topic_id: { type: "integer", description: "A topic from list_topics (instead of title)", minimum: 1 }, title: { type: "string", description: "Title of a new topic (instead of topic_id)", minLength: 5, maxLength: 200 }, keyword: { type: "string", description: "Main keyword (default: the title)", minLength: 2, maxLength: 120 },
      language: { type: "string", description: "Language of the article (default English)", minLength: 2, maxLength: 40 }, tone: { type: "string", description: "For example friendly", maxLength: 80 }, word_count: { type: "integer", description: "Length in words (default 1200)", minimum: 500, maximum: 3000 },
      notes: { type: "string", description: "Wishes for the writer", maxLength: 2000 }, source_url: { type: "string", description: "Public web page with facts to use", maxLength: 500, pattern: "^https?://[^\\s]+$" } }, ["site"]),
    check: a => (!a.topic_id === !a.title ? "Give either topic_id or title." : a.topic_id && a.keyword ? "A topic from the plan already has its keyword. Leave keyword out." : a.language && !/^[\p{L}\p{M} ()'-]+$/u.test(a.language) ? "Write the language as one name, for example Hindi." : ""),
    run: async (ctx, a) => {
      const db = ctx.admin, clean = (t: any) => String(t || "").trim().replace(/\s+/g, " "); await mustBeActive(ctx, a.site);
      const line = await rows(db.from("content_ideas").select("id").eq("site_id", a.site).in("status", ["approved", "drafting"]).limit(10));
      if (line.length >= 10) throw new ToolError("10 articles are already waiting to be written. Wait until some are finished.");
      if (rateLimited("tool-write:" + ctx.userId, 15, 3600_000)) throw new ToolError("Many articles were started in the last hour. Please wait a little.");
      let plan = a.topic_id as number, title = clean(a.title), keyword = clean(a.keyword || a.title).toLowerCase().slice(0, 200), mine = false;
      if (plan) {
        const t = must(await db.from("content_plan").select("title,primary_keyword,status").eq("site_id", a.site).eq("id", plan).maybeSingle());
        if (!t) throw new ToolError("There is no such topic on this website.");
        if (!["suggested", "changed"].includes(t.status)) throw new ToolError("This topic has already moved on. Use list_topics to see the open ones.");
        title = t.title; keyword = t.primary_keyword;
      }
      const same = (await rows(db.from("content_ideas").select("id,status,primary_keyword").eq("site_id", a.site).ilike("primary_keyword", like(keyword)).order("id").limit(20))).filter(i => String(i.primary_keyword).toLowerCase() === keyword.toLowerCase())[0];
      if (same && ["approved", "drafting"].includes(same.status)) throw new ToolError(`An article for “${keyword}” is already being written.`);
      if (same?.status === "published" || (same?.status === "drafted" && (await rows(db.from("content_posts").select("id").eq("site_id", a.site).eq("idea_id", same.id).neq("status", "rejected").limit(1))).length))
        throw new ToolError(`There is already a post for “${keyword}”, so a second one is not written. Choose another keyword.`);
      if (!plan) {
        const today = day(Date.now() + 5.5 * 3600_000), monday = plus(today, -((new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7)), why = "You asked your assistant for this topic.";
        const ins = await db.from("content_plan").insert({ site_id: a.site, week_start: monday, publish_date: today, title, primary_keyword: keyword, post_type: "blog", why: { text: why, reason: why }, status: "suggested" }).select("id");
        if (ins.error?.code === "23505") {
          const t = (await rows(db.from("content_plan").select("id,primary_keyword,status").eq("site_id", a.site).ilike("primary_keyword", like(keyword)).in("status", ["suggested", "changed"]).limit(5)))[0];
          throw new ToolError(t ? `This topic is already in the plan. Use topic_id ${t.id} to write it.` : "This topic is already on its way.");
        }
        plan = must(ins)[0].id; mine = true;
      }
      // Approves the TOPIC only (the text still has to be read and approved by a person). The database refuses titles with claims and the website's own forbidden words.
      const ok = await db.rpc("approve_content_plan_item", { p_id: plan });
      if (ok.error) { if (mine) await db.from("content_plan").delete().eq("id", plan).eq("site_id", a.site).eq("status", "suggested"); must(ok); }   // refused: leave nothing of ours behind
      const idea = Number(ok.data), options: Record<string, string> = {};
      for (const k of ["language", "tone", "notes", "source_url"]) if (clean(a[k])) options[k] = String(a[k]).trim();
      const u = await db.from("content_ideas").update({ options, ...(a.word_count ? { word_count: a.word_count } : {}) }).eq("id", idea).eq("site_id", a.site).eq("status", "approved").select("id");
      if (u.error || !u.data?.length) {   // without its options it could be written in the wrong language: take our own request back
        await db.from("content_ideas").update({ status: "rejected" }).eq("id", idea).eq("site_id", a.site).eq("status", "approved");
        throw new ToolError(u.error ? plainDb(u.error) : "This topic is already being written.");
      }
      const s = await dispatchWorker("write", a.site);
      return { started: s.ok, title, topic_id: plan, message: s.ok === true ? `“${title}” is being written, usually 2 to 5 minutes. ${NOTHING_LIVE}` : `The topic is saved. ${LATER} (code: ${s.code}) ${NOTHING_LIVE}` };
    } }),
  define({ name: "prepare_posts", title: "Prepare my posts", readOnly: false, description: `Starts “Prepare my posts”: chooses the best topics and writes them, as many as the person set in the dashboard. ${NOTHING_LIVE}`, schema: obj({ site: SITE }, ["site"]),
    run: async (ctx, a) => {
      await mustBeActive(ctx, a.site);
      const last = (await rows(ctx.admin.from("task_status").select("state,reason_code,created_at").eq("site_id", a.site).eq("task", "content_make").order("id", { ascending: false }).limit(1)))[0];
      if (last && last.state === "waiting" && last.reason_code === "PREPARING" && Date.now() - +new Date(last.created_at) < 40 * 60_000) throw new ToolError("Posts are already being prepared for this website. Look at My posts in a few minutes.");
      if (Date.now() - (made.get(a.site) || 0) < 300_000) throw new ToolError("Preparing was started a few minutes ago. Look at My posts before starting it again.");
      const own = must(await ctx.admin.from("site_settings_owner").select("*").eq("site_id", a.site).maybeSingle()), s = await dispatchWorker("make", a.site);
      if (s.ok === false) throw new ToolError(`No posts are being prepared: ${s.error}`);
      made.set(a.site, Date.now());
      return { started: true, up_to: paceOf(own, null).prepare, message: `Started. The first post is usually ready in about 5 minutes. ${NOTHING_LIVE}` };
    } }),
  define({ name: "edit_post", title: "Change the text of a post", readOnly: false, destructive: true,
    description: "Saves a new version of a post's title, meta title, meta description or text (html). The old text is replaced. The post then waits for a person to read and approve it again, also when it was approved before. A post that is live stays live unchanged until then. Read all parts with get_post (format html) first and send the complete text.",
    schema: obj({ site: SITE, post_id: { type: "integer", description: "Post id, from list_posts", minimum: 1 }, title: { type: "string", description: "New title", minLength: 3, maxLength: 300 }, meta_title: { type: "string", description: "New meta title", maxLength: 300 }, meta_description: { type: "string", description: "New meta description", maxLength: 600 },
      html: { type: "string", description: "The complete new text as HTML, without scripts or forms", minLength: 50, maxLength: 400_000 }, much_shorter: { type: "boolean", description: "Set to true only when the person wants the text to become much shorter" } }, ["site", "post_id"]),
    check: a => (["title", "meta_title", "meta_description", "html"].some(k => a[k] !== undefined) ? "" : "Say what to change: title, meta_title, meta_description or html."),
    run: async (ctx, a) => {
      const p = must(await ctx.admin.from("content_posts").select("id,title,meta_title,meta_description,html").eq("site_id", a.site).eq("id", a.post_id).maybeSingle());
      if (!p) throw new ToolError("There is no such post on this website.");
      if (a.html !== undefined && !a.much_shorter && htmlToText(a.html).length < htmlToText(p.html).length / 2) throw new ToolError("The new text is less than half as long as the old one, so nothing was saved. Send the complete text, or set much_shorter if the person really wants that.");
      must(await ctx.admin.rpc("save_post_edit", { p_id: p.id, p_title: a.title ?? p.title, p_meta_title: a.meta_title ?? p.meta_title, p_meta_description: a.meta_description ?? p.meta_description, p_html: a.html ?? p.html }));
      return { saved: true, post_id: p.id, status: "draft", message: "Saved. A person must read and approve this post in the dashboard before the new text goes live." };
    } }),
];
export const TOOLS: Tool[] = [...READ, ...WRITE];
export const findTool = (name: unknown): Tool | undefined => TOOLS.find(t => t.name === name);
