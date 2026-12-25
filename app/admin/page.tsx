"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { Empty, Notice, Skeleton, useActions } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { plainDb, rawDb } from "@/lib/plainDb";
import { istDay } from "@/lib/dates";
import { NEEDS_41, Plan, lacks41, planLine } from "@/lib/brand";
import s from "../billing/plans.module.css";

type Customer = { user_id: string; email: string; joined: string; plan_id: string | null; status: string | null; state: string; trial_ends_at: string | null; note: string | null; posts_used: number; ai_cost_usd: number; sites: { id: string; domain: string; mode: string }[] };
const STATE: Record<string, [string, string]> = { trial: ["Trial", "ok"], active: ["Active", "ok"], paused: ["On hold", "bad"], trial_ended: ["Trial ended", "warn"], none: ["No plan", "warn"] };
const usd = (n: any) => `$${Number(n || 0).toFixed(2)}`, date = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const done = (error: any, message: string) => error ? { ok: false, kind: "bad" as const, message: /pay_link/.test(error.message || "") ? "The payment link must start with https://" : error.code === "23503" ? "A customer still has this plan. Move them to another plan first." : plainDb(error), raw: rawDb(error) } : { ok: true, kind: "ok" as const, message };
type Act = ReturnType<typeof useActions>["act"];

function CustomerRow({ c, plans, busy, act }: { c: Customer; plans: Plan[]; busy: string; act: Act }) {
  const [plan, setPlan] = useState(c.plan_id || plans.find(p => p.id !== "internal")?.id || "trial"); const [status, setStatus] = useState(c.status || "active"); const [ends, setEnds] = useState(c.trial_ends_at ? istDay(new Date(c.trial_ends_at)) : ""); const [note, setNote] = useState(c.note || "");
  const [name, kind] = STATE[c.state] || STATE.none, mine = plans.find(p => p.id === c.plan_id);
  const save = () => act("c" + c.user_id, async () => {
    const v = { plan_id: plan, status, trial_ends_at: status === "trial" && ends ? `${ends}T23:59:59+05:30` : null, note: note.trim() || null };
    const r = c.plan_id ? await supabase.from("accounts").update(v).eq("user_id", c.user_id) : await supabase.from("accounts").insert({ user_id: c.user_id, ...v });
    return done(r.error, `Saved for ${c.email}.`);
  });
  return (<div className={s.cust}>
    <div className={s.head}><b>{c.email}</b><span className={`pill ${kind}`}>{name}</span><span className="muted small">{mine?.name}{c.state === "trial" && c.trial_ends_at ? `, until ${date(c.trial_ends_at)}` : ""}</span></div>
    <div className={s.nums}><span><b>{c.posts_used}</b>{mine?.posts_per_month != null ? ` of ${mine.posts_per_month}` : ""} posts this month</span><span><b>{usd(c.ai_cost_usd)}</b> recorded AI cost</span><span>Joined {date(c.joined)}</span></div>
    <div className="small muted">{c.sites.length ? c.sites.map(x => x.domain + (x.mode === "paused" ? " (paused)" : "")).join(", ") : "No website yet"}{c.note && <>. Note: {c.note}</>}</div>
    <details className="fold"><summary className="small">Change plan or status</summary><div className={s.edit}>
      <label>Plan<select value={plan} onChange={e => { setPlan(e.target.value); if (e.target.value !== "trial" && status === "trial") setStatus("active"); }}>{plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Status<select value={status} onChange={e => setStatus(e.target.value)}><option value="active">Active</option><option value="trial">Trial</option><option value="paused">On hold</option></select></label>
      {status === "trial" && <label>Trial ends<input type="date" value={ends} onChange={e => setEnds(e.target.value)} /></label>}
      <label>Note, only you see it<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></label>
      <button disabled={!!busy} onClick={save}>{busy === "c" + c.user_id ? "Saving…" : "Save"}</button></div></details>
  </div>);
}
const EMPTY: Plan = { id: "", name: "", max_sites: 1, posts_per_month: 10, ai_actions_per_day: 50, price_text: "", pay_link: "", public: false, sort: 50 };
function PlanForm({ p, busy, act }: { p: Plan; busy: string; act: Act }) {
  const isNew = !p.id; const [v, setV] = useState<Plan>(p); const set = (k: keyof Plan, x: any) => setV({ ...v, [k]: x });
  const n = (k: "max_sites" | "posts_per_month" | "ai_actions_per_day", label: string) => <label>{label}<input type="number" min={0} placeholder="No limit" value={v[k] ?? ""} onChange={e => set(k, e.target.value === "" ? null : Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>;
  const save = () => act("p" + p.id, async () => {
    const id = p.id || v.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40); if (!v.name.trim() || !id) return { ok: false, kind: "bad", message: "Give the plan a name first." };
    const row = { name: v.name.trim(), max_sites: v.max_sites, posts_per_month: v.posts_per_month, ai_actions_per_day: v.ai_actions_per_day, price_text: v.price_text?.trim() || null, pay_link: v.pay_link?.trim() || null, public: v.public, sort: v.sort };
    const r = isNew ? await supabase.from("plans").insert({ id, ...row }) : await supabase.from("plans").update(row).eq("id", id);
    if (!r.error && isNew) setV(EMPTY); return done(r.error, `Plan “${row.name}” saved.`);
  });
  return (<div className={s.edit}><label>Name<input value={v.name} maxLength={60} onChange={e => set("name", e.target.value)} /></label>{n("max_sites", "Websites")}{n("posts_per_month", "Posts a month")}{n("ai_actions_per_day", "AI actions a day")}
    <label>Price, as text<input value={v.price_text || ""} maxLength={80} placeholder="Empty shows “Contact us”" onChange={e => set("price_text", e.target.value)} /></label>
    <label>Payment link<input type="url" value={v.pay_link || ""} placeholder="https://… from your payment provider" onChange={e => set("pay_link", e.target.value)} /></label>
    <label>Order in the list<input type="number" value={v.sort} onChange={e => set("sort", Math.trunc(Number(e.target.value) || 0))} /></label>
    <label className={s.check}><input type="checkbox" checked={v.public} onChange={e => set("public", e.target.checked)} />Show to customers</label>
    <div className={`btnrow ${s.wide}`}><button disabled={!!busy} onClick={save}>{isNew ? "Add plan" : "Save plan"}</button>
      {!isNew && !["internal", "trial"].includes(p.id) && <button className="linkbtn" disabled={!!busy} onClick={() => act("d" + p.id, async () => done((await supabase.from("plans").delete().eq("id", p.id)).error, `Plan “${p.name}” deleted.`))}>Delete plan</button>}</div></div>);
}
// The database refuses this page's data and every change to anybody who is not an administrator; hiding it here is only politeness.
export default function Admin() {
  const [d, setD] = useState<any>(null); const [plans, setPlans] = useState<Plan[]>([]); const [err, setErr] = useState<any>(null); const [no, setNo] = useState(false); const [q, setQ] = useState("");
  const load = useCallback(async () => {
    setErr(null); const me = await supabase.rpc("is_platform_admin"); if (me.error) return setErr(me.error); if (me.data !== true) return setNo(true);
    const [o, p] = await Promise.all([supabase.rpc("admin_overview"), supabase.from("plans").select("*").order("sort")]); if (o.error || p.error) return setErr(o.error || p.error);
    setPlans((p.data || []) as Plan[]); setD(o.data);
  }, []);
  useEffect(() => { load(); }, [load]); const { busy, act, bar } = useActions(load);
  const all: Customer[] = d?.customers || [], list = all.filter(c => (c.email + " " + c.sites.map(x => x.domain).join(" ")).toLowerCase().includes(q.trim().toLowerCase()));
  return (<Shell>
    <div className="pagehead"><h1>Customers and plans</h1></div>
    <p className="lede">Who uses the tool, how much, and on which plan.</p>
    {no ? <Empty title="For administrators only" text="Your login cannot open this page." /> : err ? <Notice kind="bad" raw={rawDb(err)} action={{ label: "Try again", onClick: load }}>{lacks41(err) ? NEEDS_41 : plainDb(err)}</Notice> : !d ? <Skeleton rows={3} h={120} /> : <div className="stack">
      {d.open_tables.length > 0 && <Notice kind="warn" raw={"Open to every account: " + d.open_tables.join(", ")}><b>Keep sign-up closed for now.</b> Some data can still be read by every login. Ask your web helper to run schema_v35.sql; until then new sign-ups are refused.</Notice>}
      <section className="panel"><h2>Customers ({all.length})</h2>
        <p className="muted" style={{ marginTop: 0 }}>Payments are not connected. When a customer has paid through your payment link, check the payment with your provider, then change their plan here by hand.</p>
        {all.length > 5 && <input type="search" aria-label="Search customers" placeholder="Search email or website" value={q} onChange={e => setQ(e.target.value)} style={{ width: "100%", maxWidth: 360 }} />}
        {!list.length && <p>{all.length ? "Nobody matches your search." : "No customers yet."}</p>}
        {list.map(c => <CustomerRow key={c.user_id + c.plan_id + c.status + c.trial_ends_at} c={c} plans={plans} busy={busy} act={act} />)}
        <p className="small muted" style={{ marginBottom: 0 }}>AI cost is what the usage log recorded this month, in US dollars{Number(d.ai_cost_no_site) > 0 ? `; another ${usd(d.ai_cost_no_site)} is not linked to a website` : ""}. Writing and pictures by the background worker are not in this log, so your provider’s bill is higher.</p></section>
      <section className="panel"><h2>Plans</h2><p className="muted" style={{ marginTop: 0 }}>An empty number means no limit. A new price or limit is used at once.</p>
        {plans.map(p => <details key={p.id} className={`fold ${s.cust}`}><summary><b>{p.name}</b> <span className="muted small">{planLine(p)}. {p.public ? p.price_text || "Contact us" : "Hidden from customers"}</span></summary><PlanForm key={JSON.stringify(p)} p={p} busy={busy} act={act} /></details>)}
        <details className={`fold ${s.cust}`}><summary>Add a plan</summary><PlanForm p={EMPTY} busy={busy} act={act} /></details></section>
    </div>}
    {bar}
  </Shell>);
}
