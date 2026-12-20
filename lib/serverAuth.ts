// SERVER ONLY helpers shared by the /api/sites/* routes.
import { createClient } from "@supabase/supabase-js";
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
// Who may add sites: anyone who already owns/administers a site, or (first-ever setup) anyone while nobody is a member yet.
export async function canCreateSites(admin: ReturnType<typeof adminClient>, userId: string) {
  if (!admin) return false;
  // no `head: true`: PostgREST answers a HEAD on a missing table with an empty 404, which supabase-js reports as "no error, no rows"
  const mine = await admin.from("site_members").select("site_id", { count: "exact" }).eq("user_id", userId).limit(1);
  if (!mine.error && (mine.count || 0) > 0) return true;
  const all = await admin.from("site_members").select("site_id", { count: "exact" }).limit(1);
  return !all.error && (all.count || 0) === 0;
}
export async function isMember(admin: ReturnType<typeof adminClient>, userId: string, site: string) {
  if (!admin) return false;
  const r = await admin.from("site_members").select("role").eq("user_id", userId).eq("site_id", site).maybeSingle();
  return !!r.data;
}
// tiny in-memory rate limit per user (per server instance; a speed bump, not a guarantee)
const hits = new Map<string, number[]>();
export function rateLimited(id: string, max = 20, windowMs = 600_000) {
  const now = Date.now(), a = (hits.get(id) || []).filter(t => now - t < windowMs); a.push(now); hits.set(id, a); return a.length > max;
}
