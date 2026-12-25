"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import SitePage from "@/components/SitePage";
import ToolDown, { Part, downOf, partOf } from "@/components/ToolDown";
import useSites from "@/components/useSites";
import { Notice, Skeleton, Spinner, useActions } from "@/components/ui";
import { callApi } from "@/lib/callApi";
import { writeOwnTopic } from "@/lib/postActions";
import css from "@/components/connect.module.css";

const VIEWS = ["analytics", "pages", "questions", "searches", "opportunities"] as const; type View = (typeof VIEWS)[number];
const isNum = (x: any): x is number => typeof x === "number" && isFinite(x), pct = (x: any) => (isNum(x) ? `${Math.round(x * 100)}%` : "No data"), arr = (x: any): any[] => (Array.isArray(x) ? x : []);
const link = (u: any) => (/^https?:\/\//i.test(String(u)) ? String(u) : undefined), short = (d: any) => { const t = new Date(d); return isNaN(+t) ? String(d) : t.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
const KIND: Record<string, string> = { "existing-content": "Improve a page you have", outreach: "Get mentioned on another website", social: "Social media" };
const SHOW = 5;

function Bars({ rows }: { rows: { name: string; value: number | null; own?: boolean }[] }) {
  return (<ul className={css.bars}>{rows.map((r, i) => <li key={i}><div className={css.row1}><span>{r.own ? <b>{r.name}</b> : r.name}</span><span>{pct(r.value)}</span></div><div className={css.track} aria-hidden="true"><i className={r.own === false ? css.other : undefined} style={{ width: `${Math.max(0, Math.min(1, r.value || 0)) * 100}%` }} /></div></li>)}</ul>);
}
function Trend({ pts, label }: { pts: { date: string; v: number | null }[]; label: string }) {
  if (pts.filter(p => isNum(p.v)).length < 2) return <p className="small muted">The line appears when there are at least two days with data.</p>;
  return (<div className={css.chart} role="img" aria-label={`${label}, day by day`}><ResponsiveContainer><LineChart data={pts.map(p => ({ day: short(p.date), v: isNum(p.v) ? Math.round(p.v * 100) : null }))} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
    <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="day" tick={{ fontSize: 12, fill: "var(--mut)" }} tickLine={false} axisLine={{ stroke: "var(--line)" }} minTickGap={28} /><YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12, fill: "var(--mut)" }} tickLine={false} axisLine={false} />
    <Tooltip formatter={(v: any) => [`${v}%`, label]} /><Line type="linear" dataKey="v" name={label} stroke="#005f8a" strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls isAnimationActive={false} /></LineChart></ResponsiveContainer></div>);
}

export default function AiVisibility() {
  const s = useSites(), { site } = s; const [days, setDays] = useState(30); const [p, setP] = useState<Partial<Record<View, Part>>>({}); const [tool, setTool] = useState(""); const [all, setAll] = useState<Record<string, boolean>>({}); const [done, setDone] = useState<string[]>([]);
  const run = useRef(0);
  const get = useCallback(async (v: View) => {
    const mine = run.current; setP(x => ({ ...x, [v]: undefined })); const r = await callApi(`/api/citestream?site=${encodeURIComponent(site)}&view=${v}&days=${days}`); if (run.current !== mine) return;
    if (r.data.tool) setTool(r.data.tool); setP(x => ({ ...x, [v]: partOf(r) }));
  }, [site, days]);
  const start = useCallback(() => { if (!site) return; run.current++; setP({}); setAll({}); VIEWS.forEach(get); }, [get, site]);
  useEffect(start, [start]);
  const down = downOf(VIEWS.map(v => p[v]));
  useEffect(() => setDone([]), [site]);
  const { busy, act, bar } = useActions(() => {});
  const a = p.analytics?.data, sov = arr(a?.shareOfVoice?.entries).sort((x, y) => (y.share || 0) - (x.share || 0)), opp = p.opportunities?.data, ideas = arr(opp?.opportunities).filter(o => o && o.title);
  const part = (v: View, body: (d: any) => React.ReactNode) => (p[v]?.error ? <Notice kind="bad" action={{ label: "Try again", onClick: () => get(v) }}>{p[v]!.error}</Notice> : p[v]?.data ? body(p[v]!.data) : <Skeleton rows={1} h={90} />);
  const cut = (k: string, list: any[]) => (all[k] ? list : list.slice(0, SHOW)), more = (k: string, list: any[]) => list.length > SHOW && <button className="linkbtn" onClick={() => setAll({ ...all, [k]: !all[k] })}>{all[k] ? "Show fewer" : `Show all ${list.length}`}</button>;
  const write = (title: string) => act(`w${title}`, async () => { const r = await writeOwnTopic(site, title); if (r.ok) setDone(x => [...x, title]); return r; });

  return (<SitePage s={s} title="AI visibility" lede="What AI assistants like ChatGPT say about you, and what to write next.">
    {bar}
    {down ? <ToolDown p={down} retry={start} title="Connect CiteStream first" text="CiteStream asks the AI assistants the questions your customers ask, and records whether they name you." /> : <div className="stack">
      <div className="btnrow"><div className="tabbar" role="group" aria-label="Period">{[7, 30, 90].map(n => <button key={n} className={days === n ? "on" : ""} aria-pressed={days === n} onClick={() => setDays(n)}>{n} days</button>)}</div>{tool && <a className="small" href={tool} target="_blank" rel="noreferrer">Open CiteStream</a>}</div>

      {part("analytics", () => !a?.totals?.runs ? <Notice kind="info">CiteStream has no answers for this period yet. Choose a longer period or look again tomorrow.</Notice> : <>
        <div className={css.tiles}>
          <div className={css.tile}><span>Visibility</span><b>{pct(a.visibility?.current)}</b><span>of answers name you</span></div>
          <div className={css.tile}><span>Share of voice</span><b>{pct(a.shareOfVoice?.brand)}</b><span>of all brand mentions are yours</span></div>
          <div className={css.tile}><span>Answers checked</span><b>{Number(a.totals.runs).toLocaleString()}</b><span>{isNum(a.totals.prompts) ? `for ${a.totals.prompts} questions` : "in this period"}</span></div>
          <div className={css.tile}><span>Average position</span><b>{isNum(a.position?.average) ? a.position.average : "No data"}</b><span>when you are named in a list</span></div></div>
        <section className="panel"><h2>Visibility, day by day</h2><Trend label="Visibility" pts={arr(a.visibility?.series).map(x => ({ date: x.date, v: x.visibility }))} />
          <details className="fold"><summary>Show share of voice, day by day</summary><Trend label="Share of voice" pts={arr(a.shareOfVoice?.series).map(x => ({ date: x.date, v: x.share }))} /></details></section>
        <div className={css.two}><section className="panel"><h2>Share of voice</h2>{sov.length ? <Bars rows={cut("sov", sov).map(e => ({ name: e.name, value: e.share, own: !!e.isBrand }))} /> : <p className="small muted">No brand was named yet.</p>}{more("sov", sov)}</section>
          <section className="panel"><h2>By AI assistant</h2>{arr(a.models).length ? <Bars rows={arr(a.models).map(m => ({ name: m.label || m.model, value: m.visibility }))} /> : <p className="small muted">No data yet.</p>}<p className="small muted" style={{ marginBottom: 0 }}>How often each one names you.</p></section></div></>)}

      <section className="panel"><h2>What to do next</h2>{p.opportunities ? part("opportunities", () => opp.status === "insufficient-data" || !ideas.length ? <p className="small muted">CiteStream needs more answers before it can suggest something.</p> : <><ul className={css.plain}>{cut("opp", ideas).map((o, i) => <li key={i}><div className="item"><div className="txt"><div className="t">{o.title}</div>{o.why && <div className="small muted">{o.why}</div>}
          {!!arr(o.relatedPrompts).length && <div className="small">People ask: {arr(o.relatedPrompts).slice(0, 3).map(q => `“${q?.text ?? q}”`).join(", ")}</div>}</div>
          {o.category === "creation" ? <div className="btnrow"><button disabled={!!busy || done.includes(o.title)} onClick={() => write(String(o.title))}>{done.includes(o.title) ? "Started" : busy === `w${o.title}` ? "Starting…" : "Write this article"}</button></div> : KIND[o.category] && <span className="chip">{KIND[o.category]}</span>}</div></li>)}</ul>{more("opp", ideas)}<p className="small muted" style={{ marginBottom: 0 }}>A written article waits for you under My posts. Nothing goes live without you.</p></>) : <Spinner label="CiteStream is preparing the suggestions. This can take a minute…" />}</section>
      {!!arr(opp?.risks).length && <section className="panel"><h2>Risks</h2><ul className={css.plain}>{arr(opp.risks).map((r, i) => <li key={i}>{String(r)}</li>)}</ul></section>}

      <div className={css.two}>
        <section className="panel"><h2>Questions people ask</h2>{part("questions", d => { const l = arr(d.data).sort((x, y) => (x.brandMentionRate || 0) - (y.brandMentionRate || 0)); return l.length ? <><p className="small muted" style={{ margin: 0 }}>How often the answer names you, weakest first.</p><Bars rows={cut("q", l).map(x => ({ name: x.value, value: x.brandMentionRate }))} />{more("q", l)}</> : <p className="small muted">No questions with answers yet.</p>; })}</section>
        <section className="panel"><h2>Pages the AI assistants quote</h2>{part("pages", d => { const l = arr(d.data); return l.length ? <><ul className={css.plain}>{cut("p", l).map((x, i) => <li key={i}><a className={css.cut} href={link(x.url)} title={x.url} target="_blank" rel="noreferrer">{x.title || String(x.url).replace(/^https?:\/\/[^/]+/, "") || x.url}</a><div className="muted">{x.category === "brand" ? <b>Your website</b> : x.domain} · quoted {x.count} {x.count === 1 ? "time" : "times"}{x.isNew ? " · new" : ""}</div></li>)}</ul>{more("p", l)}</> : <p className="small muted">No page was quoted yet.</p>; })}</section></div>
      <details className="panel fold"><summary><h2>What the assistants search for</h2></summary>{part("searches", d => { const l = arr(d.data); return l.length ? <ul className={css.plain}>{l.map((x, i) => <li key={i}>{x.query} <span className="muted">· {x.runs} {x.runs === 1 ? "time" : "times"}</span></li>)}</ul> : <p className="small muted">The assistants did not show any searches in this period.</p>; })}</details>
    </div>}
  </SitePage>);
}
