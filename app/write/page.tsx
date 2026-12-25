"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import { Empty, Notice, Skeleton, useActions } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";
import { LANGUAGES, LENGTHS, TONES } from "@/lib/languages";
import { longDay, nextAutoblog } from "@/lib/dates";
import { plainDb, rawDb } from "@/lib/plainDb";
import { Autoblog, AutoblogState, MAX_SOURCE, MAX_TITLES, MAX_UNREAD, Result, Written, autoblogProblem, loadAutoblog, saveAutoblog, sourceProblem, writeArticles } from "@/lib/postActions";
import css from "./write.module.css";

const DAYS: [string, string][] = [["Mon", "Monday"], ["Tue", "Tuesday"], ["Wed", "Wednesday"], ["Thu", "Thursday"], ["Fri", "Friday"], ["Sat", "Saturday"], ["Sun", "Sunday"]];
const Language = ({ id, value, set }: { id: string; value: string; set: (v: string) => void }) => <div className={css.f}><label htmlFor={id}>Language</label><select id={id} value={value || "English"} onChange={e => set(e.target.value)}>{(LANGUAGES.includes(value || "English") ? LANGUAGES : [...LANGUAGES, value]).map(l => <option key={l}>{l}</option>)}</select></div>;
const Tone = ({ id, value, set }: { id: string; value: string; set: (v: string) => void }) => <div className={css.f}><label htmlFor={id}>Tone</label><select id={id} value={value} onChange={e => set(e.target.value)}>{(TONES.some(t => t[0] === value) ? TONES : [...TONES, [value, value] as [string, string]]).map(([v, l]) => <option key={l} value={v}>{l}</option>)}</select></div>;
type Act = (key: string, fn: () => Promise<Result>) => Promise<any>;

function WriteOne({ site, act, busy }: { site: string; act: Act; busy: string }) {
  const [titles, setTitles] = useState(""); const [language, setLanguage] = useState("English"); const [keyword, setKeyword] = useState(""); const [tone, setTone] = useState(""); const [words, setWords] = useState(1200); const [notes, setNotes] = useState("");
  const [from, setFrom] = useState<"none" | "url" | "text">("none"); const [url, setUrl] = useState(""); const [source, setSource] = useState(""); const [res, setRes] = useState<Written | null>(null); const [tried, setTried] = useState(false);
  const list = titles.split("\n").map(t => t.trim()).filter(Boolean), n = list.length;
  const err = !n ? "Write what the article is about." : list.some(t => t.length < 5) ? "Write a few words for each article." : n > MAX_TITLES ? `At most ${MAX_TITLES} at once. Please remove ${n - MAX_TITLES}.` : "";
  const srcErr = from === "url" ? (url.trim() ? sourceProblem(url) : "Add the web page address, or choose “No source”.") : from === "text" && source.trim().length < 100 ? "Paste some more text, or choose “No source”." : "";
  async function go(e: React.FormEvent) {
    e.preventDefault(); setTried(true); setRes(null); if (err || srcErr) { const m = document.getElementById(srcErr && !err ? "src-err" : "topic"); m?.closest("details")?.setAttribute("open", ""); (srcErr && !err ? document.getElementById("source") : m)?.focus(); return; }
    let r: Written | null = null;
    await act("write", async () => (r = await writeArticles(site, list, { keyword: n === 1 ? keyword : "", language, tone, notes, words, source_url: from === "url" ? url : "", source_text: from === "text" ? source : "" })));
    if (r) { const w = r as Written; setRes(w); if (w.added.length) { setTried(false); setTitles(w.refused.map(x => x.title).join("\n")); setKeyword(""); if (!w.refused.length) { setNotes(""); setFrom("none"); setUrl(""); setSource(""); } } }
  }
  return (<form className={css.form} onSubmit={go} noValidate>
    <div className={css.f}><label htmlFor="topic">What is it about?</label><textarea id="topic" rows={2} value={titles} placeholder="For example: How to choose a running shoe" aria-describedby="topic-h topic-e" aria-invalid={tried && !!err} aria-required="true" onChange={e => setTitles(e.target.value)} />
      <p className={css.hint} id="topic-h">Several articles? Write one title on each line, up to {MAX_TITLES}.</p><p className={css.err} id="topic-e" role="alert">{(tried || n > MAX_TITLES) && err}</p></div>
    <Language id="lang" value={language} set={setLanguage} />
    <details className="fold"><summary>More choices <span className="muted small">(length, tone, notes, source)</span></summary><div className={css.more}>
      <div className={css.two}><div className={css.f}><label htmlFor="len">Length</label><select id="len" value={words} onChange={e => setWords(+e.target.value)}>{LENGTHS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div><Tone id="tone" value={tone} set={setTone} /></div>
      {n < 2 && <div className={css.f}><label htmlFor="kw">Main search words</label><input id="kw" maxLength={120} value={keyword} placeholder="Leave empty to use the title" onChange={e => setKeyword(e.target.value)} aria-describedby="kw-h" /><p className={css.hint} id="kw-h">What people type into Google to find this article.</p></div>}
      <div className={css.f}><label htmlFor="notes">Notes for the writer</label><textarea id="notes" rows={3} maxLength={2000} value={notes} placeholder="Facts to use, things to leave out" onChange={e => setNotes(e.target.value)} /></div>
      <div className={css.f}><label htmlFor="source">Source</label><select id="source" value={from} onChange={e => setFrom(e.target.value as any)} aria-describedby="src-h"><option value="none">No source</option><option value="url">A web page</option><option value="text">Pasted text, such as a video transcript</option></select>
        {from === "url" && <><label htmlFor="url" className="sr">Web page address</label><input id="url" type="url" inputMode="url" maxLength={1000} value={url} placeholder="https://" onChange={e => setUrl(e.target.value)} aria-describedby="src-h src-err" /></>}
        {from === "text" && <><label htmlFor="src" className="sr">Source text</label><textarea id="src" rows={6} value={source} onChange={e => setSource(e.target.value)} aria-describedby="src-h src-err" /></>}
        <p className={css.err} id="src-err" role="alert">{(tried || (from === "url" && !!url.trim() && /youtu/i.test(url))) && srcErr}</p>
        <p className={css.hint} id="src-h">{from === "none" ? "The article can use the facts of a text you give." : `The writer uses the facts in his own words. A YouTube address cannot be read: paste the transcript.${n > 1 ? " The same source is used for every title." : ""}`}{from === "text" && source.length > MAX_SOURCE && <b> Your text is long. Only the first {MAX_SOURCE.toLocaleString("en-US")} characters are read.</b>}</p></div>
    </div></details>
    <div className="btnrow"><button className="pri big" disabled={!!busy}>{busy === "write" ? "Starting…" : n > 1 ? `Write ${n} articles` : "Write the article"}</button></div>
    <p className={css.hint}>You read it first. Nothing goes live before you approve it.</p>
    <div aria-live="polite">{res && !!res.added.length && <Notice kind={res.kind} raw={res.raw} action={res.undo && { label: res.undo.label, disabled: !!busy, onClick: async () => { const r = await act("stop", res.undo!.run); setRes({ ...r, undo: undefined, added: res.added, refused: [] }); } }}>{res.message} <Link href="/home">See it under My posts</Link></Notice>}
      {res && !!res.refused.length && <Notice kind="bad" raw={res.refused.map(x => x.raw).filter(Boolean).join("\n") || undefined}>{res.refused.length === 1 ? "This one was not started:" : "These were not started:"}<ul className={css.refused}>{res.refused.map(x => <li key={x.title}>“{x.title}”: {x.message}</li>)}</ul></Notice>}
      {res && !res.added.length && !res.refused.length && <Notice kind="bad" raw={res.raw}>{res.message}</Notice>}</div>
  </form>);
}

function AutoblogForm({ site, state, act, busy }: { site: string; state: AutoblogState; act: Act; busy: string }) {
  const [c, setC] = useState<Autoblog>(state.cfg); const [kw, setKw] = useState(state.cfg.keywords.join("\n")); const [tried, setTried] = useState(false);
  const cfg: Autoblog = { ...c, days: [...c.days].sort((a, b) => a - b), keywords: Array.from(new Set(kw.split(/[\n,]/).map(k => k.trim()).filter(Boolean))).slice(0, 200) }, dirty = JSON.stringify(cfg) !== JSON.stringify({ ...state.cfg, days: [...state.cfg.days].sort((a, b) => a - b) }), problem = autoblogProblem(cfg, state.tools);
  const cs = !!(state.tools?.citestream?.url && state.tools?.citestream?.brand), full = state.unread >= MAX_UNREAD, next = nextAutoblog(state.cfg.days, state.last), r = state.lastRow, set = (x: Partial<Autoblog>) => setC(v => ({ ...v, ...x }));
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " IST";
  return (<form className={css.form} noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!problem) act("auto", () => saveAutoblog(site, cfg, state)); }}>
    <label className={css.switch}><input type="checkbox" role="switch" checked={c.on} onChange={e => set({ on: e.target.checked })} />Prepare posts by itself</label>
    <p className={css.hint}>Autoblog prepares posts for you to read. It never publishes by itself. It runs in the morning at about 09:30 IST and pauses while {MAX_UNREAD} posts wait for you.</p>
    {c.on && <>
      <fieldset className={css.days}><legend>On these days</legend>{DAYS.map(([s, l], d) => <label key={s} className={css.day}><input type="checkbox" aria-label={l} checked={c.days.includes(d)} onChange={e => set({ days: e.target.checked ? [...c.days, d] : c.days.filter(x => x !== d) })} />{s}</label>)}</fieldset>
      <div className={css.two}><div className={css.f}><label htmlFor="cnt">Posts on each day</label><select id="cnt" value={c.count} onChange={e => set({ count: +e.target.value })}>{[1, 2, 3].map(n => <option key={n}>{n}</option>)}</select></div>
        <div className={css.f}><label htmlFor="from">Topics from</label><select id="from" value={c.source} onChange={e => set({ source: e.target.value as any })}><option value="topics">The best topics from my data</option><option value="keywords">My keyword list</option><option value="news">A news feed</option><option value="citestream">CiteStream{cs ? "" : " (not connected)"}</option></select></div></div>
      {c.source === "keywords" && <div className={css.f}><label htmlFor="kws">Keywords, one on each line</label><textarea id="kws" rows={5} value={kw} onChange={e => setKw(e.target.value)} aria-describedby="kws-h" /><p className={css.hint} id="kws-h">Each keyword becomes one article, from top to bottom.</p></div>}
      {c.source === "news" && <div className={css.f}><label htmlFor="feed">Address of the news feed (RSS)</label><input id="feed" type="url" inputMode="url" maxLength={1000} placeholder="https://example.com/feed" value={c.feed_url} onChange={e => set({ feed_url: e.target.value })} aria-describedby="feed-h" /><p className={css.hint} id="feed-h">Only news that fits your website is used, as an idea for your own article.</p></div>}
      {c.source === "citestream" && (cs ? <p className={css.hint}>Questions that AI assistants answer without naming you become topics.</p> : <Notice kind="info">CiteStream is not connected for this website yet. <Link href="/connections">Connect it</Link></Notice>)}
      <details className="fold"><summary>Language and tone</summary><div className={`${css.more} ${css.two}`}><Language id="alang" value={c.language} set={v => set({ language: v === "English" ? "" : v })} /><Tone id="atone" value={c.tone} set={v => set({ tone: v })} /></div></details>
    </>}
    {tried && problem && <p className={css.err} role="alert">{problem}</p>}
    <div className="btnrow"><button className="pri" disabled={!!busy || !dirty}>{busy === "auto" ? "Saving…" : "Save"}</button>{dirty && <span className="small muted">Not saved yet.</span>}</div>
    {state.cfg.on && (full ? <Notice kind="warn">Paused: {state.unread} posts are waiting or being written. <Link href="/home">Read them</Link> and it goes on by itself.</Notice> : next && <p className="small" style={{ margin: 0 }}>Next time: <b>{longDay(next)}</b>, about 09:30 IST.</p>)}
    {(state.last || r) && <div className="small muted">{state.last && <p style={{ margin: 0 }}>Last run: {longDay(String(state.last).slice(0, 10))}.</p>}
      {r && (r.state === "failed" ? <div style={{ marginTop: 8 }}><Notice kind="bad" raw={r.detail ? rawDb(r.detail) : undefined}>{when(r.created_at)}: {r.reason_plain || "Autoblog did not finish."} {r.fix_hint}</Notice></div> : <p style={{ margin: "4px 0 0" }}>{when(r.created_at)}: {r.state === "ok" ? "new topics were added and are being written." : r.reason_plain || "nothing new was started."}</p>)}</div>}
  </form>);
}

type Tab = "one" | "auto";
export default function Write() {
  const [sites, setSites] = useState<any[] | null>(null); const [sitesErr, setSitesErr] = useState<any>(null); const [site, setSite] = useState(""); const [tab, setTab] = useState<Tab>("one");
  const [auto, setAuto] = useState<{ site: string; data?: AutoblogState; problem?: Result } | null>(null); const want = useRef(""); want.current = site; const cur = (sites || []).find(s => s.id === site);
  useEffect(() => { if (window.location.hash === "#autoblog") setTab("auto"); supabase.from("sites").select("*").order("id").then(({ data, error }) => { const s = (data || []).filter((x: any) => x.active !== false); setSitesErr(error); setSites(s); if (s.length) setSite(pickSite(s)); }); }, []);
  const load = useCallback(async () => { if (!site) return; const r = await loadAutoblog(site); if (want.current === site) setAuto({ site, ...r }); }, [site]);
  useEffect(() => { load(); }, [load]);
  const { busy, act, bar } = useActions(load), a = auto?.site === site ? auto : null;
  const choose = (t: Tab, focus = false) => { setTab(t); try { window.history.replaceState(window.history.state, "", t === "auto" ? "#autoblog" : window.location.pathname); } catch { /* not important */ } if (focus) document.getElementById(`tab-${t}`)?.focus(); };
  const T = (t: Tab, label: string) => <button key={t} type="button" role="tab" id={`tab-${t}`} aria-selected={tab === t} aria-controls={`pane-${t}`} tabIndex={tab === t ? 0 : -1} className={tab === t ? "on" : ""} onClick={() => choose(t)} onKeyDown={e => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); choose(t === "one" ? "auto" : "one", true); } }}>{label}</button>;
  return (<Shell><div className="haste">
    <div className="pagehead"><h1>Write</h1><span className="sp" />{!!sites?.length && <SiteSelect sites={sites} value={site} onChange={setSite} />}</div>
    <p className="lede">Order one article, or let posts be prepared on fixed days.</p>
    {tab === "auto" && bar}
    {sitesErr && <Notice kind="bad" raw={rawDb(sitesErr)}>{plainDb(sitesErr, "Your websites could not be loaded. Please refresh in a minute.")}</Notice>}
    {!sites && <Skeleton rows={2} h={150} />}
    {sites && !sites.length && !sitesErr && <Empty title="No website yet" text="Add your website first. Then you can write for it."><Link href="/sites/new"><button className="pri">Add a website</button></Link></Empty>}
    {site && <>
      {cur?.mode === "paused" && <Notice kind="warn">This website is paused, so nothing is written. <Link href="/?all=1">Change this under All projects</Link></Notice>}
      <div className="tabbar" role="tablist" aria-label="What do you want to do?" style={{ marginBottom: 14 }}>{T("one", "Write one article")}{T("auto", "Autoblog")}</div>
      <section className="panel" role="tabpanel" id="pane-one" aria-labelledby="tab-one" hidden={tab !== "one"}><WriteOne key={`w${site}`} site={site} act={act} busy={busy} /></section>
      <section className="panel" role="tabpanel" id="pane-auto" aria-labelledby="tab-auto" hidden={tab !== "auto"}>
        {!a ? <Skeleton rows={2} h={60} /> : a.problem ? <Notice kind="bad" raw={a.problem.raw}>{a.problem.message}</Notice> : <AutoblogForm key={`a${site}${JSON.stringify(a.data!.saved)}`} site={site} state={a.data!} act={act} busy={busy} />}
      </section></>}
  </div></Shell>);
}
