// SERVER ONLY helpers shared by the /api/sites/* routes.
import { createClient } from "@supabase/supabase-js";
import { planSaysAdd } from "@/lib/plan";
export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}
export async function userFromRequest(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  if (!token) return null;
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.getUser(token);
  return error || !data.user ? null : data.user;
}
// Who may add sites. With plans (schema_v41.sql): a person with an account of their own, as far as their plan allows, so a new customer can add the first one.
// Before that update: anyone who already owns/administers a site. In both cases: anyone while nobody is a member yet (first-ever setup).
export async function canCreateSites(admin: ReturnType<typeof adminClient>, userId: string) {
  if (!admin) return false;
  const plan = await planSaysAdd(admin, userId); if (plan) return plan.ok;
  // no `head: true`: PostgREST answers a HEAD on a missing table with an empty 404, which supabase-js reports as "no error, no rows"
  const mine = await admin.from("site_members").select("site_id", { count: "exact" }).eq("user_id", userId).limit(1);
  if (!mine.error && (mine.count || 0) > 0) return true;
  return firstSetup(admin);
}
// True only while nobody is a member of any website: a brand-new install. (Not the same as "may add a website": new customers may do that too, and must not see anything of others.)
export async function firstSetup(admin: ReturnType<typeof adminClient>) {
  if (!admin) return false;
  const all = await admin.from("site_members").select("site_id", { count: "exact" }).limit(1);
  return !all.error && (all.count || 0) === 0;
}
export async function isMember(admin: ReturnType<typeof adminClient>, userId: string, site: string) {
  if (!admin) return false;
  const r = await admin.from("site_members").select("role").eq("user_id", userId).eq("site_id", site).maybeSingle();
  return !!r.data;
}
// May the signed-in person start work on this site? Asked with their OWN token, so it needs no server key and the database rules decide.
// Falls back to the server key, and only when neither can answer because memberships were never set up is any signed-in person let through (as before),
// so a half-finished setup can never lock the owner out.
const setupMissing = (e: any) => /PGRST20\d|42P01|42883/.test(String(e?.code || "")) || /schema cache|does not exist/i.test(String(e?.message || ""));
export async function mayActOnSite(req: Request, userId: string, site: string): Promise<boolean> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  const me = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const mine = await me.from("site_members").select("site_id").eq("user_id", userId);
  const admin = adminClient(); let ids: string[] | null = mine.error ? null : (mine.data || []).map((r: any) => String(r.site_id));
  if (ids === null) {
    if (setupMissing(mine.error)) return true;
    if (!admin) return false;
    const r = await admin.from("site_members").select("site_id").eq("user_id", userId); if (r.error) return false;
    ids = (r.data || []).map((x: any) => String(x.site_id));
  }
  if (site !== "all") return ids.includes(site);
  if (!ids.length) return false;
  if (!admin) return true;                                    // cannot see other people's sites from here: membership of at least one is required
  const all = await admin.from("sites").select("id,active");  // "all" = every site, so the person must belong to every active one
  return all.error ? false : (all.data || []).filter((x: any) => x.active !== false).every((x: any) => ids!.includes(String(x.id)));
}
// tiny in-memory rate limit per user (per server instance; a speed bump, not a guarantee)
const hits = new Map<string, number[]>();
export function rateLimited(id: string, max = 20, windowMs = 600_000) {
  const now = Date.now(), a = (hits.get(id) || []).filter(t => now - t < windowMs); a.push(now); hits.set(id, a); return a.length > max;
}
