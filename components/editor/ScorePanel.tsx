"use client";
import { useMemo } from "react";
import { Check, ScoreInput, seoScore } from "@/lib/seoScore";
import css from "./editor.module.css";

const SIGN = { good: ["✓", css.good, "Good"], ok: ["–", css.okay, "Could be better"], bad: ["!", css.badc, "Needs work"] } as const;
// Counts again while the person types. It is a checklist, not a promise about Google.
export default function ScorePanel({ input, keyword, setKeyword }: { input: ScoreInput; keyword: string; setKeyword: (v: string) => void }) {
  const s = useMemo(() => seoScore(input), [input]), order = { bad: 0, ok: 1, good: 2 }, list = [...s.checks].sort((a, b) => order[a.state] - order[b.state]), todo = list.filter(c => c.state !== "good"), done = list.filter(c => c.state === "good"), open = s.checks.filter(c => c.state !== "good").length;
  const rows = (l: Check[]) => <ul className={css.checks}>{l.map(c => <li key={c.id}><span className={SIGN[c.state][1]} aria-hidden="true"><b>{SIGN[c.state][0]}</b></span><span><b>{c.label}</b>: {c.detail}<span className="sr">. {SIGN[c.state][2]}</span></span>{c.state !== "good" && <span className={css.tip}>{c.tip}</span>}</li>)}</ul>;
  return (<section className="panel" aria-labelledby="score-h">
    <h2 id="score-h">Check of this post</h2>
    <div className={css.score}><span className={`${css.num} ${s.score >= 80 ? css.good : s.score >= 55 ? css.okay : css.badc}`}>{s.score}</span><span className="small muted">out of 100. {open ? `${open} ${open === 1 ? "point" : "points"} can be better.` : "Everything on this list is good."} It is a checklist, not a promise about Google.</span></div>
    {!!s.mustFix.length && <><p className="small" style={{ margin: "0 0 4px" }}><b className={css.badc}>Fix before you approve</b> (otherwise it cannot go live):</p><ul className={css.must}>{s.mustFix.map(m => <li key={m}>{m}</li>)}</ul></>}
    <div className={css.field}><label htmlFor="kw" className="small">Main search words</label><input id="kw" value={keyword} maxLength={120} onChange={e => setKeyword(e.target.value)} aria-describedby="kw-h" /><span id="kw-h" className={css.count}>Only used for this check.</span></div>
    {!!todo.length && rows(todo)}
    {!!done.length && <details className="fold"><summary>{done.length} good</summary>{rows(done)}</details>}
  </section>);
}
