"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase, runContent } from "@/lib/supabase";
import { Empty, Next, Notice, Skeleton } from "@/components/ui";

type Item = { key: string; site_id: string; domain: string; task: string; what: string; code: string; why: string; fix: string; retry_action: string | null; detail: string; since: string };
type Data = { attention: Item[]; waiting: Item[]; ok: number; skipped: number; checked_at: string };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) + " IST";
// Messages from the Run button come back technical; the owner sees plain English only.
const plainRunError = (m: string) =>
  /401|403|bad credentials/i.test(m) ? "The key that lets this page start tasks has expired. Ask your web helper to renew it." :
  /expired|switched on/i.test(m) ? m :
  /not configured/i.test(m) ? "The Retry button is not switched on yet. The task will still run on its normal schedule." :
  /unauthorized/i.test(m) ? "Please sign in again." : m ? "The task could not be started. Wait a few minutes and try again." : "Started. Check back in 2 to 5 minutes.";

export default function Status() {
  const [data, setData] = useState<Data | null>(null); const [err, setErr] = useState(""); const [loading, setLoading] = useState(true);
  const [site, setSite] = useState("all"); const [sites, setSites] = useState<any[]>([]);
  const [busy, setBusy] = useState<string>(""); const [note, setNote] = useState<Record<string, string>>({});

  const load = useCallback(async (s: string) => {
    setLoading(true); setErr("");
    const { data: ses } = await supabase.auth.getSession();
    const r = await fetch("/api/status" + (s !== "all" ? "?site=" + encodeURIComponent(s) : ""), { headers: { Authorization: `Bearer ${ses.session?.access_token}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) { setErr(j.error || "Could not load status. Please refresh in a minute."); setData(j.attention ? j : null); }
    else setData(j);
    setLoading(false);
  }, []);
  useEffect(() => { supabase.from("sites").select("id,domain,active").order("id").then(({ data }) => setSites((data || []).filter((x: any) => x.active !== false))); }, []);
  useEffect(() => { load(site); }, [site, load]);

  async function retry(it: Item) {
    if (!it.retry_action) return;
    setBusy(it.key); const r = await runContent(it.retry_action, it.site_id);
    setNote(n => ({ ...n, [it.key]: r.ok ? "Started. Check back in 2 to 5 minutes." : plainRunError(r.message) })); setBusy("");
  }
  async function copy(it: Item) {
    const text = [`Site: ${it.domain}`, `Task: ${it.task}`, `Problem code: ${it.code}`, `Since: ${it.since}`, `Details: ${it.detail}`].join("\n");
    try { await navigator.clipboard.writeText(text); setNote(n => ({ ...n, [it.key]: "Details copied. Send them to your web helper." })); }
    catch { setNote(n => ({ ...n, [it.key]: "Could not copy. Ask your web helper to look at this item." })); }
  }

  const a = data?.attention || [], w = data?.waiting || [];
  return (<Shell>
    <div className="pagehead"><h1>Needs attention</h1><span className="sp" />
      <select value={site} onChange={e => setSite(e.target.value)} aria-label="Website"><option value="all">All websites</option>{sites.map(s => <option key={s.id} value={s.id}>{s.domain}</option>)}</select>
      <button onClick={() => load(site)} disabled={loading}>{loading ? "Checking…" : "Check again"}</button></div>
    <p className="lede">Anything that did not finish is listed here, with the reason and what to do.</p>
    {err && <Notice kind="bad">{err}</Notice>}
    {loading && !data && <Skeleton rows={2} h={110} />}
    {data && <Notice kind={a.length ? "bad" : "ok"}>{a.length ? <b>{a.length} {a.length > 1 ? "things need" : "thing needs"} your attention.</b> : <b>Nothing needs your attention.</b>} {w.length} waiting for the right time, {data.ok} running fine. Last checked {when(data.checked_at)}.</Notice>}

    <div className="panel" style={{ marginBottom: 14 }}><h2>Did not finish</h2>
      {!a.length && !loading && <Empty title="All good" text="Nothing failed that you need to act on. If something does, it will show up here with a reason." />}
      <div className="stack">{a.map(it => (<div key={it.key} style={{ borderLeft: "5px solid var(--bad)", paddingLeft: 14 }}>
        <div><b>{it.what}</b> <span className="badge">{it.domain}</span> <span className="muted small">since {when(it.since)}</span></div>
        <div className="small" style={{ marginTop: 6 }}><b>Why:</b> {it.why}</div>
        <div className="small"><b>What to do:</b> {it.fix}</div>
        <div className="btnrow" style={{ marginTop: 10 }}>
          {it.retry_action && <button className="pri" disabled={busy === it.key} onClick={() => retry(it)}>{busy === it.key ? "Starting…" : "Try again"}</button>}
          <button onClick={() => copy(it)}>Copy details for my web helper</button></div>
        {note[it.key] && <p className="small" role="status" style={{ margin: "8px 0 0" }}>{note[it.key]}</p>}
        <Next>{it.retry_action ? "Try again starts the task now. It takes 2 to 5 minutes. If it fails again, copy the details and send them to your web helper." : "Copy the details and send them to your web helper. Nothing else is needed from you."}</Next>
      </div>))}</div></div>

    <div className="panel tw"><h2>Waiting, nothing is wrong</h2>
      <p className="muted small">These were left for later on purpose. They run by themselves when the time or the approval is right.</p>
      <table><thead><tr><th>Site</th><th>What</th><th>Waiting because</th><th>What to do</th></tr></thead><tbody>
        {w.map(it => (<tr key={it.key}><td className="small">{it.domain}</td><td>{it.what.replace(/ was not /, " will be ").replace(/ did not /, " will ")}</td>
          <td className="small"><span className="pill warn">Waiting</span> {it.why}</td><td className="small">{it.fix}</td></tr>))}
        {!w.length && <tr><td colSpan={4} className="muted">Nothing is waiting.</td></tr>}</tbody></table></div>
  </Shell>);
}
