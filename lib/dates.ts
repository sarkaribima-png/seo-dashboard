// Which day does a post go live? Same rules as the agent's publisher: India dates, never before the chosen day, oldest due day first, at most `cap` new posts a day.
export const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const addDays = (day: string, n: number) => { const d = new Date(day + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monday = (day: string) => addDays(day, -((new Date(day + "T12:00:00Z").getUTCDay() + 6) % 7));
export const shortDay = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const longDay = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

type P = { id: number; publish_on?: string | null; approved_at?: string | null; published_at?: string | null; publish_url?: string | null };
export type Pace = { prepare: number; week: number; day: number };
// What the owner chose; anything not chosen yet falls back exactly like the agent does (3 posts, no weekly limit in the row = 3, sites.posts_per_day or 1).
export function paceOf(row: any, site: any): Pace {
  const n = (v: any, d: number, lo: number, hi: number) => { const x = v == null || v === "" ? d : Math.trunc(Number(v)); return Math.max(lo, Math.min(hi, isFinite(x) ? x : d)); };
  return { prepare: n(row?.prepare_count, 3, 1, 7), week: n(row?.max_posts_per_week, 3, 1, 14), day: n(row?.posts_per_day_cap ?? site?.posts_per_day, 1, 1, 5) };
}

/** A post whose page is already live: publishing it again is an update. It keeps its first date and never uses up a day (same rule as publisher.is_update). */
export const isUpdate = (p: { publish_url?: any; [k: string]: any }) => !!p.publish_url;
/** The next morning on which autoblog prepares posts. days: 0 = Monday. The run is at about 09:30 in India. */
export function nextAutoblog(days: number[], last?: string | null, now = new Date()): string {
  const today = istDay(now), late = now.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" }) >= "09:30:00";
  for (let i = 0; i < 8; i++) { const d = addDays(today, i); if (days.includes((new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7) && !(i === 0 && (late || String(last || "").slice(0, 10) === today))) return d; }
  return "";
}

export type DayPlan = { today: string; day: number; approvedOn: Record<number, string>; proposed: Record<number, string>; liveOn: (chosen: string) => string };
export function dayPlan(approved: P[], published: P[], drafts: P[], pace: Pace, now = new Date()): DayPlan {
  const today = istDay(now), used: Record<string, number> = {}, room = (d: string) => (used[d] || 0) < pace.day, max = (a?: string | null) => (a && a.slice(0, 10) > today ? a.slice(0, 10) : today);
  const free = (d: string) => { for (let i = 0; i < 400 && !room(d); i++) d = addDays(d, 1); return d; };
  const take = (d: string) => { used[d] = (used[d] || 0) + 1; return d; };
  published.forEach(p => { if (p.published_at) take(istDay(new Date(p.published_at))); });
  const due = (p: P) => (p.publish_on ? String(p.publish_on).slice(0, 10) : p.approved_at ? istDay(new Date(p.approved_at)) : "");
  const approvedOn: Record<number, string> = {};
  [...approved].sort((a, b) => due(a).localeCompare(due(b)) || String(a.approved_at).localeCompare(String(b.approved_at)) || a.id - b.id)
    .forEach(p => { approvedOn[p.id] = isUpdate(p) ? max(p.publish_on) : take(free(max(p.publish_on))); });   // an update of a page that is already live does not use up a day
  const fixed = { ...used }, liveOn = (d: string) => { let x = max(d); for (let i = 0; i < 400 && (fixed[x] || 0) >= pace.day; i++) x = addDays(x, 1); return x; };
  // Suggested days for the posts that still wait for a decision: their own day if there is room, else the next free day, never two on the same place.
  const inWeek = (d: string) => Object.keys(used).reduce((s, k) => s + (monday(k) === monday(d) ? used[k] : 0), 0), proposed: Record<number, string> = {};
  drafts.filter(isUpdate).forEach(p => { proposed[p.id] = max(p.publish_on); });   // an update of a live post can go out any day
  [...drafts].filter(p => !isUpdate(p)).sort((a, b) => String(a.publish_on || "9").localeCompare(String(b.publish_on || "9")) || a.id - b.id).forEach(p => {
    let d = max(p.publish_on); for (let i = 0; i < 400 && !(room(d) && inWeek(d) < pace.week); i++) d = addDays(d, 1);
    proposed[p.id] = take(d);
  });
  return { today, day: pace.day, approvedOn, proposed, liveOn };
}
