// The one place where a post moves forward: prepared (topic chosen and written) -> approved with a day -> live. Every button on every page calls these functions, nothing else does.
import { runContent, supabase } from "@/lib/supabase";
import { LATEST_SQL, plainDb, rawDb } from "@/lib/plainDb";
import { DayPlan, Pace, isUpdate, longDay } from "@/lib/dates";
import { PlanItem, isoDay, mondayOf } from "@/lib/owner";

export type Result = { ok: boolean; kind: "ok" | "warn" | "bad"; message: string; raw?: string; undo?: { label: string; run: () => Promise<Result> } };
type Step = "make" | "contentplan" | "write" | "publish";
const ok = (message: string, undo?: Result["undo"]): Result => ({ ok: true, kind: "ok", message, undo });
const bad = (e: any, what: string, message?: string): Result => ({ ok: false, kind: "bad", message: message || plainDb(e), raw: `${what}: ${rawDb(e)}` });
const now = () => new Date().toISOString();

// ---------------------------------------------------------------- starting the worker
// What this browser started, with the newest row numbers at that moment. "Is it finished?" compares row numbers, so a wrong clock on the computer does not matter.
export type Run = { step: Step; at: number; planId: number; statusId: number };
const KEY = "sab_runs";
const readAll = (): Record<string, Run> => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; } };
const writeAll = (r: Record<string, Run>) => { try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* private mode: the page still works, it just forgets */ } };
export const getRun = (site: string, step: Step): Run | null => readAll()[`${site}|${step}`] || null;
export const clearRun = (site: string, step: Step) => { const a = readAll(); delete a[`${site}|${step}`]; writeAll(a); };
async function newestId(table: string, site: string) { const r = await supabase.from(table).select("id").eq("site_id", site).order("id", { ascending: false }).limit(1); return r.error ? 0 : Number(r.data?.[0]?.id || 0); }

async function start(step: Step, site: string) {
  const [planId, statusId] = await Promise.all([newestId("content_plan", site), newestId("task_status", site)]);
  const r = await runContent(step, site);
  if (r.ok) { const a = readAll(); a[`${site}|${step}`] = { step, at: Date.now(), planId, statusId }; writeAll(a); }
  return r;
}
type Started = Awaited<ReturnType<typeof start>>;
// The decision is saved but the worker did not start: say exactly that, with the code.
const savedNotStarted = (r: Started, saved: string, worker: string, schedule: string): Result =>
  ({ ok: true, kind: "warn", message: `${saved} The ${worker} could not be started just now (code: ${r.code}). Nothing is lost: ${schedule}`, raw: r.detail || r.message });
const WRITE_LATER = "it will be written by itself at the next scheduled run, every day at 09:30 IST.";
const PUBLISH_LATER = "it will go live by itself at the next scheduled run, 19:30 IST or hourly from 9 to 21 IST.";

// "Prepare my posts": the numbers are saved first, because the worker reads them from the database.
export async function prepare(site: string, pace: Pace): Promise<Result> {
  const s = await savePace(site, pace); return s.ok ? startMake(site) : s;
}
export async function startMake(site: string): Promise<Result> {
  const r = await start("make", site);
  return r.ok ? ok("Started. The best topics are chosen and written now. The first post is usually ready in about 5 minutes.")
    : { ok: false, kind: "bad", message: `Your numbers are saved, but no posts are being prepared: ${r.message}${r.message.includes(r.code) ? "" : ` (code: ${r.code})`}`, raw: r.detail };
}
export async function savePace(site: string, p: Pace): Promise<Result> {
  const r = await supabase.from("site_settings_owner").upsert({ site_id: site, prepare_count: p.prepare, max_posts_per_week: p.week, posts_per_day_cap: p.day, updated_at: now() }, { onConflict: "site_id" });
  return r.error ? bad(r.error, "site_settings_owner upsert") : ok("Saved.");
}
export async function startPlan(site: string): Promise<Result> {
  const r = await start("contentplan", site);
  return r.ok ? ok("Started. New topics appear here in about 2 to 5 minutes.") : { ok: false, kind: "bad", message: `${r.message} Your current topics are unchanged.`, raw: r.detail };
}
export async function startWrite(site: string): Promise<Result> {
  const r = await start("write", site);
  return r.ok ? ok("Started. The post is usually ready to read in 2 to 5 minutes.") : savedNotStarted(r, "Your topics are still approved.", "writer", WRITE_LATER);
}
export async function startPublish(site: string): Promise<Result> {
  const r = await start("publish", site);
  return r.ok ? ok("Started. Publishing usually takes 2 to 5 minutes.") : savedNotStarted(r, "Your approved posts are still saved.", "publisher", PUBLISH_LATER);
}

// ---------------------------------------------------------------- topics
// One click: approve the topic AND start the writer. It can be stopped until the writer picks it up.
export async function writeTopic(it: { id: number; title: string; site_id: string }): Promise<Result> {
  const r = await supabase.rpc("approve_content_plan_item", { p_id: it.id });
  if (r.error) return bad(r.error, "approve_content_plan_item");
  const idea = Number(r.data), i = await supabase.from("content_ideas").select("status").eq("id", idea).maybeSingle();
  if (i.data?.status === "drafted" || i.data?.status === "published")
    return { ok: false, kind: "warn", message: `There is already a post for “${it.title}”, so a second one will not be written. Look under “Ready for you to read” or “On the way and live”.` };
  if (i.data?.status === "drafting") return ok(`“${it.title}” is already being written.`);
  if (i.data && i.data.status !== "approved") { const u = await reapprove(idea); if (u) return u; }   // it was stopped earlier
  const s = await start("write", it.site_id); const undo = { label: "Stop", run: () => stopWriting(idea, it.title) };
  return s.ok ? ok(`Approved. “${it.title}” is being written, usually 2 to 5 minutes.`, undo) : { ...savedNotStarted(s, "Saved.", "writer", WRITE_LATER), undo };
}
async function reapprove(idea: number): Promise<Result | null> {
  const u = await supabase.from("content_ideas").update({ status: "approved", attempts: 0, error: null, decided_at: now() }).eq("id", idea).select("id");
  return u.error ? bad(u.error, "content_ideas update") : u.data?.length ? null : bad("no row changed", "content_ideas update", "That topic could not be changed. Refresh the page and try again.");
}
export async function retryWriting(idea: number, site: string): Promise<Result> { return (await reapprove(idea)) || startWrite(site); }

// Works only while the topic still waits for the writer; the answer is checked, never assumed.
export async function stopWriting(idea: number, title: string): Promise<Result> {
  const r = await supabase.from("content_ideas").update({ status: "rejected" }).eq("id", idea).eq("status", "approved").select("id");
  if (r.error) return bad(r.error, "content_ideas update");
  return r.data?.length ? ok(`Stopped. “${title}” will not be written.`) : { ok: false, kind: "warn", message: "Too late to stop: the writer has already begun. You can reject the post when it is ready." };
}

// A topic the owner types himself, with his own settings. The order matters: the settings are saved BEFORE the writer is started, and when they cannot be saved the topic is taken back.
export type WriteOptions = { keyword?: string; language?: string; tone?: string; notes?: string; source_url?: string; source_text?: string; words?: number };
export const MAX_TITLES = 10, MAX_SOURCE = 12_000;      // the writer reads this many characters of a source
type Added = Result & { idea: number };
const oneLine = (t: string) => t.trim().replace(/\s+/g, " ");
export function cleanOptions(o: WriteOptions): Record<string, string> {
  const out: Record<string, string> = {}, put = (k: string, v: string | undefined, max: number) => { const t = String(v || "").trim(); if (t) out[k] = t.slice(0, max); };
  if (!/^(english|en)$/i.test(String(o.language || "").trim())) put("language", o.language, 40);
  put("tone", o.tone, 80); put("notes", o.notes, 2000); put("source_text", o.source_text, MAX_SOURCE); if (!out.source_text) put("source_url", o.source_url, 1000); return out;
}
/** Why this source address cannot be used, or "". The writer checks it again. */
export function sourceProblem(url: string): string {
  const t = url.trim(); if (!t) return "";
  let u: URL; try { u = new URL(t); } catch { return "This web address does not look right. It should start with https://"; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return "This web address does not look right. It should start with https://";
  return /(^|\.)(youtube\.com|youtu\.be)$/i.test(u.hostname) ? "A YouTube address cannot be read. Open the video, copy its transcript and paste it as text." : "";
}
const noColumn = (e: any) => /42703|PGRST204/.test(String(e?.code || "")) || /does not exist|schema cache/i.test(String(e?.message || ""));
async function addOwnTopic(site: string, text: string, o: WriteOptions, strict: boolean): Promise<Added> {
  const title = oneLine(text).slice(0, 200), keyword = (oneLine(o.keyword || "") || title).toLowerCase().slice(0, 200), today = new Date(), options = cleanOptions(o), like = keyword.replace(/[\\%_]/g, "\\$&");
  const no = (message: string, kind: "warn" | "bad" = "warn", raw?: string): Added => ({ ok: false, kind, message, raw, idea: 0 });
  const prior = await supabase.from("content_ideas").select("id,status").eq("site_id", site).ilike("primary_keyword", like).order("id").limit(1);
  if (prior.error) return no(plainDb(prior.error), "bad", `content_ideas select: ${rawDb(prior.error)}`);
  const old: any = prior.data?.[0]; if (old && ["approved", "drafting"].includes(old.status)) return no("A post with the same main search words is already on its way. You find it under My posts.");
  const insert = () => supabase.from("content_plan").insert({ site_id: site, week_start: isoDay(mondayOf(today)), publish_date: isoDay(today), title, primary_keyword: keyword, post_type: "blog",
    why: { text: "You chose this topic yourself.", reason: "You chose this topic yourself." }, status: "suggested" }).select("id");
  let ins = await insert(), swapped: any = null;
  if (ins.error?.code === "23505") {                                             // the same words are in the topic list: a suggestion, or a topic that was stopped earlier. The owner's own wording takes its place
    const x = await supabase.from("content_plan").select("*").eq("site_id", site).ilike("primary_keyword", like).in("status", ["suggested", "changed", "approved"]).limit(1), row: any = x.data?.[0];
    if (row && (row.status !== "approved" || old?.status === "rejected")) { const del = await supabase.from("content_plan").delete().eq("id", row.id).eq("status", row.status).select("id"); if (del.data?.length) { swapped = row; ins = await insert(); } }
  }
  const putBack = async () => { if (swapped && swapped.status !== "approved") { const { id, created_at, ...copy } = swapped; await supabase.from("content_plan").insert({ ...copy, status: "suggested", idea_id: null }); } };
  if (ins.error) { await putBack(); return ins.error.code === "23505" ? no("This topic is already in your list or on its way.") : no(plainDb(ins.error), "bad", `content_plan insert: ${rawDb(ins.error)}`); }
  const plan = ins.data![0].id, dropPlan = async () => { const r = await supabase.from("content_plan").delete().eq("id", plan).select("id"); await putBack(); return !r.error; };
  const ap = await supabase.rpc("approve_content_plan_item", { p_id: plan });
  if (ap.error) { await dropPlan(); return no(plainDb(ap.error), "bad", `approve_content_plan_item: ${rawDb(ap.error)}`); }      // refused (for example a word that is not allowed): leave nothing behind
  const idea = Number(ap.data), st = await supabase.from("content_ideas").select("status").eq("id", idea).maybeSingle();
  if (st.data?.status === "drafted" || st.data?.status === "published") { await dropPlan(); return no("There is already a post with the same main search words, so a second one will not be written. You find it under My posts."); }
  const up = await supabase.from("content_ideas").update({ options, word_count: o.words || null }).eq("id", idea).eq("status", "approved").select("id");
  if (!up.error && up.data?.length) return { ...ok("Added."), idea };
  if (up.error && !strict && noColumn(up.error)) return { ...ok("Added."), idea };      // before the database update there are no settings, and none were asked for
  const back = await supabase.from("content_ideas").update({ status: "rejected" }).eq("id", idea).eq("status", "approved").select("id");
  const raw = up.error ? `content_ideas.options update: ${rawDb(up.error)}` : "content_ideas.options update: no row changed";
  if (back.error || !back.data?.length) return no("Your settings could not be saved and the writer may already have begun without them. Open My posts and press Stop, or reject the post when it is ready.", "bad", raw);
  await dropPlan(); if (!old) await supabase.from("content_ideas").delete().eq("id", idea).eq("status", "rejected");
  return no(`Your settings could not be saved, so this topic was taken back and will not be written. ${up.error && noColumn(up.error) ? LATEST_SQL : "Please try again."}`, "bad", raw);
}
export type Written = Result & { added: string[]; refused: { title: string; message: string; raw?: string }[] };
/** One or several articles with the same settings. The writer is started once, after every topic has its settings. */
export async function writeArticles(site: string, list: string[], o: WriteOptions): Promise<Written> {
  const titles = list.map(oneLine).filter((t, i, a) => t && a.findIndex(x => x.toLowerCase() === t.toLowerCase()) === i).slice(0, MAX_TITLES), added: string[] = [], ideas: [number, string][] = [], refused: Written["refused"] = [];
  const probe = await supabase.from("content_ideas").select("options,word_count").eq("site_id", site).limit(1);      // look first: without these fields nothing is started at all
  if (probe.error) return { ok: false, kind: "bad", message: `Nothing was started, because your settings could not be saved. ${noColumn(probe.error) ? LATEST_SQL : plainDb(probe.error)}`, raw: `content_ideas.options: ${rawDb(probe.error)}`, added, refused };
  for (const t of titles) {
    let r: Added; try { r = await addOwnTopic(site, t, titles.length > 1 ? { ...o, keyword: "" } : o, true); } catch { r = { ok: false, kind: "bad", message: "We could not reach the server. Look under My posts whether this topic was added.", idea: 0 }; }
    if (r.ok) { added.push(t); ideas.push([r.idea, t]); } else refused.push({ title: t, message: r.message, raw: r.raw });
  }
  const n = added.length; if (!n) return { ok: false, kind: "bad", message: refused.length === 1 ? refused[0].message : "None of these topics could be started. The reasons are listed below.", raw: refused[0]?.raw, added, refused };
  const s = await start("write", site), what = n === 1 ? `“${added[0]}”` : `${n} posts`, undo = { label: n === 1 ? "Stop" : "Stop all", run: () => stopAll(ideas) };
  const r = s.ok ? ok(`${what} ${n === 1 ? "is" : "are"} being written, usually 2 to 5 minutes${n === 1 ? "" : " each"}. You read ${n === 1 ? "it" : "them"} before anything goes live.`, undo) : { ...savedNotStarted(s, n === 1 ? "Saved." : `${n} topics are saved.`, "writer", WRITE_LATER), undo };
  return { ...r, added, refused };
}
async function stopAll(ideas: [number, string][]): Promise<Result> {
  if (ideas.length === 1) return stopWriting(...ideas[0]);
  let n = 0; for (const [id, t] of ideas) if ((await stopWriting(id, t)).ok) n++;
  return n === ideas.length ? ok(`Stopped. None of the ${n} posts will be written.`) : { ok: n > 0, kind: "warn", message: `${n} of ${ideas.length} were stopped. The writer has already begun with the others. You can reject those when they are ready.` };
}
// The short box on "My posts": normal length, English, no source.
export async function writeOwnTopic(site: string, text: string): Promise<Result> {
  const title = oneLine(text).slice(0, 200), r = await addOwnTopic(site, title, {}, false); if (!r.ok) return r;
  const s = await start("write", site), undo = { label: "Stop", run: () => stopWriting(r.idea, title) };
  return s.ok ? ok(`Approved. “${title}” is being written, usually 2 to 5 minutes.`, undo) : { ...savedNotStarted(s, "Saved.", "writer", WRITE_LATER), undo };
}

// ---------------------------------------------------------------- autoblog
export type Autoblog = { on: boolean; days: number[]; count: number; source: "topics" | "keywords" | "news" | "citestream"; keywords: string[]; feed_url: string; language: string; tone: string };
export type AutoblogState = { cfg: Autoblog; saved: any; last: string | null; tools: any; lastRow: any; unread: number };
export const MAX_UNREAD = 7;                                                      // same number as agent/seo_agent/extras.py
export function autoblogOf(v: any): Autoblog {
  const c = v && typeof v === "object" ? v : {}, src = ["topics", "keywords", "news", "citestream"].includes(c.source) ? c.source : "topics";
  return { on: !!c.on, days: (Array.isArray(c.days) ? c.days : [0, 2, 4]).map(Number).filter((d: number) => d >= 0 && d <= 6), count: Math.max(1, Math.min(3, Number(c.count) || 1)), source: src, keywords: Array.isArray(c.keywords) ? c.keywords.map(String) : [], feed_url: String(c.feed_url || ""), language: String(c.language || ""), tone: String(c.tone || "") };
}
export async function loadAutoblog(site: string): Promise<{ data?: AutoblogState; problem?: Result }> {
  const own = await supabase.from("site_settings_owner").select("autoblog,autoblog_last,tools").eq("site_id", site).maybeSingle();
  if (own.error) return { problem: bad(own.error, "site_settings_owner.autoblog", noColumn(own.error) ? LATEST_SQL : undefined) };
  const [row, posts, ideas] = await Promise.all([supabase.from("task_status").select("id,state,reason_plain,fix_hint,detail,created_at").eq("site_id", site).eq("task", "autoblog").order("id", { ascending: false }).limit(1),
    supabase.from("content_posts").select("id,publish_url").eq("site_id", site).in("status", ["draft", "needs_changes"]).limit(200), supabase.from("content_ideas").select("id,status,attempts").eq("site_id", site).in("status", ["approved", "drafting"]).limit(200)]);
  const d: any = own.data || {}, unread = (posts.data || []).filter((p: any) => !p.publish_url).length + (ideas.data || []).filter((i: any) => i.status === "drafting" || (i.attempts || 0) < 2).length;
  return { data: { cfg: autoblogOf(d.autoblog), saved: d.autoblog || {}, last: d.autoblog_last || null, tools: d.tools || {}, lastRow: row.data?.[0] || null, unread } };
}
export function autoblogProblem(c: Autoblog, tools: any): string {
  if (!c.on) return "";
  if (!c.days.length) return "Choose at least one day of the week.";
  if (c.source === "keywords" && !c.keywords.length) return "Write at least one keyword, one on each line.";
  if (c.source === "news") return !c.feed_url.trim() ? "Add the address of the news feed." : sourceProblem(c.feed_url);
  if (c.source === "citestream" && !(tools?.citestream?.url && tools?.citestream?.brand)) return "Connect CiteStream first, or choose another place for the topics.";
  return "";
}
export async function saveAutoblog(site: string, c: Autoblog, s: AutoblogState): Promise<Result> {
  const p = autoblogProblem(c, s.tools); if (p) return { ok: false, kind: "bad", message: `Not saved. ${p}` };
  const cs = s.tools?.citestream || {}, autoblog = { ...s.saved, ...c, feed_url: c.feed_url.trim(), language: /^(english|en)$/i.test(c.language) ? "" : c.language, citestream_url: cs.url || "", citestream_brand: cs.brand || "" };
  const r = await supabase.from("site_settings_owner").upsert({ site_id: site, autoblog, updated_at: now() }, { onConflict: "site_id" });
  return r.error ? bad(r.error, "site_settings_owner.autoblog") : ok(c.on ? "Saved. Autoblog is on. It prepares posts for you to read and never publishes by itself." : "Saved. Autoblog is off.");
}

export async function skipTopic(it: PlanItem): Promise<Result> {
  const p = await supabase.from("content_plan").update({ status: "skipped", reason: "You chose to skip this topic." }).eq("id", it.id).select("id");
  if (p.error) return bad(p.error, "content_plan update");
  if (!p.data?.length) return { ok: false, kind: "warn", message: "This topic has already moved on. Refresh the page to see where it is." };
  return ok(`Skipped. “${it.title}” will not be written.`, { label: "Undo", run: () => unskipTopic(it) });
}
// The database does not let the browser change a skipped row, so undo puts an identical suggestion back and removes the skipped one.
async function unskipTopic(it: PlanItem): Promise<Result> {
  const { id, created_at, ...copy } = it as any;
  const ins = await supabase.from("content_plan").insert({ ...copy, status: "suggested", reason: null, idea_id: null }).select("id");
  if (ins.error) return bad(ins.error, "content_plan insert", "We could not undo that. The topic is still skipped.");
  await supabase.from("content_plan").delete().eq("id", id).eq("status", "skipped");
  return ok(`Put back. “${it.title}” is in the list again.`);
}

// Change topic: the current one is marked changed; the chosen one takes its date and waits for a decision.
export async function swapTopic(cur: PlanItem, alt: PlanItem): Promise<Result> {
  const a = await supabase.from("content_plan").update({ publish_date: cur.publish_date, week_start: cur.week_start }).eq("id", alt.id);
  if (a.error) return bad(a.error, "content_plan update");
  const b = await supabase.from("content_plan").update({ status: "changed", reason: "You picked a different topic." }).eq("id", cur.id);
  return b.error ? bad(b.error, "content_plan update") : ok("Topic changed. Please check the new one below.");
}

// ---------------------------------------------------------------- posts
export type Post = { id: number; site_id: string; title: string; status: string; published_at?: string | null; [k: string]: any };

// The person signed in approves; the database records who. doctorRead is only ever what the person ticked, day is the day shown in the date field.
export async function approveAndPublish(p: Post, doctorRead: boolean, day: string, plan: DayPlan): Promise<Result> {
  const r = await supabase.rpc("approve_and_publish_post", { p_id: p.id, p_doctor_read: doctorRead, p_publish_on: day });
  if (r.error) return bad(r.error, "approve_and_publish_post");
  const undo = { label: "Take back", run: () => takeBack(p) }, update = isUpdate(p), on = update ? (day > plan.today ? day : plan.today) : plan.liveOn(day);
  if (update && on !== plan.today) return ok(`Approved. The live page of “${p.title}” is updated by itself on ${longDay(on)}.`, undo);
  if (on !== plan.today) return ok(`Approved. “${p.title}” goes live by itself on ${longDay(on)}.`, undo);     // nothing to start today: the publisher looks every hour
  const s = await start("publish", p.site_id);
  return s.ok ? ok(update ? `Approved. The live page of “${p.title}” is being updated, usually within 2 to 5 minutes.` : `Approved. “${p.title}” is going live, usually within 2 to 5 minutes.`, undo) : { ...savedNotStarted(s, "Saved, the post is approved.", "publisher", PUBLISH_LATER), undo };
}
export async function takeBack(p: Post): Promise<Result> {
  const r = await supabase.from("content_posts").update({ status: "draft", approved_at: null }).eq("id", p.id).eq("status", "approved").select("id");
  if (r.error) return bad(r.error, "content_posts update");
  return r.data?.length ? ok("Taken back. The post is waiting for you to read again. If the publisher had already begun, it may still go live.") : { ok: false, kind: "warn", message: "Too late to take back: the post is already live or has moved on." };
}
export async function rewritePost(p: Post): Promise<Result> {
  const r = await supabase.rpc("rewrite_post", { p_id: p.id });
  if (r.error) return bad(r.error, "rewrite_post");
  const s = await start("write", p.site_id);
  return s.ok ? ok(`“${p.title}” is being written again, usually 2 to 5 minutes. The old version is kept under Advanced, All posts, Rejected.`) : savedNotStarted(s, "Saved. The post will be written again.", "writer", WRITE_LATER);
}
export async function rejectPost(p: Post): Promise<Result> {
  const r = await supabase.from("content_posts").update({ status: "rejected" }).eq("id", p.id).in("status", ["draft", "needs_changes", "failed"]).select("id");
  if (r.error) return bad(r.error, "content_posts update");
  return r.data?.length ? ok(`Rejected. “${p.title}” will not be published.`, { label: "Undo", run: () => restorePost(p) }) : { ok: false, kind: "warn", message: "This post has already moved on. Refresh the page to see where it is." };
}
// A post that failed a quality check goes back as "needs changes", never as ready to approve.
export async function restorePost(p: Post): Promise<Result> {
  const status = p.status !== "rejected" ? p.status : needsChangesText(p) ? "needs_changes" : "draft";
  const r = await supabase.from("content_posts").update({ status }).eq("id", p.id).eq("status", "rejected").select("id");
  return r.error || !r.data?.length ? bad(r.error || "no row changed", "content_posts update", "We could not undo that. The post is still rejected.") : ok("Put back. The post is waiting for you again.");
}
// The newest "Needs changes: ..." line the quality check wrote, without its label.
export function needsChangesText(p: any): string {
  const a = (Array.isArray(p?.issues) ? p.issues : []).map(String).filter((i: string) => /^needs changes/i.test(i));
  return a.length ? a[a.length - 1].replace(/^needs changes:?\s*/i, "").trim() : "";
}

// The text editor. The database puts the post back to "waiting for you to read" every time: new words always need a new approval. A live page stays as it is until then.
export async function savePostEdit(p: { id: number; title: string; meta_title: string; meta_description: string; html: string }): Promise<Result> {
  const r = await supabase.rpc("save_post_edit", { p_id: p.id, p_title: p.title.trim(), p_meta_title: p.meta_title.trim(), p_meta_description: p.meta_description.trim(), p_html: p.html });
  return r.error ? bad(r.error, "save_post_edit") : ok("Saved. The post waits under My posts for your approval.");
}
export const canEdit = (p: Post) => ["draft", "needs_changes", "failed", "approved", "published"].includes(p.status);

// ---------------------------------------------------------------- focus words
export async function loadFocus(site: string): Promise<{ focus: string; problem?: Result }> {
  const r = await supabase.from("site_settings_owner").select("focus").eq("site_id", site).maybeSingle();
  if (r.error) return { focus: "", problem: bad(r.error, "site_settings_owner.focus") };
  return { focus: String((r.data as any)?.focus || "") };
}
export async function saveFocus(site: string, text: string): Promise<Result & { focus?: string }> {
  const focus = Array.from(new Set(text.split(/[,\n]/).map(w => w.trim().replace(/\s+/g, " ").toLowerCase()).filter(Boolean))).join(", ").slice(0, 300);
  const r = await supabase.from("site_settings_owner").upsert({ site_id: site, focus: focus || null, updated_at: now() }, { onConflict: "site_id" });
  if (r.error) return bad(r.error, "site_settings_owner.focus");
  return { ...ok(focus ? `Saved. The next posts you prepare will be about: ${focus}.` : "Saved. The next posts can be about anything on your website."), focus };
}
