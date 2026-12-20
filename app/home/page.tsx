"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import CreatePlanButton from "@/components/CreatePlanButton";
import { Next, Skeleton, Notice } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";
import { isMedical, isoDay } from "@/lib/owner";

type Snap = { uploads: number; planned: number; waiting: number; toReview: number; drafts: number; approved: number; attention: number; failedLoad: boolean };

// Home only reads. It looks at four things and points to the one that matters most right now.
export default function Home() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState(""); const [snap, setSnap] = useState<Snap | null>(null); const [loading, setLoading] = useState(true);
  const cur = sites.find(s => s.id === site);

  useEffect(() => { supabase.from("sites").select("*").order("id").then(({ data }) => { const s = (data || []).filter((x: any) => x.active !== false); setSites(s); if (s.length) setSite(pickSite(s)); else setLoading(false); }); }, []);
  useEffect(() => {
    if (!site) return; let live = true; setLoading(true);
    (async () => {
      const since = isoDay(new Date(Date.now() - 14 * 864e5));
      const n = (r: any) => (r.error ? null : r.count || 0);
      const [up, pl, wt, dr, ap, st] = await Promise.all([
        supabase.from("competitor_uploads").select("id", { count: "exact", head: true }).eq("site_id", site).in("status", ["done", "partial"]),
        supabase.from("content_plan").select("id", { count: "exact", head: true }).eq("site_id", site).gte("week_start", since).neq("status", "changed"),
        supabase.from("content_plan").select("id", { count: "exact", head: true }).eq("site_id", site).gte("week_start", since).eq("status", "suggested"),
        supabase.from("content_posts").select("id,reviewed_at").eq("site_id", site).eq("status", "draft").limit(200),
        supabase.from("content_posts").select("id", { count: "exact", head: true }).eq("site_id", site).eq("status", "approved"),
        (async () => { try { const { data: ses } = await supabase.auth.getSession(); const r = await fetch("/api/status?site=" + encodeURIComponent(site), { headers: { Authorization: `Bearer ${ses.session?.access_token}` } }); const j = await r.json(); return r.ok ? (j.attention || []).length : null; } catch { return null; } })()]);
      if (!live) return;
      const drafts = (dr.data || []) as any[];
      setSnap({ uploads: n(up) ?? 0, planned: n(pl) ?? 0, waiting: n(wt) ?? 0, drafts: drafts.length, toReview: drafts.filter(d => !d.reviewed_at).length, approved: n(ap) ?? 0, attention: (st as number | null) ?? 0,
        failedLoad: [up, pl, wt, dr, ap].some((r: any) => r.error) });
      setLoading(false);
    })();
    return () => { live = false; };
  }, [site]);

  const med = isMedical(cur); const who = cur?.reviewer_name || "the doctor";
  type Step = { key: string; title: string; text: string; href?: string; cta?: string; next: string; done: boolean; plan?: boolean };
  const steps: Step[] = snap ? [
    { key: "up", done: snap.uploads > 0, title: "Upload competitor files", text: "Add the exports from your SEO tools so the plan is based on real data.", href: "/upload", cta: "Upload competitor files",
      next: "We read the file, tell you how many rows were used or skipped, and then you can make your plan." },
    { key: "plan", done: snap.planned > 0, plan: true, title: "Create your content plan", text: "Turn your files into a list of post topics for the next four weeks.",
      next: "The plan appears in about 2 to 5 minutes. Then you choose which topics to approve." },
    { key: "ok", done: snap.planned > 0 && snap.waiting === 0, title: "Approve today's topic", text: `${snap.waiting} ${snap.waiting === 1 ? "topic is" : "topics are"} waiting for your OK.`, href: "/today", cta: "Look at today's post",
      next: "The post is written, then " + (med ? who + " reviews it, then it is published." : "you read it, then it is published.") },
    { key: "rev", done: snap.toReview === 0, title: med ? `Review written posts` : "Read written posts", text: `${snap.toReview} written ${snap.toReview === 1 ? "post is" : "posts are"} waiting to be read.`, href: "/posts", cta: "Review posts",
      next: "Once approved, the post goes live on your site. You can take an approved post back until it is published." },
  ] : [];
  // Priority: setup first, then things waiting for a person, then everything else.
  const nowStep = snap ? (!steps[0].done ? steps[0] : !steps[1].done ? steps[1] : snap.toReview > 0 ? steps[3] : snap.waiting > 0 ? steps[2] : null) : null;

  return (<Shell>
    <div className="pagehead"><h1>Home</h1><span className="sp" />{sites.length > 1 && <SiteSelect sites={sites} value={site} onChange={setSite} />}</div>
    <p className="lede">{cur?.domain ? <>Working on <b style={{ color: "var(--ink)" }}>{cur.domain}</b>. </> : null}Here is the one thing to do next.</p>

    {loading && <Skeleton rows={2} h={110} />}
    {!loading && !site && <div className="panel hero"><h2 style={{ fontFamily: "var(--serif)", fontSize: 21 }}>No website added yet</h2><p className="muted">Ask your web helper to add your website. Then this page will show what to do next.</p></div>}
    {snap && !loading && (<div className="stack">
      {snap.failedLoad && <Notice kind="warn">Some numbers could not be loaded, so this page may not be complete. Refresh in a minute.</Notice>}
      {snap.attention > 0 && <Notice kind="bad"><b>{snap.attention} {snap.attention === 1 ? "task needs" : "tasks need"} your attention.</b> Something did not finish. <Link href="/status">See why and what to do</Link></Notice>}

      {nowStep ? (<div className="panel hero">
        <span className="chip" style={{ color: "var(--acc)" }}>Best next step</span>
        <h2 style={{ fontFamily: "var(--serif)", fontSize: 24, margin: "10px 0 6px" }}>{nowStep.title}</h2>
        <p style={{ margin: "0 0 16px" }}>{nowStep.text}</p>
        <div className="btnrow">{nowStep.plan ? <CreatePlanButton site={site} label="Create my plan" /> : <Link href={nowStep.href!}><button className="pri big">{nowStep.cta}</button></Link>}</div>
        <Next>{nowStep.next}</Next>
      </div>) : (<div className="panel hero" style={{ borderLeftColor: "var(--ok)" }}>
        <span className="chip" style={{ color: "var(--ok)" }}>All caught up</span>
        <h2 style={{ fontFamily: "var(--serif)", fontSize: 24, margin: "10px 0 6px" }}>Nothing needs you right now</h2>
        <p style={{ margin: 0 }}>{snap.approved ? `${snap.approved} approved ${snap.approved === 1 ? "post is" : "posts are"} lined up to go live.` : "There are no posts waiting for you."}</p>
        <Next>New topics appear in your content plan as they are ready. Come back any time.</Next>
        <div className="btnrow" style={{ marginTop: 14 }}><Link href="/plan"><button>See the content plan</button></Link></div>
      </div>)}

      <div className="panel"><h2>Where things stand</h2>
        <ol className="steps">{steps.map(s => (<li key={s.key} className={s.done ? "done" : s === nowStep ? "now" : ""}>
          <span className="dot" aria-hidden="true">{s.done ? "✓" : ""}</span>
          <div style={{ flex: 1 }}><b>{s.title}</b><div className="muted small">{s.done ? "Done" : s.text}</div></div>
          {s.href && !s.done && <Link href={s.href} className="small">Open</Link>}</li>))}</ol></div>
    </div>)}
  </Shell>);
}
