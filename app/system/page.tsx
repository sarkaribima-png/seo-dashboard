"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { Check, GROUP_TITLE, Group, Status, bySeverity, helperText, summarize } from "@/lib/selfcheck";

const ORDER: Group[] = ["setup", "database", "websites", "data", "agent"];
const COLOR: Record<Status, string> = { ok: "var(--ok)", warn: "var(--warn)", fail: "var(--bad)" };
const LABEL: Record<Status, string> = { ok: "Working", warn: "Needs a look", fail: "Needs fixing" };
const MARK: Record<Status, string> = { ok: "\u2713", warn: "!", fail: "\u2715" };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) + " IST";

export default function System() {
  const [checks, setChecks] = useState<Check[]>([]); const [loading, setLoading] = useState({ core: true, sites: true });
  const [err, setErr] = useState(""); const [at, setAt] = useState(""); const [note, setNote] = useState<Record<string, string>>({}); const [busy, setBusy] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({}); const [noSites, setNoSites] = useState(false);

  const call = useCallback(async (part: "core" | "sites") => {
    const { data: ses } = await supabase.auth.getSession();
    try {
      const r = await fetch("/api/selfcheck?part=" + part, { headers: { Authorization: `Bearer ${ses.session?.access_token}` }, cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok && !j.checks) { setErr(j.error || "The check could not run. Please try again in a minute."); return []; }
      if (j.error && j.setup_needed) setErr(j.error);
      setAt(j.checked_at || new Date().toISOString()); if (part === "core") setNoSites(!!j.no_sites);
      return (j.checks || []) as Check[];
    } catch { setErr("The check could not run. Please check your internet and try again."); return []; }
  }, []);

  const run = useCallback(() => {
    setErr(""); setLoading({ core: true, sites: true }); setChecks([]);
    // two requests in parallel: the quick checks show up first, the slower website connection tests fill in after
    call("core").then(c => { setChecks(p => [...p.filter(x => x.group === "websites"), ...c]); setLoading(l => ({ ...l, core: false })); });
    call("sites").then(c => { setChecks(p => [...p.filter(x => x.group !== "websites"), ...c]); setLoading(l => ({ ...l, sites: false })); });
  }, [call]);
  useEffect(() => { run(); }, [run]);

  async function runAgent(key: string) {
    setBusy(key); const { data: ses } = await supabase.auth.getSession();
    const r = await fetch("/api/selfcheck", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ses.session?.access_token}` }, body: JSON.stringify({ action: "run_agent" }) });
    const j = await r.json().catch(() => ({})); setNote(n => ({ ...n, [key]: j.message || j.error || "The check could not be started." })); setBusy("");
  }
  async function copy(key: string, c: Check) {
    try { await navigator.clipboard.writeText(helperText(c, at ? when(at) : "")); setNote(n => ({ ...n, [key]: "Details copied. Send them to your web helper." })); }
    catch { setNote(n => ({ ...n, [key]: "Could not copy. Ask your web helper to open this page." })); }
  }

  const busyAny = loading.core || loading.sites; const s = summarize(checks);
  return (<Shell>
    <div className="row"><h1 style={{ margin: 0 }}>System check</h1><span className="sp" /><button onClick={run} disabled={busyAny}>{busyAny ? "Checking..." : "Check again"}</button></div>
    <p className="muted small">This page tests whether everything behind your dashboard is in place: the database, your websites, your data and the background worker. Nothing is changed by checking. Passwords and keys are never shown.</p>
    {err && <div className="card" style={{ marginBottom: 14, borderColor: "var(--warn)" }}>{err}</div>}
    {!err && (checks.length > 0 || !busyAny) && <div className="card" style={{ marginBottom: 14, borderLeft: `6px solid ${COLOR[s.overall]}` }}>
      <div className="row" style={{ marginBottom: 0 }}><b style={{ fontSize: 18, color: COLOR[s.overall] }}>{busyAny ? "Checking... " : ""}{s.headline}</b><span className="sp" />
        <span className="small muted">{s.ok} working · {s.warn} to look at · {s.fail} to fix{at ? ` · checked ${when(at)}` : ""}</span></div></div>}
    {busyAny && !checks.length && <p className="muted">Checking everything. This can take up to a minute when websites are slow to answer.</p>}
    {noSites && !loading.core && <div className="card" style={{ marginBottom: 14 }}>No website is connected yet. <Link href="/sites">Connect your first website</Link></div>}

    {ORDER.map(g => {
      const list = checks.filter(c => c.group === g).sort(bySeverity); const wait = (g === "websites" && loading.sites) || (g !== "websites" && loading.core);
      if (!list.length && !wait) return null;
      return (<div key={g} className="card" style={{ marginBottom: 14 }}><h2>{GROUP_TITLE[g]}</h2>
        {!list.length && wait && <p className="muted small">Checking...</p>}
        {list.map((c, i) => { const key = g + c.id + (c.site_id || "") + i; const h = c.fixHint;
          return (<div key={key} style={{ borderLeft: `4px solid ${COLOR[c.status]}`, paddingLeft: 12, margin: "0 0 16px" }}>
            <div><span className="badge" style={{ color: COLOR[c.status], fontWeight: 700 }}>{MARK[c.status]} {LABEL[c.status]}</span> <b>{c.title}</b>{c.domain && g !== "websites" && g !== "data" ? <span className="muted small"> · {c.domain}</span> : null}</div>
            <div className="small" style={{ marginTop: 4 }}><b>What we found:</b> {c.what}</div>
            {c.status !== "ok" && c.why && <div className="small"><b>Why it matters:</b> {c.why}</div>}
            {c.status !== "ok" && c.fix && <div className="small"><b>How to fix it:</b> {c.fix}</div>}
            {c.status !== "ok" && h && <div className="row" style={{ marginTop: 8, marginBottom: 0 }}>
              {h.href && <Link href={h.href}><button className="pri">Fix it: {h.label}</button></Link>}
              {h.action === "run_agent" && <button className="pri" disabled={busy === key} onClick={() => runAgent(key)}>{busy === key ? "Starting..." : "Fix it: " + h.label}</button>}
              {h.action === "recheck" && <button className="pri" disabled={busyAny} onClick={run}>Fix it: {h.label}</button>}
              {!h.href && !h.action && <button className="pri" onClick={() => copy(key, c)}>Fix it: {h.label}</button>}
              {c.tech && <button onClick={() => setOpen(o => ({ ...o, [key]: !o[key] }))}>{open[key] ? "Hide details" : "Show details"}</button>}
              {c.tech && (h.href || h.action) && <button onClick={() => copy(key, c)}>Copy details for my web helper</button>}
              {note[key] && <span className="small muted">{note[key]}</span>}</div>}
            {c.status !== "ok" && open[key] && c.tech && <pre className="small muted" style={{ whiteSpace: "pre-wrap", margin: "8px 0 0" }}>{c.tech}</pre>}
          </div>); })}</div>);
    })}
  </Shell>);
}
