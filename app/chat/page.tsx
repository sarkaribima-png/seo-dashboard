"use client";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import { Empty, Notice, Skeleton, Spinner } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";
import { plainDb, rawDb } from "@/lib/plainDb";
import Markdown from "./Markdown";
import css from "./chat.module.css";

type Action = { token: string; exp: number; tool: string; args: Record<string, any>; done?: "started" | "no" };
type Msg = { role: "user" | "assistant"; text: string; looked?: string[]; actions?: Action[] };
const START = ["What should I work on this week?", "How did my website do in Google in the last 28 days?", "Give me 5 good topics for new articles", "Pichhle 7 din me clicks badhe ya ghate?"];
const LABEL: Record<string, string> = { title: "Title", topic_id: "Topic number", keyword: "Main keyword", language: "Language", tone: "Tone", word_count: "Length (words)", notes: "Notes for the writer", source_url: "Source page" };
const HEAD: Record<string, [string, string, string]> = { write_article: ["Write this article?", "Yes, write it", "It is written in about 2 to 5 minutes. You read and approve it under My posts before it goes live."], prepare_posts: ["Prepare your posts?", "Yes, prepare them", "The best topics are chosen and written, as many as you set under My posts. You read and approve each one before it goes live."] };
const LOST = "We could not reach the server. Check your internet connection and try again.";

async function call(method: "GET" | "POST", body?: object): Promise<{ status: number; j: any }> {
  try {
    const { data } = await supabase.auth.getSession();
    const r = await fetch("/api/chat", { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, j: await r.json().catch(() => ({ error: `No answer came back (code ${r.status}). Please try again.` })) };
  } catch { return { status: 0, j: { error: LOST } }; }
}

export default function Ask() {
  const [sites, setSites] = useState<any[] | null>(null); const [sitesErr, setSitesErr] = useState<any>(null); const [site, setSite] = useState(""); const [uid, setUid] = useState("");
  const [off, setOff] = useState(""); const [log, setLog] = useState<Msg[] | null>(null); const [text, setText] = useState(""); const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  const now = useRef(""), end = useRef<HTMLDivElement>(null), key = uid && site ? `sab_chat|${uid}|${site}` : ""; now.current = key;
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUid(data.session?.user.id || ""));
    supabase.from("sites").select("*").order("id").then(({ data, error }) => { const s = (data || []).filter((x: any) => x.active !== false); setSitesErr(error); setSites(s); if (s.length) setSite(pickSite(s)); });
    call("GET").then(r => { if (r.status === 200 && r.j.ready === false) setOff(r.j.why || "This page is not switched on yet. Ask your web helper."); });
  }, []);
  // The conversation stays in this browser tab, per person and website. Closing the tab forgets it.
  useEffect(() => { if (!key) return; setErr(""); setBusy(""); try { const v = JSON.parse(sessionStorage.getItem(key) || "[]"); setLog(Array.isArray(v) ? v : []); } catch { setLog([]); } }, [key]);
  const save = useCallback((k: string, l: Msg[]) => { try { sessionStorage.setItem(k, JSON.stringify(l.slice(-40))); } catch { /* private mode or full: the page still works, it just forgets */ } if (now.current === k) setLog(l); }, []);
  useEffect(() => { if (log?.length) end.current?.scrollIntoView({ block: "end" }); }, [log?.length, busy]);

  async function ask(q: string) {
    q = q.trim(); if (!q || busy || !log || !key) return;
    const k = key, l: Msg[] = [...log, { role: "user", text: q }]; save(k, l); setText(""); setErr(""); setBusy("ask");
    const r = await call("POST", { site, messages: l.slice(-12).map(m => ({ role: m.role, text: m.text.slice(0, 4000) })) });
    if (r.status === 200) save(k, [...l, { role: "assistant", text: r.j.text, looked: r.j.looked, actions: r.j.actions }]); else save(k, log);
    if (now.current !== k) return;                                                  // the website was changed while we waited
    setBusy(""); if (r.status !== 200) { setText(q); if (r.status === 501) setOff(r.j.error); else setErr(r.j.error || LOST); }
  }
  async function decide(i: number, a: Action, yes: boolean) {
    if (busy || !log) return; const k = key, mark = (d: Action["done"]) => log.map((m, x) => (x === i ? { ...m, actions: m.actions?.map(y => (y.token === a.token ? { ...y, done: d } : y)) } : m));
    if (!yes) return save(k, mark("no"));
    setErr(""); setBusy(a.token); const r = await call("POST", { site, confirm: a.token });
    if (r.status === 200) save(k, [...mark("started"), { role: "assistant", text: r.j.text }]);
    if (now.current === k) { setBusy(""); if (r.status !== 200) setErr(r.j.error || LOST); }
  }

  return (<Shell>
    <div className="pagehead"><h1>Ask the assistant</h1><span className="sp" />{!!sites?.length && <SiteSelect sites={sites} value={site} onChange={setSite} />}{!!log?.length && <button disabled={!!busy} onClick={() => { save(key, []); setErr(""); }}>New conversation</button>}</div>
    <p className="lede">Ask about your website in your own words. It answers from your numbers and posts here.</p>
    {sitesErr && <Notice kind="bad" raw={rawDb(sitesErr)}>{plainDb(sitesErr, "Your websites could not be loaded. Please refresh in a minute.")}</Notice>}
    {sites && !sites.length && !sitesErr && <Empty title="No website yet" text="Add your website first. Then you can ask about it here."><Link href="/sites/new"><button className="pri">Add a website</button></Link></Empty>}
    {(!sites || (site && !log)) && <Skeleton rows={3} h={60} />}
    {off && <Empty title="Not switched on yet" text={off}><Link href="/home"><button>Go to My posts</button></Link></Empty>}
    {log && site && !off && <div className={css.box}>
      {!log.length && <div className={css.chips} aria-label="Examples">{START.map(q => <button key={q} disabled={!!busy} onClick={() => ask(q)}>{q}</button>)}</div>}
      <ul className={css.log} aria-live="polite">{log.map((m, i) => <li key={i} className={m.role === "user" ? css.me : css.it}>
        {m.role === "user" ? m.text : <Markdown text={m.text} />}
        {!!m.looked?.length && <div className={css.looked}>Looked at: {m.looked.join(", ")}</div>}
        {m.actions?.map(a => { const [q, yes, next] = HEAD[a.tool] || ["Start this?", "Yes", ""], old = a.exp < Date.now(); return (<div key={a.token} className={`panel ${css.action}`}>
          <b>{q}</b><dl className="facts">{Object.keys(LABEL).filter(k => a.args[k] !== undefined && a.args[k] !== "").map(k => [<dt key={k}>{LABEL[k]}</dt>, <dd key={k + "v"}>{String(a.args[k])}</dd>])}</dl><p className="small muted">{next}</p>
          {a.done === "started" ? <span className="pill ok">Started</span> : a.done === "no" ? <span className="pill warn">Not started</span> : old ? <span className="small muted">This button has expired. Ask again if you still want it.</span>
            : <div className="btnrow"><button className="ok" disabled={!!busy} onClick={() => decide(i, a, true)}>{busy === a.token ? "Starting…" : yes}</button><button disabled={!!busy} onClick={() => decide(i, a, false)}>No, thanks</button></div>}
        </div>); })}</li>)}
        {busy === "ask" && <li className={css.it}><Spinner label="Looking at your website…" /></li>}</ul>
      {err && <Notice kind="bad">{err}</Notice>}
      <form className={css.ask} onSubmit={(e: FormEvent) => { e.preventDefault(); ask(text); }}>
        <textarea aria-label="Your question" placeholder="Type your question" rows={2} maxLength={4000} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(text); } }} />
        <button className="pri" disabled={!!busy || !text.trim()}>Ask</button></form>
      <div ref={end} />
      <p className="small muted">The assistant can make mistakes, so check important numbers. It cannot publish anything. Your questions and the website data needed to answer them are sent to the AI service (Anthropic).</p>
    </div>}
  </Shell>);
}
