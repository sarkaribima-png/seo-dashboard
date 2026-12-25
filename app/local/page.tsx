"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import SitePage from "@/components/SitePage";
import ToolDown, { Part, downOf, partOf } from "@/components/ToolDown";
import useSites from "@/components/useSites";
import { Notice, Skeleton } from "@/components/ui";
import { callApi } from "@/lib/callApi";
import { isMedical } from "@/lib/owner";
import { plainDb, rawDb } from "@/lib/plainDb";
import { supabase } from "@/lib/supabase";
import css from "@/components/connect.module.css";

const PARTS = ["stats", "reviews", "performance", "posts", "health", "ranks"] as const; type PartName = (typeof PARTS)[number];
type Sent = { state: "waiting" | "draft" | "change" | "check"; message: string; findings?: string[] };
const STAGE: Record<string, [string, string]> = { needs_reply: ["warn", "Not answered"], draft: ["warn", "Draft waiting"], blocked: ["bad", "Draft needs changes"], failed: ["bad", "Could not be sent"], waiting_approval: ["ok", "Waiting for approval"], waiting_publish: ["ok", "Approved, on its way"], replied: ["ok", "Answered"], not_wanted: ["ok", "No answer needed"] };
const POST: Record<string, string> = { draft: "Draft", pending_approval: "Waiting for approval", approved: "Approved", scheduled: "Planned", publishing: "Going live", published: "Live on Google", failed: "Could not be sent", blocked: "Needs changes", cancelled: "Cancelled" };
const day = (d: any) => { const t = new Date(d); return d && !isNaN(+t) ? t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : ""; }, stars = (n: any) => (typeof n === "number" ? `${n} of 5 stars` : "No stars");
const pc = (x: any) => (typeof x === "number" ? `${Math.round(x * 100)}%` : "–");

function Outcome({ r }: { r: Sent | null }) {
  return r ? <Notice kind={r.state === "waiting" ? "ok" : "warn"}>{r.message}{!!r.findings?.length && <ul className={css.steps}>{r.findings.map((f, i) => <li key={i}>{f}</li>)}</ul>}</Notice> : null;
}

// Write, change, hand in. The approval itself only exists inside the Google Business tool.
function Writer({ site, kind, id, medical, rows, max, sent }: { site: string; kind: "reply" | "post"; id: any; medical?: boolean; rows: number; max: number; sent: () => void }) {
  const [text, setText] = useState(""); const [busy, setBusy] = useState(""); const [err, setErr] = useState(""); const [res, setRes] = useState<Sent | null>(null); const [open, setOpen] = useState(false); const ref = kind === "reply" ? { review_id: id } : { post_id: id };
  async function draft() { setBusy("draft"); setErr(""); setRes(null); const r = await callApi("/api/gmb", { site, do: `draft_${kind}`, ...ref }); setBusy(""); setOpen(true); if (r.ok) setText(r.data.data.text); else setErr(r.error); }
  async function send(accept = false) { setBusy("send"); setErr(""); const r = await callApi("/api/gmb", { site, do: `send_${kind}`, ...ref, text, accept }); setBusy(""); if (!r.ok) return setErr(r.error); setRes(r.data.data); if (["waiting", "draft"].includes(r.data.data.state)) { setOpen(false); sent(); } }
  return (<div className={css.write}>{err && <Notice kind="bad">{err}</Notice>}<Outcome r={res} />
    {open && <><label className="small">{kind === "reply" ? "Your answer" : "Text of the Google post"}<textarea rows={rows} value={text} maxLength={max} onChange={e => { setText(e.target.value); setRes(null); }} /></label>
      {kind === "reply" && medical && <p className="small muted" style={{ margin: 0 }}>Everyone can read this. Do not confirm that the person was a patient, and do not mention health details.</p>}</>}
    <div className="btnrow">{open && <button className="pri" disabled={!!busy || !text.trim()} onClick={() => send(res?.state === "check")}>{busy === "send" ? "Sending…" : res?.state === "check" ? "Send as it is" : "Send for approval"}</button>}
      {(open || !res) && <button disabled={!!busy} onClick={draft}>{busy === "draft" ? "Writing…" : open ? "New draft" : kind === "reply" ? "Draft a reply" : "Draft a Google post"}</button>}{!open && !res && kind === "reply" && <button className="linkbtn" onClick={() => setOpen(true)}>Write it myself</button>}</div>
    {open && <p className="small muted" style={{ margin: 0 }}>Approve it in the Google Business tool. Until then nothing is on Google.</p>}</div>);
}

export default function Local() {
  const s = useSites(), { site, cur } = s; const [p, setP] = useState<Partial<Record<PartName, Part>>>({}); const [all, setAll] = useState(false); const [arts, setArts] = useState<any[] | null>(null); const [artErr, setArtErr] = useState<any>(null); const [art, setArt] = useState(""); const run = useRef(0);
  const get = useCallback(async (v: PartName, quiet = false) => {
    const mine = run.current; if (!quiet) setP(x => ({ ...x, [v]: undefined })); const r = await callApi("/api/gmb", { site, do: v }); if (run.current !== mine) return;
    setP(x => ({ ...x, [v]: partOf(r) }));
  }, [site]);
  const start = useCallback(() => {
    if (!site) return; const mine = ++run.current; setP({}); setAll(false); setArt(""); setArts(null); PARTS.forEach(v => get(v));
    supabase.from("content_posts").select("id,title,published_at").eq("site_id", site).eq("status", "published").like("publish_url", "https://%").order("published_at", { ascending: false }).limit(30).then(({ data, error }) => { if (run.current === mine) { setArtErr(error); setArts(data || []); } });
  }, [site, get]);
  useEffect(start, [start]);
  const down = downOf(PARTS.map(v => p[v]));
  const part = (v: PartName, body: (d: any) => React.ReactNode) => (p[v]?.error ? <Notice kind="bad" action={{ label: "Try again", onClick: () => get(v) }}>{p[v]!.error}</Notice> : p[v]?.data ? body(p[v]!.data) : <Skeleton rows={1} h={90} />);
  const st = p.stats?.data?.reviews;

  return (<SitePage s={s} title="Google Business" lede="Your reviews, posts and numbers on Google Maps. Nothing goes live from here: you approve it in the Google Business tool.">
    {down ? <ToolDown p={down} retry={start} title="Connect your Google Business tool first" text="Then you can answer reviews, make Google posts from your articles and see calls and directions here." /> : <div className="stack">
      {part("stats", d => <>{d.suspended && <Notice kind="bad">Google has suspended this business profile, or a case is open. Look in the Google Business tool.</Notice>}
        <div className={css.tiles}><div className={css.tile}><span>Rating</span><b>{typeof st?.avgRating === "number" ? st.avgRating.toFixed(1) : "No data"}</b><span>{typeof st?.total === "number" ? `from ${st.total.toLocaleString()} reviews` : ""}</span></div><div className={css.tile}><span>To answer</span><b>{st?.unreplied ?? "–"}</b><span>reviews without an answer</span></div>
          {(p.performance?.data?.hasData ? p.performance.data.kpis : []).filter((k: any) => ["calls", "websiteClicks", "directions", "impressionsTotal"].includes(k.key)).map((k: any) => <div key={k.key} className={css.tile}><span>{k.label}</span><b>{Number(k.total).toLocaleString()}</b><span>{typeof k.deltaPct === "number" ? `${k.delta >= 0 ? "Up" : "Down"} ${Math.abs(Math.round(k.deltaPct * 100))}%` : "in 28 days"}</span></div>)}</div></>)}
      {p.performance?.error && <Notice kind="bad" action={{ label: "Try again", onClick: () => get("performance") }}>{p.performance.error}</Notice>}
      {p.performance?.data && (p.performance.data.hasData ? <p className="small muted">Views, calls, clicks and directions: {day(p.performance.data.from)} to {day(p.performance.data.to)}, compared with the 28 days before.</p> : <p className="small muted">Google has not delivered calls, clicks and views for this location yet.</p>)}

      <section className="panel"><h2>Reviews</h2>{part("reviews", d => { const l: any[] = d.reviews, shown = all ? l : l.slice(0, 5); return !l.length ? <p className="small muted">No reviews yet.</p> : <><ul className={css.plain}>{shown.map(r => { const [tone, label] = STAGE[r.stage] || ["warn", "Not answered"]; return (<li key={`${site}${r.id}`}>
          <div className="btnrow"><b>{r.name || "Anonymous"}</b><span>{stars(r.rating)}</span><span className="muted">{day(r.at)}</span><span className={`pill ${tone}`}>{label}</span></div>
          <p className={css.quote}>{r.text || <span className="muted">No text, only stars.</span>}</p>
          {r.reply && <details className="fold"><summary>Your answer</summary><p className={css.quote}>{r.reply}</p></details>}
          {["needs_reply", "draft", "blocked"].includes(r.stage) && <Writer site={site} kind="reply" id={r.id} medical={isMedical(cur)} rows={5} max={3900} sent={() => get("stats", true)} />}</li>); })}</ul>{l.length > 5 && <button className="linkbtn" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${l.length}`}</button>}</>; })}</section>

      <section className="panel"><h2>Make a Google post</h2><p className="small muted" style={{ marginTop: 0 }}>A short text with a link to one of your live articles.</p>
        {artErr ? <Notice kind="bad" raw={rawDb(artErr)}>{plainDb(artErr, "Your articles could not be loaded.")}</Notice> : !arts ? <Skeleton rows={1} h={42} /> : !arts.length ? <p className="small muted">No article is live yet. Approve one under My posts first.</p> : <><select className="siteselect" aria-label="Article" value={art} onChange={e => setArt(e.target.value)}><option value="">Choose an article…</option>{arts.map(a => <option key={a.id} value={a.id}>{a.title}</option>)}</select>{art && <Writer key={`${site}${art}`} site={site} kind="post" id={Number(art)} rows={7} max={1500} sent={() => get("posts", true)} />}</>}
        <details className="fold" style={{ marginTop: 12 }}><summary>Latest Google posts</summary>{part("posts", d => d.posts.length ? <ul className={css.plain}>{d.posts.map((x: any) => <li key={x.id}><span className="chip">{POST[x.status] || x.status}</span> <span className="muted">{day(x.at)}</span><p className={css.quote}>{x.text}</p></li>)}</ul> : <p className="small muted">{d.elsewhere ? "The posts on Google were made outside this tool." : "No posts yet."}</p>)}</details></section>

      <div className={css.two}><section className="panel"><h2>Profile check</h2>{part("health", d => <><p style={{ margin: 0 }}><b>{d.score?.passed ?? "–"} of {d.score?.total ?? "–"}</b> points are fine.</p>{d.open.length ? <ul className={css.plain}>{d.open.slice(0, 5).map((x: any, i: number) => <li key={i}><b>{x.title}</b><div className="muted">{x.detail}</div></li>)}</ul> : <p className="small muted">Nothing to fix.</p>}</>)}</section>
        <section className="panel"><h2>Position on Google Maps</h2>{part("ranks", d => !d.keywords.length ? <p className="small muted">{d.set_up ? "No finished check with real Google Maps data yet." : "Set up a rank check for this location in the Google Business tool to see it here."}</p> : <div className="tw"><table><thead><tr><th>Search</th><th>Average</th><th>In the top 3</th></tr></thead><tbody>{d.keywords.map((k: any) => <tr key={k.keyword}><td>{k.keyword}<div className="small muted">{day(k.at)}</div></td><td>{typeof k.average === "number" ? k.average.toFixed(1) : "–"}</td><td>{pc(k.top3)}</td></tr>)}</tbody></table></div>)}</section></div>
    </div>}
  </SitePage>);
}
