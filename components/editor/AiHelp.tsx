"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cleanHtml, hideFixed, replaceSection, sectionsOf, showFixed } from "@/lib/editorDom";
import { Notice, Spinner } from "@/components/ui";
import css from "./editor.module.css";

type Say = { kind: "ok" | "warn" | "bad"; text: string } | null;
export async function askAssistant(body: any): Promise<{ data?: any; error?: string }> {
  try {
    const { data } = await supabase.auth.getSession();
    const r = await fetch("/api/editor/rewrite", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({}));
    return r.ok ? { data: j } : { error: j.error || `The writing assistant could not answer (code ${r.status}). Your text is unchanged.` };
  } catch { return { error: "We could not reach the server. Your text is unchanged. Check your internet connection and try again." }; }
}
const MODES: [string, string][] = [["simpler", "Make it simpler"], ["shorter", "Shorter"], ["longer", "Longer"], ["grammar", "Fix grammar"]];
export type Suggestion = { index: number; title: string; old: string; next: string; missing: string[] };

// Pick a part, say what to change. The answer is only a suggestion: it goes to <Compare>, nothing changes until "Use it".
export function AiHelp({ html, site, language, disabled, onSuggest }: { html: string; site: string; language: string; disabled: boolean; onSuggest: (s: Suggestion) => void }) {
  const list = useMemo(() => sectionsOf(html), [html]); const [at, setAt] = useState(0); const [own, setOwn] = useState(""); const [busy, setBusy] = useState(""); const [say, setSay] = useState<Say>(null);
  const cur = list.find(s => s.index === at) || list[0];
  async function go(mode: string) {
    if (!cur) return; setBusy(mode); setSay(null); const h = hideFixed(cur.html);
    const { data, error } = await askAssistant({ site, mode, html: h.html, instruction: mode === "own" ? own : undefined, language }); setBusy("");
    if (error || !data?.html) { setSay({ kind: "bad", text: error || "No answer came back. Your text is unchanged." }); return; }
    const next = showFixed(data.html, h.kept, cur.html); if (next === cleanHtml(cur.html).html) { setSay({ kind: "ok", text: "The assistant found nothing to change in this part." }); return; }
    onSuggest({ index: cur.index, title: cur.title, old: cur.html, next, missing: data.missing || [] });
  }
  const off = disabled || !!busy || !cur;
  return (<section className="panel" aria-labelledby="ai-h"><h2 id="ai-h">Writing help</h2>
    <div className={css.field}><label htmlFor="part" className="small">Which part?</label><select id="part" value={cur?.index ?? 0} onChange={e => { setAt(+e.target.value); setSay(null); }}>{list.map(s => <option key={s.index} value={s.index}>{s.title.slice(0, 70)}</option>)}</select></div>
    <div className="btnrow">{MODES.map(([m, t]) => <button key={m} disabled={off} onClick={() => go(m)}>{busy === m ? "Working…" : t}</button>)}</div>
    <form style={{ marginTop: 12 }} onSubmit={e => { e.preventDefault(); go("own"); }}><label htmlFor="own-i" className="small"><b>Or say what to change</b></label>
      <textarea id="own-i" className={css.ta} rows={2} maxLength={500} placeholder="For example: turn the steps into a list" value={own} onChange={e => setOwn(e.target.value)} />
      <button disabled={off || own.trim().length < 3} style={{ marginTop: 6 }}>{busy === "own" ? "Working…" : "Change it"}</button></form>
    <div aria-live="polite" style={{ marginTop: 10 }}>{busy ? <Spinner label="Working on it, usually 10 to 30 seconds." /> : say ? <Notice kind={say.kind}>{say.text}</Notice> : <p className="small muted" style={{ margin: 0 }}>You see the old and the new text next to each other before anything changes. Numbers and names that are not in your text are refused.</p>}</div>
  </section>);
}

export function Compare({ s, html, rtl, onUse, onKeep }: { s: Suggestion; html: string; rtl: boolean; onUse: (html: string) => void; onKeep: () => void }) {
  const head = useRef<HTMLHeadingElement>(null); const [gone, setGone] = useState(false);
  useEffect(() => { head.current?.focus(); head.current?.scrollIntoView({ block: "start", behavior: "auto" }); }, [s]);
  const safe = useMemo(() => ({ old: cleanHtml(s.old).html, next: cleanHtml(s.next).html }), [s]);
  return (<section className="panel" style={{ marginBottom: 18, scrollMarginTop: 80 }} aria-labelledby="cmp-h"><h2 id="cmp-h" ref={head} tabIndex={-1} style={{ scrollMarginTop: 90 }}>Suggestion for “{s.title}”</h2>
    <div className={css.compare}><div><h3>Your text now</h3><div className={css.paper} tabIndex={0} role="region" aria-label="Your text now" dir={rtl ? "rtl" : undefined} dangerouslySetInnerHTML={{ __html: safe.old }} /></div>
      <div><h3>New version</h3><div className={css.paper} tabIndex={0} role="region" aria-label="New version" dir={rtl ? "rtl" : undefined} dangerouslySetInnerHTML={{ __html: safe.next }} /></div></div>
    {!!s.missing.length && <Notice kind="warn">These numbers are no longer in the new version: {s.missing.join(", ")}. Check that this is what you want.</Notice>}
    {gone && <Notice kind="warn">You changed this part of the text in the meantime, so the suggestion does not fit any more. Ask again.</Notice>}
    <div className="btnrow"><button className="ok" disabled={gone} onClick={() => { const n = replaceSection(html, s.index, s.old, safe.next); if (n === null) setGone(true); else onUse(n); }}>Use it</button><button onClick={onKeep}>Keep mine</button></div>
    <p className="small muted" style={{ margin: "8px 0 0" }}>You can take it back with Undo. Nothing is saved until you press Save.</p>
  </section>);
}
