// The one place where a post moves forward: prepared (topic chosen and written) -> approved with a day -> live. Every button on every page calls these functions, nothing else does.
import { runContent, supabase } from "@/lib/supabase";
import { plainDb, rawDb } from "@/lib/plainDb";
import { DayPlan, Pace, longDay } from "@/lib/dates";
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

export async function writeOwnTopic(site: string, text: string): Promise<Result> {
  const title = text.trim().replace(/\s+/g, " ").slice(0, 200), today = new Date();
  const ins = await supabase.from("content_plan").insert({ site_id: site, week_start: isoDay(mondayOf(today)), publish_date: isoDay(today), title, primary_keyword: title.toLowerCase(), post_type: "blog",
    why: { text: "You chose this topic yourself.", reason: "You chose this topic yourself." }, status: "suggested" }).select("id");
  if (ins.error) return bad(ins.error, "content_plan insert", ins.error.code === "23505" ? "This topic is already in your list or on its way." : undefined);
  const r = await writeTopic({ id: ins.data[0].id, title, site_id: site });
  if (!r.ok) await supabase.from("content_plan").delete().eq("id", ins.data[0].id).eq("status", "suggested");   // refused (for example a word that is not allowed): leave nothing behind
  return r;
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
  const undo = { label: "Take back", run: () => takeBack(p) }, on = plan.liveOn(day);
  if (on !== plan.today) return ok(`Approved. “${p.title}” goes live by itself on ${longDay(on)}.`, undo);     // nothing to start today: the publisher looks every hour
  const s = await start("publish", p.site_id);
  return s.ok ? ok(`Approved. “${p.title}” is going live, usually within 2 to 5 minutes.`, undo) : { ...savedNotStarted(s, "Saved, the post is approved.", "publisher", PUBLISH_LATER), undo };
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
