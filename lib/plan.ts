// SERVER ONLY. What a person's plan allows. The rules live in the database (schema_v41.sql); before that update there are no plans and nothing is limited here.
import type { SupabaseClient } from "@supabase/supabase-js";
type Admin = SupabaseClient<any, any, any> | null;
export type MayAdd = { ok: boolean; reason: string; used?: number; max?: number | null };
export const noPlansYet = (e: any) => /PGRST20\d|42P01|42883/.test(String(e?.code || "")) || /schema cache|does not exist/i.test(String(e?.message || ""));

/** The plan's own answer, or null when this database has no plans yet. */
export async function planSaysAdd(admin: Admin, userId: string): Promise<MayAdd | null> {
  const fail = { ok: false, reason: "We could not check your plan just now. Please try again in a minute." };
  if (!admin) return fail;
  const r = await admin.rpc("may_add_site", { p_user: userId });
  if (r.error) return noPlansYet(r.error) ? null : fail;
  return (r.data as MayAdd) || fail;
}
/** Before a website is created: may this person add one more? `reason` is a sentence for the person. */
export async function checkMayAddSite(admin: Admin, userId: string): Promise<MayAdd> {
  return (await planSaysAdd(admin, userId)) || { ok: true, reason: "" };
}
/** Before an AI action in the dashboard: is there room today? Answers yes when it cannot be read, so the work never stops because of the counter. */
export async function checkAiToday(admin: Admin, site: string): Promise<{ ok: boolean; reason: string }> {
  const r = admin ? await admin.rpc("site_allowance", { p_site: site }) : null; const a: any = r?.data;
  if (!a || r?.error) return { ok: true, reason: "" };
  if (a.status === "paused") return { ok: false, reason: "Your account is on hold. Open “Plan and usage” to see how to switch it on again." };
  if (a.status === "trial_ended") return { ok: false, reason: "Your trial has ended. Open “Plan and usage” to choose a plan." };
  if (a.ai_limit != null && a.ai_used >= a.ai_limit) return { ok: false, reason: `Your plan includes ${a.ai_limit} AI actions a day and they are used up. You can go on tomorrow, or choose a bigger plan under “Plan and usage”.` };
  return { ok: true, reason: "" };
}
