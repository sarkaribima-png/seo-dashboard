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
    <div className="row"><h1 style={{ margin: 0 }}>Content plan</h1><span className="sp" /><CreatePlanButton site={site} label="Update my plan" />{sites.length > 1 && <SiteSelect sites={sites} value={site} onChange={setSite} />}</div>
    <ReviewBanner site={cur} />
    <div className="row tabs">
      <button className={view === "week" ? "on" : ""} onClick={() => { setView("week"); setOff(0); }}>This week</button>
      <button className={view === "month" ? "on" : ""} onClick={() => { setView("month"); setOff(0); }}>This month</button>
      <span className="sp" /><button onClick={() => setOff(off - 1)} aria-label="Earlier">‹ Earlier</button><b className="small">{range.label}</b><button onClick={() => setOff(off + 1)} aria-label="Later">Later ›</button></div>
    <p className="muted small">{max ? `Your plan suggests up to ${max} ${max === 1 ? "post" : "posts"} each week.` : "You have not chosen how many posts you want each week."} <Link href="/settings">Change this</Link>
      {waiting > 0 && <> · <b>{waiting} {waiting === 1 ? "topic is" : "topics are"} waiting for your OK.</b> <Link href="/today">Go to today's post</Link></>}</p>
    {err && <div className="card" style={{ marginBottom: 14, borderColor: "var(--warn)" }}>{err}</div>}
    {loading && <p className="muted">Loading…</p>}
    {!loading && !err && !shown.length && <div className="card muted">No posts are planned for this {view}. New suggestions appear here once they are ready.</div>}
    {shown.map(r => { const w = whyParts(r.why); const c = confidenceLabel(r.confidence); return (<div className="card" key={r.id} style={{ marginBottom: 10 }}>
      <div className="row" style={{ marginBottom: 4 }}><b>{niceDate(itemDay(r))}</b><span className="muted small">{typeLabel(r.post_type)}</span><span className="sp" /><StatusChip status={r.status} /></div>
      <div style={{ fontSize: 17, fontWeight: 600 }}>{r.title}</div>
      <div className="small muted" style={{ marginTop: 4 }}>{w.reason || "DATA NOT AVAILABLE"}{c && <> · {c}</>}</div>
      {w.benefit && <div className="small" style={{ marginTop: 4 }}>Benefit: {w.benefit}</div>}
      {(r.status === "failed" || r.status === "skipped") && <div className="small" style={{ marginTop: 4, color: r.status === "failed" ? "var(--bad)" : "var(--mut)" }}>{r.reason || (r.status === "failed" ? "DATA NOT AVAILABLE" : "")}</div>}
      {r.status === "in_review" && <div className="small" style={{ marginTop: 4 }}><Link href="/posts">Open the review screen</Link></div>}
    </div>); })}
  </Shell>);
}
