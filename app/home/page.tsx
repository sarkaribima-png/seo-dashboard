"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import PostCard, { EditLink, PostTags } from "@/components/PostCard";
import FileUpload from "@/components/FileUpload";
import FocusWords from "@/components/FocusWords";
import { Empty, Notice, Skeleton, Spinner, useActions } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";
import { Pace, dayPlan, isUpdate, istDay, longDay, paceOf } from "@/lib/dates";
import { PlanItem, confidenceLabel, whyParts } from "@/lib/owner";
import { LATEST_SQL, needsLatestSql, isBusyNote, plainDb, plainPostProblem, rawDb } from "@/lib/plainDb";
import { Post, Result, clearRun, getRun, prepare, retryWriting, savePace, skipTopic, startPlan, startPublish, startWrite, stopWriting, takeBack, writeOwnTopic, writeTopic } from "@/lib/postActions";

const MIN = 60_000, SHOW = 5;
const V40 = "edited_at,language,", POST_COLS = "publish_on," + V40 + "id,site_id,idea_id,title,status,words,images,issues,error,approved_at,published_at,publish_url,wp_post_id,created_at";
type Idea = { id: number; title: string; status: string; error: string | null; attempts: number | null; decided_at: string | null };
type Data = { site: string; topics: PlanItem[]; stopped: PlanItem[]; ideas: Idea[]; startedAt: Record<number, number>; toRead: Post[]; approved: Post[]; live: Post[]; status: any[]; today: Post[]; files: any[]; hasFiles: boolean; newestPlan: number; own: any; oldDb: any; error: any };

const mins = (ms: number) => Math.max(1, Math.round(ms / MIN));
const ago = (ms: number) => { const m = mins(ms); return m < 90 ? `${m} ${m === 1 ? "minute" : "minutes"}` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`; };
// First sentences that carry a fact, kept short. "We have no page on this topic yet." is true for every suggestion, so it says nothing here.
const shortWhy = (why: any) => {
  const all = (whyParts(why).reason.match(/[^.!?]+(?:[.!?](?!\s|$)[^.!?]*)*[.!?]*\s*/g) || []).map(s => s.trim()).filter(s => s && !/^we have no page on this topic yet/i.test(s) && !/DATA NOT AVAILABLE/.test(s));
  let out = ""; for (const s of all) { if (out && (out + s).length > 130) break; out += (out ? " " : "") + s; } return out;
};

const Step = ({ n, id, children }: { n: number; id: string; children: React.ReactNode }) => <h2 className="step" id={id}><span className="no" aria-hidden="true">{n}</span><span>{children}</span></h2>;

async function loadAll(site: string): Promise<Data> {
  const of = (t: string, c: string) => supabase.from(t).select(c).eq("site_id", site);
  const count = async (t: string) => { const r = await supabase.from(t).select("site_id", { count: "exact" }).eq("site_id", site).limit(1); return r.error ? 0 : r.count || 0; };
  // Before schema_v39 there is no publish_on, before schema_v40 no language: read the posts without it, so the page still shows everything, and say which update is missing.
  let oldDb: any = null;
  const posts = async (q: (c: string) => any) => {
    const r = await q(POST_COLS); if (!r.error || !(needsLatestSql(r.error) || /\blanguage\b/.test(r.error.message || ""))) return r;
    oldDb = r.error; const r2 = await q(POST_COLS.replace(V40, "")); return r2.error && needsLatestSql(r2.error) ? q(POST_COLS.replace("publish_on," + V40, "")) : r2; };
  const [plan, newest, ideas, waiting, live, status, up, kw, pg, own] = await Promise.all([
    of("content_plan", "*").in("status", ["suggested", "approved", "drafting"]).order("score", { ascending: false, nullsFirst: false }).order("publish_date", { ascending: true }).limit(300),
    of("content_plan", "id").order("id", { ascending: false }).limit(1),
    of("content_ideas", "id,title,status,error,attempts,decided_at").in("status", ["approved", "drafting"]).order("decided_at", { ascending: true }).limit(50),
    posts(c => of("content_posts", c).in("status", ["draft", "needs_changes", "failed", "approved"]).order("id", { ascending: true }).limit(100)),
    posts(c => of("content_posts", c).not("published_at", "is", null).order("published_at", { ascending: false }).limit(20)),
    of("task_status", "id,task,label,state,reason_code,reason_plain,fix_hint,retry_action,detail,created_at").order("id", { ascending: false }).limit(200),
    of("competitor_uploads", "id,filename,created_at").in("status", ["done", "partial"]).order("id", { ascending: false }).limit(50), count("competitor_keywords"), count("competitor_pages"), of("site_settings_owner", "*").maybeSingle()]);
  const items = (plan.data || []) as any as PlanItem[], act = ((ideas.data || []) as any as Idea[]).map(i => (isBusyNote(i.error) ? { ...i, error: null } : i)), linked = items.filter(i => i.status === "approved" && i.idea_id && !act.some(a => a.id === i.idea_id));
  let stopped: PlanItem[] = [];
  if (linked.length) { const r = await supabase.from("content_ideas").select("id").in("id", linked.map(i => i.idea_id)).eq("status", "rejected"); stopped = linked.filter(i => (r.data || []).some((x: any) => x.id === i.idea_id)); }
  const startedAt: Record<number, number> = {};
  items.forEach((i: any) => { if (i.status === "drafting" && i.idea_id && i.updated_at) startedAt[i.idea_id] = +new Date(i.updated_at); });
  const w = (waiting.data || []) as any as Post[];
  return { site, topics: items.filter(i => i.status === "suggested"), stopped, ideas: act, startedAt, toRead: [...w.filter(p => p.status === "draft"), ...w.filter(p => p.status !== "approved" && p.status !== "draft")],
    approved: w.filter(p => p.status === "approved").sort((a, b) => String(a.approved_at).localeCompare(String(b.approved_at))), today: (live.data || []) as any, live: ((live.data || []) as any[]).filter(p => p.status === "published"), status: (status.data || []) as any,
    files: (up.data || []) as any, hasFiles: (up.data || []).length + kw + pg > 0, newestPlan: Number((newest.data as any)?.[0]?.id || 0), own: own.data, oldDb, error: plan.error || ideas.error || waiting.error || live.error };
}

export default function MyPosts() {
  const [sites, setSites] = useState<any[] | null>(null); const [sitesErr, setSitesErr] = useState<any>(null); const [site, setSite] = useState(""); const [d, setD] = useState<Data | null>(null);
  const [all, setAll] = useState(false); const [own, setOwn] = useState(""); const [upNote, setUpNote] = useState(""); const [files, setFiles] = useState<boolean | null>(null); const [, tick] = useState(0);
  const [news, setNews] = useState<Result | null>(null); const [pace, setPace] = useState<Pace | null>(null); const paceEdits = useRef(false); const [paceSay, setPaceSay] = useState<Result | null>(null);
  const want = useRef(""); want.current = site;
  const cur = (sites || []).find(s => s.id === site);

  useEffect(() => { supabase.from("sites").select("*").order("id").then(({ data, error }) => { const s = (data || []).filter((x: any) => x.active !== false); setSitesErr(error); setSites(s); if (s.length) setSite(pickSite(s)); }); }, []);
  const load = useCallback(async () => {
    if (!site || !sites) return; const r = await loadAll(site);
    if (want.current !== site) return;                                            // the website was changed while this was loading
    const plan = getRun(site, "contentplan");
    if (plan) {                                                                   // did the topics we asked for arrive?
      const s = r.status.find(x => x.task === "content_plan" && x.id > plan.statusId);
      if (r.newestPlan > plan.planId || s) {
        clearRun(site, "contentplan");
        if (r.newestPlan > plan.planId) setNews({ ok: true, kind: "ok", message: "New topics are ready below." });
        else if (s.state !== "failed") setNews({ ok: true, kind: "warn", message: s.state === "waiting" ? `No new topics this time. ${s.reason_plain || ""}` : "Finished, but there were no new topics to suggest. Add more competitor files or change the focus words." });
      }
    }
    const made = getRun(site, "make");
    if (made) {                                                                   // the last word of a "Prepare my posts" run is any row that is not "preparing: 1 of 3"
      const end = r.status.find(x => x.task === "content_make"), over = end && end.id > made.statusId && !(end.state === "waiting" && end.reason_code === "PREPARING");
      const why = r.status.find(x => x.id > made.statusId && x.task === "content_plan" && x.state === "waiting"), n = r.toRead.filter(p => p.status === "draft").length;
      if (over) {
        clearRun(site, "make");
        if (end.state === "waiting") setNews({ ok: true, kind: "warn", message: end.reason_plain || "Nothing new was prepared." });
        else if (end.state !== "failed") setNews(n ? { ok: true, kind: "ok", message: `Done. ${n === 1 ? "1 post is" : `${n} posts are`} ready for you to read.` } : { ok: true, kind: "warn", message: why?.reason_plain ? `Nothing was prepared. ${why.reason_plain}` : "Finished, but there is no new post to read." });
      }
    }
    if (!paceEdits.current) setPace(paceOf(r.own, sites?.find(s => s.id === site)));
    setD(r);
  }, [site, sites]);
  useEffect(() => { setD(null); setNews(null); setPace(null); setPaceSay(null); paceEdits.current = false; setAll(false); setFiles(null); setUpNote(""); load(); }, [load]);
  const { busy, act, bar } = useActions(load);

  // ---- what is running, what is wrong: worked out from the database plus what this browser started
  const t = Date.now(), has = d && d.site === site ? d : null;
  const run = (s: "make" | "contentplan" | "write" | "publish") => (has ? getRun(site, s) : null);
  const wr = run("write"), pr = run("publish"), pl = run("contentplan"), mk = run("make");
  const queued = (has?.ideas || []).filter(i => i.status === "approved"), drafting = (has?.ideas || []).filter(i => i.status === "drafting");
  const failedIdeas = queued.filter(i => i.error), fresh = queued.filter(i => !i.error);
  // "Prepare my posts" reports its progress in the database, so it shows on every device; before its first report we only know that it was started here
  const word = has?.status.find(x => x.task === "content_make"), alive = !!word && word.state === "waiting" && word.reason_code === "PREPARING" && t - +new Date(word.created_at) < 40 * MIN;
  const making = alive || (!!mk && t - mk.at < 12 * MIN), makeLate = !!mk && !making;
  const stuck = drafting.filter(i => has!.startedAt[i.id] ? t - has!.startedAt[i.id] > 25 * MIN : !(wr && t - wr.at < 25 * MIN));
  const writing = drafting.filter(i => !stuck.includes(i));
  const starting = (making || writing.length > 0 || (!!wr && t - wr.at < 12 * MIN)) && fresh.length > 0, notBegun = !!wr && !starting && !writing.length && fresh.length > 0 && t - wr.at < 720 * MIN;
  const postProblem = (p: Post) => plainPostProblem(p.error);
  const publishReplied = !!pr && has!.status.some(s => s.id > pr.statusId && /^(content|publisher)(:|$)/.test(s.task) && s.state !== "ok");
  const now_ = paceOf(has?.own, cur), days = dayPlan(has?.approved || [], has?.today || [], (has?.toRead || []).filter(p => p.status === "draft"), pace || now_);
  const goingLive = (has?.approved || []).filter(p => !postProblem(p) && days.approvedOn[p.id] === days.today);
  const outNow = (p: Post) => { const at = +new Date(String(p.error || "").match(/started (\S+?)(?=[\s,.(]|$)/)?.[1] || 0); return isBusyNote(p.error) && (!at || isNaN(at) || t - at < 45 * MIN); };   // older than that: the run died and the next one takes over
  const publishing = (has?.approved || []).some(outNow) || !!pr && t - pr.at < 10 * MIN && !publishReplied && goingLive.length > 0;
  const planning = !!pl && t - pl.at < 10 * MIN, planLate = !!pl && !planning;
  const nWriting = writing.length + (starting ? fresh.length : 0), running = nWriting > 0 || publishing || planning || making;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => { if (!document.hidden) { tick(x => x + 1); load(); } }, 20_000); return () => clearInterval(id);
  }, [running, load]);
  useEffect(() => { const f = () => { if (!document.hidden) load(); }; document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, [load]);

  // problems the agent wrote down (newest row per task), only the ones about writing and publishing, and only while they still matter
  const seen = new Set<string>();
  const told = (has?.status || []).filter(s => !seen.has(s.task) && seen.add(s.task)).filter(s => {
    if (s.state !== "failed" || t - +new Date(s.created_at) > 30 * 864e5) return false;
    if (!["make", "write", "publish", "contentplan", "publisher"].includes(s.retry_action) && !/^(content|publisher)/.test(s.task)) return false;
    const id = s.task.match(/post:(\d+)$/)?.[1]; if (id) return has!.approved.some(p => String(p.id) === id);
    if (s.task === "content_plan") return !planning && !making; if (s.task === "content_make") return !making;
    return !(s.retry_action === "write" ? starting || writing.length : publishing);
  });
  const retry = (a: string | null) => a === "make" ? (id: string) => prepare(id, pace || now_) : a === "contentplan" ? startPlan : a === "write" ? startWrite : a === "publish" || a === "publisher" ? startPublish : null;
  type Problem = { key: string; text: React.ReactNode; raw?: string; label?: string; fn?: () => Promise<Result>; drop?: () => Promise<Result> };
  const problems: Problem[] = !has ? [] : [
    ...(cur?.mode === "paused" ? [{ key: "paused", text: <>This website is paused, so nothing is written or published. <Link href="/?all=1">Change this under All projects</Link></> }] : []),
    ...stuck.map(i => ({ key: `stuck${i.id}`, text: <>Writing “{i.title}” started{has.startedAt[i.id] ? ` ${ago(t - has.startedAt[i.id])} ago` : " earlier"} and has not finished.</>, label: "Write it again", fn: () => retryWriting(i.id, site) })),
    ...failedIdeas.map(i => ({ key: `failed${i.id}`, text: <>“{i.title}” could not be written. {(i.attempts || 0) < 2 ? "It is tried once more at 09:30 IST." : "It will not be tried again by itself."}</>, raw: rawDb(i.error), label: "Try again now", fn: () => retryWriting(i.id, site), drop: () => stopWriting(i.id, i.title) })),
    ...(notBegun ? [{ key: "late", text: <>The writer was started {ago(t - wr!.at)} ago but has not begun. Your topics are saved and are written by themselves at 09:30 IST.</>, label: "Start again", fn: () => startWrite(site) }] : []),
    ...(makeLate ? [{ key: "makelate", text: <>Preparing was started {ago(t - mk!.at)} ago but nothing has been heard from it.</>, label: "Start again", fn: () => prepare(site, pace || now_) }] : []),
    ...(planLate ? [{ key: "planlate", text: <>New topics were asked for {ago(t - pl!.at)} ago and have not arrived.</>, label: "Ask again", fn: () => startPlan(site) }] : []),
    ...told.map(s => { const f = retry(s.retry_action); return { key: `s${s.task}`, text: <><b>{s.label || "A task did not finish"}.</b> {s.reason_plain} {!f && s.fix_hint}</>, raw: s.detail ? rawDb(s.detail) : undefined, ...(f ? { label: "Try again", fn: () => f(site) } : {}) }; }),
  ];
  const [allProblems, setAllProblems] = useState(false);

  const topics = has ? [...has.topics, ...has.stopped].sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0)) : [], shown = all ? topics : topics.slice(0, SHOW);
  const filesOpen = files ?? !!(has && !has.hasFiles);
  const already = (has?.toRead || []).filter(p => !p.publish_url && p.status !== "failed").length + drafting.length, toMake = pace ? pace.prepare - already : 0;
  const setN = (k: keyof Pace, v: number) => { const n = { ...pace!, [k]: v }; paceEdits.current = true; setPace(n); savePace(site, n).then(r => { setPaceSay(r); if (r.ok) paceEdits.current = false; }); };
  const num = (k: keyof Pace, label: string, list: number[]) => <label>{label}<select value={pace![k]} onChange={e => setN(k, +e.target.value)}>{(list.includes(pace![k]) ? list : [...list, pace![k]].sort((a, b) => a - b)).map(n => <option key={n} value={n}>{n}</option>)}</select></label>;
  const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  const planBtn = (label: string, pri = false) => <button className={pri ? "pri" : ""} disabled={!!busy || planning} onClick={() => { setNews(null); act("plan", () => startPlan(site)); }}>{planning ? "Getting topics…" : busy === "plan" ? "Starting…" : label}</button>;
  const row = (key: React.Key, title: React.ReactNode, sub: React.ReactNode, btns?: React.ReactNode) => <li key={key}><div className="item"><div className="txt"><div className="t">{title}</div><div className="small muted">{sub}</div></div>{btns && <div className="btnrow">{btns}</div>}</div></li>;

  return (<Shell><div className="haste">
    <div className="pagehead"><h1>My posts</h1><span className="sp" />{!!sites?.length && <SiteSelect sites={sites} value={site} onChange={setSite} />}</div>
    <p className="lede">Add files, say how many posts you want, read them, approve them. Each post goes live by itself on its day.</p>
    {bar}
    {sitesErr && <Notice kind="bad" raw={rawDb(sitesErr)}>{plainDb(sitesErr, "Your websites could not be loaded. Please refresh in a minute.")}</Notice>}
    {sites && !sites.length && !sitesErr && <Empty title="No website yet" text="Add your website first. Then this page shows what to do."><Link href="/sites/new"><button className="pri">Add a website</button></Link></Empty>}
    {(!sites || (site && !has)) && <Skeleton rows={3} h={130} />}
    {has && pace && <>
      {has.oldDb && <Notice kind="bad" raw={rawDb(has.oldDb)}>{LATEST_SQL} Until then posts cannot be approved or edited here.</Notice>}
      {has.error && <Notice kind="bad" raw={rawDb(has.error)}>Part of this page could not be loaded. {plainDb(has.error, "Please refresh in a minute.")}</Notice>}
      {running && <Notice kind="info"><Spinner label="" />{[alive ? word.reason_plain || "Preparing your posts." : making ? "Preparing your posts. The best topics are chosen first, then written." : "", nWriting ? `Writing ${nWriting} ${nWriting === 1 ? "post" : "posts"}, usually 2 to 5 minutes${nWriting === 1 ? "" : " each"}.` : "", publishing ? "Publishing your post, usually 2 to 5 minutes." : "", planning ? "Getting new topics, usually 2 to 5 minutes." : ""].filter(Boolean).join(" ")} <span className="muted">This page updates by itself.</span></Notice>}
      {(allProblems ? problems : problems.slice(0, 1)).map(p => <Notice key={p.key} kind="bad" raw={p.raw} action={p.fn && { label: p.label!, disabled: !!busy, onClick: () => { act(p.key, p.fn!); } }}>{p.text}{p.drop && <div style={{ marginTop: 8 }}><button disabled={!!busy} onClick={() => act(p.key + "drop", p.drop!)}>Remove this topic</button></div>}</Notice>)}
      {problems.length > 1 && !allProblems && <p className="small" style={{ marginTop: -6 }}><button className="linkbtn" onClick={() => setAllProblems(true)}>Show {problems.length - 1} more {problems.length === 2 ? "problem" : "problems"}</button></p>}
      {news && <Notice kind={news.kind} action={{ label: "OK", onClick: () => setNews(null) }}>{news.message}</Notice>}

      <section className="panel sec" aria-labelledby="s1"><div className="sechead"><Step n={1} id="s1">Competitor files</Step><span className="sp" />{has.hasFiles && <button aria-expanded={filesOpen} onClick={() => setFiles(!filesOpen)}>{filesOpen ? "Close" : "Add files or focus words"}</button>}</div>
        {has.hasFiles ? <p className="small muted" style={{ margin: 0 }}>{has.files.length ? `${has.files.length} ${has.files.length === 1 ? "file" : "files"} added, the last one on ${longDay(istDay(new Date(has.files[0].created_at)))}.` : "Your data is in."} Focus: <b>{has.own?.focus || "every topic"}</b></p>
          : <p className="small muted" style={{ margin: 0 }}>Exports from Ahrefs, Semrush or a similar tool. Your topics are chosen from them. <Link href="/upload">How to export a file</Link></p>}
        {filesOpen && <div style={{ marginTop: 12 }}>
          <FileUpload key={`u${site}`} compact site={site} onNote={setUpNote} onDone={n => { if (n) { setFiles(true); setNews({ ok: true, kind: "ok", message: `${n === 1 ? "Your file is" : `${n} files are`} in. Now press “Prepare my posts”.` }); load(); } }} />
          {upNote && <Notice kind="warn">{upNote}</Notice>}
          <div style={{ marginTop: 14 }}><FocusWords key={`f${site}`} site={site} onSaved={f => setD(x => x && { ...x, own: { ...x.own, focus: f } })} /></div></div>}
      </section>

      <section className="panel sec" aria-labelledby="s2"><Step n={2} id="s2">How many posts?</Step>
        <div className="pace">{num("prepare", "Posts to prepare now", upTo(7))}{num("week", "Most posts in one week", upTo(14))}{num("day", "Most posts in one day", upTo(3))}</div>
        {paceSay && <p className={`small ${paceSay.ok ? "muted" : "down"}`} role="status" style={{ margin: "0 0 8px" }}>{paceSay.message}</p>}
        {pace.day > 1 && <Notice kind="warn">Many posts at once can look low quality to Google. 1 a day is a safe pace.</Notice>}
        <div className="btnrow"><button className="pri big" disabled={!!busy || making || !has.hasFiles || toMake <= 0} aria-describedby="s2h" onClick={() => { setNews(null); act("make", () => prepare(site, pace)); }}>{making ? "Preparing…" : busy === "make" ? "Starting…" : "Prepare my posts"}</button></div>
        <p className="small muted" id="s2h" style={{ margin: "8px 0 0" }}>{!has.hasFiles ? "Add a competitor file first." : making ? "You can close this page. The posts appear below when they are ready."
          : toMake <= 0 ? `${already === 1 ? "1 post is" : `${already} posts are`} already waiting below or being written. Decide on ${already === 1 ? "it" : "them"} first, or choose a higher number.`
          : `${toMake === 1 ? "1 new post" : `${toMake} new posts`} will be written${already ? `, because ${already} of your ${pace.prepare} ${already === 1 ? "is" : "are"} already waiting` : ""}. Nothing goes live before you approve it.`}</p>
      </section>

      <section className="panel sec" aria-labelledby="s3"><Step n={3} id="s3">Ready for you to read{has.toRead.length > 0 && ` (${has.toRead.length})`}</Step>
        {has.toRead.length ? <ul className="list">{has.toRead.map(p => <PostCard key={p.id} post={p} site={cur} plan={days} act={act} busy={busy} />)}</ul>
          : <p className="muted" style={{ margin: "8px 0 0" }}>{running ? "Nothing yet. Finished posts show up here." : <>Nothing to read right now. <Link href="/write">Write one article</Link></>}</p>}
      </section>

      <section className="panel sec" aria-labelledby="s4"><Step n={4} id="s4">On the way and live</Step>
        <ul className="list">
          {[...writing, ...queued].map(i => { const on = i.status === "drafting", s = starting && !i.error;
            return row(`i${i.id}`, i.title, on ? "Being written now" : i.error ? "Could not be written, see the message at the top" : s ? "Next in line to be written" : "Will be written by itself at 09:30 IST",
              !on && <>{!s && !i.error && !notBegun && <button disabled={!!busy} onClick={() => act(`n${i.id}`, () => startWrite(site))}>Write now</button>}<button aria-label={`Stop: ${i.title}`} disabled={!!busy} onClick={() => act(`x${i.id}`, () => stopWriting(i.id, i.title))}>Stop</button></>); })}
          {[...has.approved].sort((a, b) => days.approvedOn[a.id].localeCompare(days.approvedOn[b.id])).map(p => { const today = days.approvedOn[p.id] === days.today;
            return row(`p${p.id}`, p.title, postProblem(p) ? <span className="down">{postProblem(p)}</span> : outNow(p) || (publishing && today) ? "Approved. Being published now" : <><span className="pill ok">Approved</span> <PostTags post={p} />{isUpdate(p) ? "The page is updated" : "Goes live"} {today ? "today, at the next run (hourly from 9 to 21, and 19:30 IST)" : longDay(days.approvedOn[p.id])}</>,
              <>{today && !publishing && <button disabled={!!busy} onClick={() => act(`g${p.id}`, () => startPublish(site))}>{postProblem(p) ? "Try again" : "Publish now"}</button>}{!outNow(p) && <EditLink post={p} />}{!outNow(p) && <button aria-label={`Take back: ${p.title}`} disabled={!!busy} onClick={() => act(`b${p.id}`, () => takeBack(p))}>Take back</button>}</>); })}
          {has.live.slice(0, 5).map(p => row(`l${p.id}`, p.title, <><span className="pill ok">Live</span> <PostTags post={p} />since {longDay(istDay(new Date(p.published_at!)))}</>,
            <>{p.publish_url && /^https?:\/\//.test(p.publish_url) && <a href={p.publish_url} target="_blank" rel="noreferrer">Open the live page<span className="sr">: {p.title}, opens in a new tab</span></a>}<EditLink post={p} /></>))}
        </ul>
        {!writing.length && !queued.length && !has.approved.length && !has.live.length && <p className="muted" style={{ margin: "8px 0 0" }}>Posts you approve appear here with their day, and with a link once they are live.</p>}
      </section>

      <section className="panel sec"><details className="fold">
        <summary><h2>Change the topics</h2> <span className="muted small">(optional)</span></summary>
        <div className="sechead" style={{ marginTop: 10 }}><p className="small muted" style={{ margin: 0, flex: "1 1 260px" }}>“Prepare my posts” takes the best topics by itself. Here you can add one more or skip one you do not like.</p>{has.hasFiles && planBtn("Get new topics")}</div>
        {topics.length ? <ul className="list">{shown.map(i => { const off = has.stopped.includes(i), c = confidenceLabel(i.confidence);
          return row(i.id, i.title, off ? "You stopped this one." : [c, shortWhy(i.why)].filter(Boolean).join(" · "), <>
            <button aria-label={`Write this too: ${i.title}`} disabled={!!busy} onClick={() => act(`w${i.id}`, () => writeTopic(i))}>{busy === `w${i.id}` ? "Starting…" : "Write this too"}</button>
            {!off && <button aria-label={`Skip: ${i.title}`} disabled={!!busy} onClick={() => act(`k${i.id}`, () => skipTopic(i))}>Skip</button>}</>); })}</ul>
          : <p className="muted" style={{ margin: "8px 0 12px" }}>{planning ? "Your topics are being made." : "No topics are waiting."}</p>}
        {topics.length > SHOW && <button className="linkbtn" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${topics.length - SHOW} more`}</button>}
        <form className="btnrow" style={{ marginTop: 14 }} onSubmit={async e => { e.preventDefault(); const r = await act("own", () => writeOwnTopic(site, own)); if (r?.ok) setOwn(""); }}>
          <label htmlFor="own" className="sr">My own topic</label>
          <input id="own" style={{ flex: "1 1 200px", minWidth: 0 }} maxLength={200} placeholder="Or type your own topic" value={own} onChange={e => setOwn(e.target.value)} />
          <button disabled={!!busy || own.trim().length < 5}>{busy === "own" ? "Starting…" : "Write my topic"}</button></form>
        <p className="small muted" style={{ margin: "8px 0 0" }}>Another language, length or a source text? <Link href="/write">Write one article</Link></p>
      </details></section>
    </>}
  </div></Shell>);
}
