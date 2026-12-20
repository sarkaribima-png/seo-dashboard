"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";
import { Empty, Next, Notice, Skeleton, plainRun, useConfirm, useFlash } from "@/components/ui";
import { plainDb } from "@/lib/plainDb";

const css = "<style>body{font:16px/1.7 system-ui,sans-serif;max-width:720px;margin:20px auto;padding:0 16px;color:#222}img{max-width:100%;height:auto;border-radius:8px}h2{margin-top:1.6em}</style>";

export default function Posts() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState(""); const [posts, setPosts] = useState<any[]>([]);
  const [filter, setFilter] = useState("draft"); const [open, setOpen] = useState<number | null>(null); const [email, setEmail] = useState(""); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState("");
  const { flash, show, clear } = useFlash(); const [confirm, dialog] = useConfirm();
  const cur = sites.find(s => s.id === site);

  useEffect(() => {
    supabase.from("sites").select("*").order("id").then(({ data }) => { setSites(data || []); if (data?.length) setSite(pickSite(data)); });
    supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email || ""));
  }, []);
  const [loadFailed, setLoadFailed] = useState(false);
  const load = useCallback(async () => {
    if (!site) return;
    const { data, error } = await supabase.from("content_posts").select("*").eq("site_id", site).order("created_at", { ascending: false }).limit(100);
    if (error) { setLoadFailed(true); show("bad", plainDb(error)); } else setLoadFailed(false); setPosts(data || []); setLoading(false);
  }, [site, show]);
  useEffect(() => { load(); }, [load]);

  async function run(command: string) {
    setBusy(command); clear();
    try {
      const { data } = await supabase.auth.getSession();
      const r = await fetch("/api/content-run", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify({ site, command }) });
      const j = await r.json().catch(() => ({})); const m = j.message || j.error || "";
      show(r.ok ? "ok" : "bad", r.ok ? (command === "write" ? "Started. New drafts will appear in Waiting for review in a few minutes." : "Started. Approved posts are being published. This takes a few minutes.") : plainRun(m));
    } catch { show("bad", "We could not reach the server. Check your internet connection and try again."); }
    setBusy("");
  }
  const upd = async (p: any, patch: any, okMsg: string, undoPatch?: any, undoMsg?: string) => {
    const { error } = await supabase.from("content_posts").update(patch).eq("id", p.id);
    if (error) { show("bad", "That did not save. Nothing was changed. Please try again in a minute."); return; }
    show("ok", okMsg, undoPatch ? async () => { const u = await supabase.from("content_posts").update(undoPatch).eq("id", p.id); if (u.error) show("bad", "We could not undo that. Please try again."); else { show("ok", undoMsg || "Undone."); load(); } } : undefined); load();
  };
  async function review(p: any) {
    const who = cur?.reviewer_name || "the reviewer";
    if (!(await confirm({ title: "Mark this post as reviewed?", yes: "Yes, I have read it", body: <>This records that <b>{who}</b> has read “{p.title}” and found it accurate. Only say yes if that is true.</> }))) return;
    upd(p, { reviewed_by: email, reviewed_email: email, reviewed_at: new Date().toISOString() }, "Marked as reviewed. You can now approve it to publish.", { reviewed_by: null, reviewed_email: null, reviewed_at: null }, "Review mark removed.");
  }
  async function approve(p: any) {
    if (cur?.reviewer_required && !p.reviewed_at) { show("warn", `This post needs ${cur?.reviewer_name || "the reviewer"} to read it first. Choose “Mark as reviewed” and then approve it.`); return; }
    if (!(await confirm({ title: "Approve this post to publish?", yes: "Approve", body: <>“{p.title}” will go live on your site, about {cur?.posts_per_day || 1} post per day. You can take it back any time before it is published.</> }))) return;
    upd(p, { status: "approved", approved_at: new Date().toISOString() }, "Approved. It will be published soon.", { status: "draft", approved_at: null }, "Taken back. The post is waiting for review again.");
  }
  async function reject(p: any) {
    if (!(await confirm({ title: "Reject this post?", yes: "Reject post", danger: true, body: <>“{p.title}” will not be published. You can undo this straight afterwards.</> }))) return;
    upd(p, { status: "rejected" }, "Rejected. This post will not be published.", { status: "draft" }, "Put back. The post is waiting for review again.");
  }
  async function unapprove(p: any) { upd(p, { status: "draft", approved_at: null }, "Taken back. The post is waiting for review again.", { status: "approved", approved_at: p.approved_at || new Date().toISOString() }, "Approved again."); }

  const TAB: Record<string, string> = { draft: "Waiting for review", approved: "Approved", published: "Live", rejected: "Rejected", all: "All" };
  const SL: Record<string, { t: string; k: string }> = { draft: { t: "Waiting for review", k: "warn" }, approved: { t: "Approved, going live soon", k: "ok" }, published: { t: "Live on your site", k: "ok" }, rejected: { t: "Rejected", k: "bad" } };
  const shown = posts.filter(p => filter === "all" || p.status === filter);
  const count = (s: string) => posts.filter(p => s === "all" || p.status === s).length;
  return (<Shell>
    {dialog}
    <div className="pagehead"><h1>Posts to review</h1><span className="sp" /><SiteSelect sites={sites} value={site} onChange={s => { setSite(s); setLoading(true); }} /></div>
    <p className="lede">Read each written post. {cur?.reviewer_name ? `${cur.reviewer_name} marks it as reviewed, then ` : "Mark it as reviewed, then "}approve it. Approved posts go live at {cur?.posts_per_day || 1} post per day.</p>
    {flash && <Notice kind={flash.kind} action={flash.undo ? { label: "Undo", onClick: () => { const u = flash.undo!; clear(); u(); } } : undefined}>{flash.text}</Notice>}
    <div className="panel" style={{ marginBottom: 14 }}>
      <div className="btnrow"><button disabled={!!busy} onClick={() => run("write")}>{busy === "write" ? "Starting…" : "Write new drafts now"}</button><button disabled={!!busy} onClick={() => run("publish")}>{busy === "publish" ? "Starting…" : "Publish approved posts now"}</button></div>
      <Next>Drafts are normally written and published for you on a schedule. These buttons only make it happen sooner.</Next></div>
    <div className="tabbar" role="tablist" aria-label="Show posts" style={{ marginBottom: 14 }}>{Object.keys(TAB).map(s => <button key={s} role="tab" aria-selected={filter === s} className={filter === s ? "on" : ""} onClick={() => setFilter(s)}>{TAB[s]} ({count(s)})</button>)}</div>
    {loading && <Skeleton rows={2} h={130} />}
    <div className="stack">{shown.map(p => { const st = SL[p.status] || { t: "In progress", k: "warn" }; return (<div className="panel" key={p.id} style={{ padding: 16 }}>
      <div className="row" style={{ marginBottom: 6 }}><b style={{ fontFamily: "var(--serif)", fontSize: 18, lineHeight: 1.3, flex: 1, minWidth: 200 }}>{p.title}</b><span className={`pill ${st.k}`}>{st.t}</span></div>
      <div className="small muted">{p.words} words (aim {p.target_words || "–"}) · reading grade {p.grade} · {(p.images || []).length} {(p.images || []).length === 1 ? "picture" : "pictures"} · {p.reviewed_at ? `read by ${p.reviewed_by}, ${new Date(p.reviewed_at).toLocaleString()}` : "not read yet"}</div>
      {!!(p.issues || []).length && <div className="small" style={{ color: "var(--warn)", marginTop: 6 }}>Please double-check: {(p.issues || []).join(" · ")}</div>}
      {p.error && <div className="small down" style={{ marginTop: 6 }}>Problem: {p.error}</div>}
      <div className="small muted" style={{ marginTop: 6 }}>Google title: {p.meta_title || "–"}<br />Google description: {p.meta_description || "–"}</div>
      <div className="btnrow" style={{ marginTop: 12 }}>
        <button onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}>{open === p.id ? "Hide post" : "Read post"}</button>
        {cur?.wp_base && p.wp_post_id && p.status !== "published" && <a className="small" target="_blank" rel="noreferrer" href={`${cur.wp_base.replace(/\/$/, "")}/?p=${p.wp_post_id}&preview=true`}>Preview on your site</a>}
        {cur?.wp_base && p.wp_post_id && <a className="small" target="_blank" rel="noreferrer" href={`${cur.wp_base.replace(/\/$/, "")}/wp-admin/post.php?post=${p.wp_post_id}&action=edit`}>Edit in WordPress</a>}
        {p.publish_url && <a className="small" target="_blank" rel="noreferrer" href={p.publish_url}>View live</a>}
        <span className="sp" />
        {p.status === "draft" && <>{!p.reviewed_at && <button onClick={() => review(p)}>Mark as reviewed</button>}<button className="ok" onClick={() => approve(p)}>Approve to publish</button><button onClick={() => reject(p)}>Reject</button></>}
        {p.status === "approved" && <button onClick={() => unapprove(p)}>Take back</button>}
      </div>
      {p.status === "draft" && <Next>{p.reviewed_at ? "Approve to publish it. It then goes live on your site." : `Read the post, then ${cur?.reviewer_name || "the reviewer"} marks it as reviewed, then you approve it, then it is published.`}</Next>}
      {p.status === "approved" && <Next>It will be published soon. Until then you can take it back.</Next>}
      {open === p.id && <iframe title={`Preview of ${p.title}`} sandbox="" srcDoc={css + `<h1>${p.title.replace(/</g, "&lt;")}</h1>` + p.html} style={{ width: "100%", height: 560, marginTop: 12, border: "1px solid var(--line)", borderRadius: 8, background: "#fff" }} />}
    </div>); })}</div>
    {!loading && !loadFailed && !shown.length && <Empty title={filter === "draft" ? "No posts are waiting for review" : "No posts here yet"} text={filter === "draft" ? "When a topic you approve has been written, the post shows up here for you to read." : "Posts appear here as they move along."}>
      <div className="btnrow" style={{ justifyContent: "center" }}><Link href="/today"><button className="pri">Go to today's post</button></Link></div></Empty>}
  </Shell>);
}
