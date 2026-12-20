import { supabase } from "@/lib/supabase";
import { PlanItem, whyParts } from "@/lib/owner";

export type Result = { ok: boolean; message: string };
const fail = (e: any): Result => ({ ok: false, message: e });

// OK: hands the topic to the writer (existing content_ideas flow). Reviewer gate for medical posts is unchanged.
export async function approveItem(it: PlanItem): Promise<Result> {
  // One code path only: the SQL function (schema_v32) creates/reuses the approved idea and marks the plan item. Safe to call twice.
  const r = await supabase.rpc("approve_content_plan_item", { p_id: it.id });
  if (r.error) return fail(r.error);
  return { ok: true, message: "Approved. The post will be written next." };
}

export async function skipItem(it: PlanItem): Promise<Result> {
  const p = await supabase.from("content_plan").update({ status: "skipped", reason: "You chose to skip this topic." }).eq("id", it.id);
  return p.error ? fail(p.error) : { ok: true, message: "Skipped. Nothing will be written for this topic." };
}

// Change topic: current one is marked changed; the chosen alternative takes its date and waits for OK.
export async function swapTopic(cur: PlanItem, alt: PlanItem): Promise<Result> {
  const a = await supabase.from("content_plan").update({ publish_date: cur.publish_date, week_start: cur.week_start }).eq("id", alt.id);
  if (a.error) return fail(a.error);
  const b = await supabase.from("content_plan").update({ status: "changed", reason: "You picked a different topic." }).eq("id", cur.id);
  return b.error ? fail(b.error) : { ok: true, message: "Topic changed. Please check the new one below." };
}

export async function ownTopic(cur: PlanItem, title: string): Promise<Result> {
  const ins = await supabase.from("content_plan").insert({ site_id: cur.site_id, week_start: cur.week_start, publish_date: cur.publish_date, title: title.trim(),
    primary_keyword: title.trim().toLowerCase(), post_type: cur.post_type, why: { reason: "You chose this topic yourself." }, status: "suggested" });
  if (ins.error) return fail(ins.error);
  const b = await supabase.from("content_plan").update({ status: "changed", reason: "You picked a different topic." }).eq("id", cur.id);
  return b.error ? fail(b.error) : { ok: true, message: "Topic changed. Please check the new one below." };
}
