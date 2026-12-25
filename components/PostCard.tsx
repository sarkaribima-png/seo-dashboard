"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { isMedical } from "@/lib/owner";
import { plainDb, plainPostCheck, plainPostProblem, rawDb } from "@/lib/plainDb";
import { DayPlan, isUpdate, longDay, shortDay } from "@/lib/dates";
import { foreign, isRtl } from "@/lib/languages";
import { Post, Result, approveAndPublish, needsChangesText, rejectPost, rewritePost } from "@/lib/postActions";
import { Notice, Spinner } from "@/components/ui";

const css = "<style>body{font:16px/1.7 system-ui,sans-serif;max-width:720px;margin:20px auto;padding:0 16px;color:#222;overflow-wrap:anywhere}img{max-width:100%;height:auto;border-radius:8px}h1{font-size:28px;line-height:1.25}h2{margin-top:1.6em;font-size:21px}table{display:block;overflow-x:auto}</style>";
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;
export const postFacts = (p: Post) => [p.words ? `${Number(p.words).toLocaleString()} words` : "", (p.images || []).length ? n(p.images.length, "picture", "pictures") : ""].filter(Boolean).join(" · ");

// "Written in Hindi" and "Update of a live post": what makes this post different from a new English one.
export function PostTags({ post: p }: { post: Post }) {
  const l = foreign(p.language), up = isUpdate(p) && p.status !== "published";
  return <>{up && <><span className="pill warn">Update of a live post</span> </>}{l && <><span className="pill" style={{ background: "var(--bg)" }}>Written in {l}</span> </>}</>;
}
export const EditLink = ({ post: p }: { post: Post }) => <Link href={`/editor?post=${p.id}`} aria-label={`Edit: ${p.title}`}><button type="button" tabIndex={-1}>Edit</button></Link>;

// The post itself, exactly as written, in a sandboxed frame: nothing inside it can run or reach this page.
export function PostFrame({ post }: { post: Post }) {
  const [d, setD] = useState<any>(post.html != null ? post : null); const [err, setErr] = useState<any>(null);
  useEffect(() => {
    if (post.html != null) { setD(post); return; } let live = true;
    supabase.from("content_posts").select("html,meta_title,meta_description").eq("id", post.id).maybeSingle().then(({ data, error }) => { if (live) { setErr(error); setD(data); } });
    return () => { live = false; };
  }, [post.id, post.edited_at]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <Notice kind="bad" raw={rawDb(err)}>{plainDb(err, "The post could not be opened. Please try again in a minute.")}</Notice>;
  if (!d) return <p><Spinner label="Opening the post…" /></p>;
  return (<><iframe title={`The post: ${post.title}`} sandbox="" srcDoc={css + `<body dir="${isRtl(post.language) ? "rtl" : "ltr"}"><h1>${esc(post.title || "")}</h1>` + (d.html || "<p>This post has no text.</p>")} />
    <p className="small muted" style={{ margin: "0 0 12px" }}>On Google: <b>{d.meta_title || "no title yet"}</b>{d.meta_description ? <> · {d.meta_description}</> : null}</p></>);
}

type Act = (key: string, fn: () => Promise<Result>) => Promise<any>;
// One written post that waits for a decision. Read it, then approve, rewrite or reject. The only place where a post is approved.
export default function PostCard({ post: p, site, plan, act, busy }: { post: Post; site: any; plan: DayPlan; act: Act; busy: string }) {
  const [open, setOpen] = useState(false); const [read, setRead] = useState(false); const [chosen, setChosen] = useState("");
  const med = isMedical(site), who = site?.reviewer_name || "the doctor", ready = p.status === "draft", off = !!busy;
  const day = chosen && chosen >= plan.today ? chosen : plan.proposed[p.id] || plan.today, update = isUpdate(p), on = update ? day : plan.liveOn(day), today = on === plan.today;
  const why = needsChangesText(p) || plainPostProblem(p.error) || "It did not pass a quality check.";
  const checks = ready ? (p.issues || []).map(String).filter((i: string) => !/^(needs changes|live check)/i.test(i)).map(plainPostCheck) : [];
  const rewrite = <button disabled={off} onClick={() => act(`rewrite${p.id}`, () => rewritePost(p))}>{busy === `rewrite${p.id}` ? "Starting…" : "Rewrite"}</button>;
  const reject = <button disabled={off} onClick={() => act(`reject${p.id}`, () => rejectPost(p))}>Reject</button>;
  const edit_ = <EditLink post={p} />;
  const read_ = <button className={ready && !open ? "pri" : ""} aria-expanded={open} aria-label={`${open ? "Close" : ready ? "Read and approve" : "Read"}: ${p.title}`} onClick={() => setOpen(!open)}>{open ? "Close" : ready ? "Read and approve" : "Read"}</button>;
  const edit = site?.wp_base && p.wp_post_id ? `${String(site.wp_base).replace(/\/$/, "")}/wp-admin/post.php?post=${p.wp_post_id}&action=edit` : "";
  return (<li>
    <div className="item"><div className="txt"><div className="t">{p.title}</div>
      <div className="small muted">{!ready && <span className="pill warn">Needs changes</span>} <PostTags post={p} />{postFacts(p)}{!(p.images || []).length && <>{p.words ? " · " : ""}<span style={{ color: "var(--warn)" }}>no pictures</span></>}</div></div>
      {ready && <label className="day small">{update ? "Update the page on" : "Goes live on"}<input type="date" min={plan.today} value={day} onChange={e => setChosen(e.target.value)} aria-label={`${update ? "Update the page on" : "Goes live on"}, for: ${p.title}`} /></label>}
      <div className="btnrow">{!open && edit_}{!ready && !open && !update && rewrite}{read_}</div></div>
    {ready && on !== day && <p className="small" style={{ margin: "8px 0 0", color: "var(--warn)" }}>{longDay(day)} already has {plan.day <= 1 ? "a post" : `${plan.day} posts`}, your limit for one day. This post would go live on {longDay(on)}.</p>}
    {!ready && <p className="small" style={{ margin: "8px 0 0" }}><b>Why:</b> {why}</p>}
    {open && <div className="reader"><PostFrame post={p} />
      {!!checks.length && <p className="small" style={{ color: "var(--warn)" }}>Please double-check: {checks.join(" · ")}</p>}
      {edit && <p className="small"><a href={edit} target="_blank" rel="noreferrer">{p.edited_at ? "Set the main picture in WordPress" : "Change text or pictures in WordPress"}</a>{p.edited_at ? " (change the text here with Edit, or your new text is written over it)" : ""}</p>}
      {ready ? <div className="decide">
        {med && <><p style={{ margin: "0 0 4px" }}>You are approving this health post yourself.</p>
          <label className="tick small"><input type="checkbox" checked={read} onChange={e => setRead(e.target.checked)} /><span>Optional: {who} has personally read this post (adds “Medically reviewed by {who}” to the page)</span></label></>}
        <div className="btnrow" style={{ marginTop: 8 }}><button className="ok big" disabled={off} onClick={() => act(`approve${p.id}`, () => approveAndPublish(p, med && read, day, plan))}>{busy === `approve${p.id}` ? "Saving…" : update ? (today ? "Approve & update the live page" : `Approve - updates ${shortDay(on)}`) : today ? "Approve & publish today" : `Approve - goes live ${shortDay(on)}`}</button>{edit_}{!update && <>{rewrite}{reject}</>}</div>
        <p className="small muted" style={{ margin: "8px 0 0" }}>{update ? "The live page stays as it is until you approve this text. If you do not want the change, edit the text again." : today ? "It goes live a few minutes after you approve." : "It goes live by itself on that day. Until then you can take it back."} You can change the day at the top of this post.</p>
      </div> : <div className="decide"><p className="small" style={{ margin: "0 0 10px" }}>This post cannot be published as it is. {update ? "Edit it and save, then you can approve it." : "Edit it yourself and save, or press Rewrite for a new version."}</p><div className="btnrow">{edit_}{!update && <>{rewrite}{reject}</>}</div></div>}
    </div>}
  </li>);
}
