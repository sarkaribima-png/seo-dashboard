"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { Empty, Notice, Skeleton } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { plainDb, rawDb } from "@/lib/plainDb";
import { NEEDS_41, Plan, SUPPORT, lacks41, planLine } from "@/lib/brand";
import s from "./plans.module.css";

const date = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
function Meter({ name, used, max, calm }: { name: string; used: number; max: number | null; calm?: boolean }) {
  const p = max == null ? 0 : max === 0 ? 100 : Math.min(100, (used / max) * 100);
  return (<div className={s.meter}><p><span>{name}</span><b>{max == null ? `${used}, no limit` : `${used} of ${max}`}</b></p>
    {max != null && <div className={s.track} role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(used, max)}><i className={calm || p < 80 ? "" : s.near} style={{ width: `${p}%` }} /></div>}</div>);
}
export default function Billing() {
  const [acc, setAcc] = useState<any>(undefined); const [plans, setPlans] = useState<Plan[]>([]); const [err, setErr] = useState<any>(null);
  const load = useCallback(async () => {
    setErr(null); const [a, p] = await Promise.all([supabase.rpc("my_account"), supabase.from("plans").select("*").eq("public", true).order("sort")]);
    if (a.error || p.error) return setErr(a.error || p.error);
    setAcc(a.data || null); setPlans((p.data || []) as Plan[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  const mail = SUPPORT ? `mailto:${SUPPORT}?subject=${encodeURIComponent("Changing my plan")}` : "", ended = acc?.status === "trial_ended", internal = acc?.plan_id === "internal";
  return (<Shell>
    <div className="pagehead"><h1>Plan and usage</h1></div>
    <p className="lede">What your plan includes and how much of it you have used this month.</p>
    {err ? <Notice kind="bad" raw={rawDb(err)} action={{ label: "Try again", onClick: load }}>{lacks41(err) ? NEEDS_41 : plainDb(err, "Your plan could not be loaded. Please try again in a minute.")}</Notice>
      : acc === undefined ? <Skeleton rows={2} h={150} />
      : acc === null ? <Empty title="You work on someone else’s plan" text="The owner of the website you work on has the plan. Nothing to do here." />
      : <div className="stack">
        {ended && <Notice kind="warn">Your trial has ended. No new posts are written until you choose a plan. Posts you approved still go live.</Notice>}
        {acc.status === "paused" && <Notice kind="warn">Your account is on hold. No new posts are written. {mail ? <a href={mail}>Write to us</a> : "Contact us"} to switch it on again.</Notice>}
        <section className="panel"><h2>{acc.plan}</h2>
          <p className="muted" style={{ margin: 0 }}>{acc.status === "trial" && acc.trial_ends_at ? `Your trial ends on ${date(acc.trial_ends_at)}.` : ended ? `Ended on ${date(acc.trial_ends_at)}.` : acc.price_text || "Active"}</p>
          <div className={s.use}><Meter name="Websites" used={acc.sites_used} max={acc.max_sites} calm /><Meter name="Posts written this month" used={acc.posts_used} max={acc.posts_limit} /><Meter name="AI actions today" used={acc.ai_used} max={acc.ai_limit} /></div>
          {acc.posts_limit != null && <p className="small muted" style={{ margin: "14px 0 0" }}>A rewrite of the same topic counts once. The count starts again on the 1st.</p>}</section>
        {!internal && <section className="panel"><h2>Upgrade</h2>
          {!plans.length && <p className="muted">There are no plans to choose from yet. {mail ? <a href={mail}>Write to us</a> : "Contact us"}.</p>}
          {plans.map(p => { const mine = p.id === acc.plan_id; return (<div key={p.id} className={s.plan}><h3>{p.name}</h3><p>{planLine(p)}</p>{p.price_text && <b>{p.price_text}</b>}
            {mine ? <span className="pill ok">Your plan</span> : p.pay_link && /^https:\/\//.test(p.pay_link) ? <a className={s.pay} href={p.pay_link} target="_blank" rel="noopener noreferrer">Pay for {p.name}</a> : mail ? <a className={s.pay} href={mail}>Contact us</a> : <span className="muted">Contact us</span>}</div>); })}
          {plans.some(p => p.pay_link) && <p className="small muted" style={{ margin: "8px 0 0" }}>You pay on the payment provider’s page, with the same email address as here. We switch your plan by hand after the payment has arrived.</p>}</section>}
      </div>}
  </Shell>);
}
