"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import PostCard, { PostFrame, postFacts } from "@/components/PostCard";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";
import { Empty, Next, Notice, Skeleton, useActions } from "@/components/ui";
import { plainDb, plainPostProblem, rawDb } from "@/lib/plainDb";
import { dayPlan, longDay, paceOf } from "@/lib/dates";
import { Post, restorePost, startPublish, startWrite, takeBack } from "@/lib/postActions";

const TAB: Record<string, string> = { draft: "Ready to read", needs_changes: "Needs changes", approved: "Approved", published: "Live", rejected: "Rejected", all: "All" };
const PILL: Record<string, [string, string]> = { approved: ["Approved, going live soon", "ok"], published: ["Live on your site", "ok"], rejected: ["Rejected", "bad"] };

// Every post of one website. The daily work happens on "My posts"; the buttons here are the same ones.
export default function Posts() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState(""); const [posts, setPosts] = useState<Post[]>([]);
  const [filter, setFilter] = useState("draft"); const [open, setOpen] = useState<number | null>(null); const [loading, setLoading] = useState(true); const [err, setErr] = useState<any>(null); const [own, setOwn] = useState<any>(null);
  const cur = sites.find(s => s.id === site);
  useEffect(() => { supabase.from("sites").select("*").order("id").then(({ data }) => { setSites(data || []); if (data?.length) setSite(pickSite(data)); else setLoading(false); }); }, []);
  const load = useCallback(async () => {
    if (!site) return;
    const [{ data, error }, o] = await Promise.all([supabase.from("content_posts").select("*").eq("site_id", site).order("created_at", { ascending: false }).limit(100), supabase.from("site_settings_owner").select("*").eq("site_id", site).maybeSingle()]);
    setOwn(o.data); setErr(error); setPosts((data || []) as Post[]); setLoading(false);
  }, [site]);
  useEffect(() => { load(); }, [load]);
  const { busy, act, bar } = useActions(load);

  const approved = posts.filter(p => p.status === "approved"); const pace = paceOf(own, cur), plan = dayPlan(approved, posts, posts.filter(p => p.status === "draft"), pace);
  const inTab = (p: Post, f: string) => f === "all" || p.status === f || (f === "needs_changes" && p.status === "failed"), shown = posts.filter(p => inTab(p, filter));
  const wp = cur?.wp_base ? String(cur.wp_base).replace(/\/$/, "") : "";
  return (<Shell><div className="haste">
    {bar}
    <div className="pagehead"><h1>All posts</h1><span className="sp" /><SiteSelect sites={sites} value={site} onChange={s => { setSite(s); setLoading(true); }} /></div>
    <p className="lede">Every post of this website, by stage. You read and approve every post; {pace.day} a day can go live.</p>
    {err && <Notice kind="bad" raw={rawDb(err)}>{plainDb(err)}</Notice>}
    <div className="panel" style={{ marginBottom: 14 }}>
      <div className="btnrow"><button disabled={!!busy} onClick={() => act("write", () => startWrite(site))}>{busy === "write" ? "Starting…" : "Write approved topics now"}</button><button disabled={!!busy} onClick={() => act("publish", () => startPublish(site))}>{busy === "publish" ? "Starting…" : "Publish approved posts now"}</button></div>
      <Next>Posts are normally written and published for you on a schedule. These buttons only make it happen sooner.</Next></div>
    <div className="tabbar" role="tablist" aria-label="Show posts" style={{ marginBottom: 14 }}>{Object.keys(TAB).map(s => <button key={s} role="tab" aria-selected={filter === s} className={filter === s ? "on" : ""} onClick={() => setFilter(s)}>{TAB[s]} ({posts.filter(p => inTab(p, s)).length})</button>)}</div>
    {loading && <Skeleton rows={2} h={130} />}
    {!!shown.length && <div className="panel"><ul className="list" style={{ marginTop: 0 }}>{shown.map(p => ["draft", "needs_changes", "failed"].includes(p.status)
      ? <PostCard key={p.id} post={p} site={cur} plan={plan} act={act} busy={busy} />
      : (<li key={p.id}><div className="item"><div className="txt"><div className="t">{p.title}</div>
          <div className="small muted"><span className={`pill ${PILL[p.status]?.[1] || "warn"}`}>{p.status === "approved" ? `Approved, goes live ${longDay(plan.approvedOn[p.id])}` : PILL[p.status]?.[0] || "In progress"}</span> {postFacts(p)}{p.status === "published" && (p.doctor_confirmed ? " · doctor confirmed" : "")}</div>
          {plainPostProblem(p.error) && p.status === "approved" && <div className="small down">{plainPostProblem(p.error)}</div>}</div>
          <div className="btnrow">
            {p.publish_url && <a className="small" target="_blank" rel="noreferrer" href={p.publish_url}>Open the live page</a>}
            {wp && p.wp_post_id && <a className="small" target="_blank" rel="noreferrer" href={`${wp}/wp-admin/post.php?post=${p.wp_post_id}&action=edit`}>Edit in WordPress</a>}
            <button aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? "Close" : "Read"}</button>
            {p.status === "approved" && <button disabled={!!busy} onClick={() => act(`b${p.id}`, () => takeBack(p))}>Take back</button>}
            {p.status === "rejected" && <button disabled={!!busy} onClick={() => act(`r${p.id}`, () => restorePost(p))}>Put back</button>}</div></div>
          {open === p.id && <div className="reader"><PostFrame post={p} /></div>}</li>))}</ul></div>}
    {!loading && !err && !shown.length && <Empty title={filter === "draft" ? "No posts are waiting to be read" : "No posts here"} text="Posts appear here as they move along.">
      <div className="btnrow" style={{ justifyContent: "center" }}><Link href="/home"><button className="pri">Go to My posts</button></Link></div></Empty>}
  </div></Shell>);
}
