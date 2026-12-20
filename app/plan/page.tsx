"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import CreatePlanButton from "@/components/CreatePlanButton";
import SiteSelect from "@/components/SiteSelect";
import ReviewBanner from "@/components/ReviewBanner";
import StatusChip from "@/components/StatusChip";
import { supabase } from "@/lib/supabase";
import { PlanItem, confidenceLabel, isoDay, itemDay, mondayOf, niceDate, plainError, typeLabel, whyParts } from "@/lib/owner";
import { pickSite } from "@/lib/currentSite";
import { Empty, Next, Notice, Skeleton } from "@/components/ui";

export default function Plan() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState(""); const [rows, setRows] = useState<PlanItem[]>([]);
  const [view, setView] = useState<"week" | "month">("week"); const [off, setOff] = useState(0);
  const [max, setMax] = useState<number | null>(null); const [err, setErr] = useState(""); const [loading, setLoading] = useState(true);
  const cur = sites.find(s => s.id === site);

  useEffect(() => { supabase.from("sites").select("*").order("id").then(({ data }) => { const s = (data || []).filter((x: any) => x.active !== false); setSites(s); if (s.length) setSite(pickSite(s)); else setLoading(false); }); }, []);

  const range = useMemo(() => {
    const now = new Date();
    if (view === "week") { const a = mondayOf(now); a.setDate(a.getDate() + off * 7); const b = new Date(a); b.setDate(b.getDate() + 6); return { a, b, label: `Week of ${niceDate(isoDay(a))}` }; }
    const a = new Date(now.getFullYear(), now.getMonth() + off, 1); const b = new Date(a.getFullYear(), a.getMonth() + 1, 0);
    return { a, b, label: a.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) };
  }, [view, off]);

  const load = useCallback(async () => {
    if (!site) return; setLoading(true); setErr("");
    const from = isoDay(range.a), to = isoDay(range.b);
    const [p, s] = await Promise.all([
      supabase.from("content_plan").select("*").eq("site_id", site).gte("publish_date", from).lte("publish_date", to).order("publish_date", { ascending: true }).limit(200),
      supabase.from("site_settings_owner").select("max_posts_per_week").eq("site_id", site).maybeSingle()]);
    if (p.error) setErr(plainError(p.error)); setRows((p.data || []) as PlanItem[]); setMax(s.data?.max_posts_per_week ?? null); setLoading(false);
  }, [site, range]);
  useEffect(() => { load(); }, [load]);

  const shown = rows.filter(r => r.status !== "changed");
  const waiting = shown.filter(r => r.status === "suggested").length;

  return (<Shell>
    <div className="pagehead"><h1>Content plan</h1><span className="sp" />{sites.length > 1 && <SiteSelect sites={sites} value={site} onChange={setSite} />}</div>
    <p className="lede">The posts planned for your website, in date order. Topics marked “Waiting for your OK” need a decision from you.</p>
    <ReviewBanner site={cur} />
    <div className="panel" style={{ marginBottom: 14 }}>
      <div className="btnrow" style={{ justifyContent: "space-between" }}>
        <div className="tabbar" role="tablist" aria-label="Plan range">
          <button role="tab" aria-selected={view === "week"} className={view === "week" ? "on" : ""} onClick={() => { setView("week"); setOff(0); }}>Week</button>
          <button role="tab" aria-selected={view === "month"} className={view === "month" ? "on" : ""} onClick={() => { setView("month"); setOff(0); }}>Month</button></div>
        <div className="btnrow"><button onClick={() => setOff(off - 1)} aria-label="Earlier">‹ Earlier</button><b className="small" aria-live="polite">{range.label}</b><button onClick={() => setOff(off + 1)} aria-label="Later">Later ›</button></div></div>
      <p className="muted small" style={{ margin: "12px 0 0" }}>{max ? `Your plan suggests up to ${max} ${max === 1 ? "post" : "posts"} each week.` : "You have not chosen how many posts you want each week."} <Link href="/settings">Change this</Link>
        {waiting > 0 && <> · <b style={{ color: "var(--ink)" }}>{waiting} {waiting === 1 ? "topic is" : "topics are"} waiting for your OK.</b> <Link href="/today">Go to today's post</Link></>}</p>
    </div>
    {err && <Notice kind="warn">{err}</Notice>}
    {loading && <Skeleton rows={3} h={92} />}
    {!loading && !err && !shown.length && <Empty title={`No posts planned for this ${view}`} text="If you have not made a plan yet, start by uploading competitor files. If you have, try updating your plan or look at another week.">
      <div className="btnrow" style={{ justifyContent: "center" }}><Link href="/upload"><button className="pri">Upload competitor files</button></Link><CreatePlanButton site={site} label="Update my plan" /></div>
      <Next>The plan is ready 2 to 5 minutes after you ask for it. Topics then show up here and on Today's post.</Next></Empty>}
    <div className="stack">{shown.map(r => { const w = whyParts(r.why); const c = confidenceLabel(r.confidence); return (<div className="panel" key={r.id} style={{ padding: 16 }}>
      <div className="row" style={{ marginBottom: 4 }}><b>{niceDate(itemDay(r))}</b><span className="muted small">{typeLabel(r.post_type)}</span><span className="sp" /><StatusChip status={r.status} /></div>
      <div style={{ fontSize: 18, fontWeight: 600, fontFamily: "var(--serif)", lineHeight: 1.3 }}>{r.title}</div>
      <div className="small muted" style={{ marginTop: 4 }}>{w.reason || "DATA NOT AVAILABLE"}{c && <> · {c}</>}</div>
      {w.benefit && <div className="small" style={{ marginTop: 4 }}>How it helps: {w.benefit}</div>}
      {(r.status === "failed" || r.status === "skipped") && <div className="small" style={{ marginTop: 4, color: r.status === "failed" ? "var(--bad)" : "var(--mut)" }}>{r.reason || (r.status === "failed" ? "DATA NOT AVAILABLE" : "")}</div>}
      {r.status === "suggested" && <div className="small" style={{ marginTop: 8 }}><Link href="/today">Decide on this topic</Link></div>}
      {r.status === "in_review" && <div className="small" style={{ marginTop: 8 }}><Link href="/posts">Open the review screen</Link></div>}
    </div>); })}</div>
    {shown.length > 0 && <Next>Approved topics are written, then reviewed, then published on the planned date.</Next>}
  </Shell>);
}
