"use client";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import SitePage from "@/components/SitePage";
import useSites from "@/components/useSites";
import { Notice, Skeleton, Spinner, useActions, useConfirm } from "@/components/ui";
import { Change, Started, agentState, byKind, changes, kindName, kindWhy, nextRun, safeOnes } from "@/lib/agentChanges";
import { plainDb, rawDb } from "@/lib/plainDb";
import type { Result } from "@/lib/postActions";
import { runContent, supabase } from "@/lib/supabase";
import css from "./agent.module.css";

type Data = { site: string; list: Change[]; found: number | null; fixed: number; rows: any[]; foundAt: string | null; error: any; partial: any };
const SHOW = 3, KEY = "sab_agent_run";
const started = (site: string): Started => { try { return JSON.parse(localStorage.getItem(KEY) || "{}")[site] || null; } catch { return null; } };
const remember = (site: string, v: Started) => { try { const a = JSON.parse(localStorage.getItem(KEY) || "{}"); if (v) a[site] = v; else delete a[site]; localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* private mode: the page forgets, nothing breaks */ } };
const path = (u: string) => { const p = u.replace(/^https?:\/\/[^/]+/, ""); return !p || p === "/" ? "Home page" : p; }, when = (t: any) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
const good = (message: string): Result => ({ ok: true, kind: "ok", message }), bad = (e: any, message?: string): Result => ({ ok: false, kind: "bad", message: message || plainDb(e), raw: rawDb(e) });

async function load(s: any): Promise<Data> {
  const of = (t: string, c: string, o?: any) => supabase.from(t).select(c, o).eq("site_id", s.id);
  const openIssues = async () => { const out: any[] = []; for (let i = 0; i < 5; i++) { const r = await of("tech_issues", "url,code").eq("status", "open").order("id").range(i * 1000, i * 1000 + 999); if (r.error) return null; out.push(...(r.data || [])); if ((r.data || []).length < 1000) return new Set(out.map(x => `${x.url}|${x.code}`)); } return null; };
  const [p, h, f, n, done, open, st, last] = await Promise.all([of("proposals", "*").in("status", ["pending", "approved"]).order("id", { ascending: false }).limit(500), of("proposals", "*").in("status", ["applied", "rollback_requested", "rolled_back", "failed"]).order("id", { ascending: false }).limit(100),
    of("tech_fixes", "*").order("id", { ascending: false }).limit(1000), of("tech_issues", "id", { count: "exact" }).eq("status", "open").limit(1), of("proposals", "id", { count: "exact" }).eq("status", "applied").limit(1), openIssues(),
    of("task_status", "*").eq("task", "site_agent").order("id", { ascending: false }).limit(20), of("tech_issues", "found_at").order("found_at", { ascending: false }).limit(1)]);
  return { site: s.id, list: changes([...(p.data || []), ...(h.data || [])], f.data || [], s, open), found: n.error ? null : n.count || 0, fixed: done.count || 0, rows: st.data || [], foundAt: (last.data as any)?.[0]?.found_at || null, error: p.error || h.error, partial: f.error || n.error || st.error };
}

function Diff({ c }: { c: Change }) {
  if (c.diff.length > 1 && c.diff.every(l => !l.before)) return (<div className={css.diff}><div><div><span>Now</span><p><i>Nothing there now</i></p></div><div><span>New</span><p className={css.lines}>{c.diff.map((l, i) => <span key={i} className={css.line}><b>{l.name}</b>{l.after}</span>)}</p></div></div></div>);
  return (<div className={css.diff}>{c.diff.map((l, i) => <div key={i}>{l.name && <b>{l.name}</b>}
    <div><span>Now</span><p>{l.before || <i>Nothing there now</i>}</p></div><div><span>New</span><p className={css.new}>{l.after || <i>Removed</i>}</p></div></div>)}</div>);
}
const Item = ({ c, children, note }: { c: Change; children?: ReactNode; note?: ReactNode }) => (<li><div className={css.head}><a href={/^https?:\/\//i.test(c.url) ? c.url : undefined} target="_blank" rel="noreferrer">{path(c.url)}</a>{note}</div>
  {c.warn && <p className="small" style={{ color: "var(--warn)" }}>{c.warn}</p>}<Diff c={c} />{c.why && <p className="small muted">{c.why}</p>}{children && <div className="btnrow">{children}</div>}</li>);

export default function Agent() {
  const s = useSites(), { site, cur } = s; const [d, setD] = useState<Data | null>(null); const [all, setAll] = useState<Record<string, boolean>>({}); const [, tick] = useState(0); const want = useRef(""); want.current = site; const [confirm, dialog] = useConfirm();
  const get = useCallback(async () => { if (!cur) return; const r = await load(cur); if (want.current === r.site) setD(r); }, [cur]);
  useEffect(() => { setD(null); setAll({}); get(); }, [get]);
  const { busy, act, bar } = useActions(get), off = !!busy;
  const has = d && d.site === site ? d : null, st = has ? agentState(has.rows, started(site), has.foundAt) : null, answered = !!st?.answered, running = !!st?.running;
  useEffect(() => { if (answered) remember(site, null); }, [answered, site]);
  useEffect(() => { if (!running) return; const id = setInterval(() => { if (!document.hidden) { tick(x => x + 1); get(); } }, 20_000); return () => clearInterval(id); }, [running, get]);

  const list = useMemo(() => has?.list || [], [has]), waiting = list.filter(c => c.status === "pending"), safe = waiting.filter(c => c.safe).sort((a, b) => Number(a.review) - Number(b.review)), first = waiting.filter(c => !c.safe), ready = safeOnes(list), approved = list.filter(c => c.status === "approved"), manual = list.filter(c => c.manual), history = list.filter(c => ["applied", "rollback_requested", "rolled_back", "failed"].includes(c.status)).sort((a, b) => b.at.localeCompare(a.at));
  const hosted = cur?.type === "cms", paused = cur?.mode === "paused", who = cur?.reviewer_name || "the reviewer";

  async function run(done: string): Promise<Result> {
    const statusId = Number(has?.rows[0]?.id || 0), r = await runContent("agent", site); if (!r.ok) return { ok: false, kind: "bad", message: r.message, raw: r.detail };
    remember(site, { at: Date.now(), statusId }); return good(done);
  }
  // The decision is the proposals row, exactly as on Fixes and Page changes. A row that has moved on in the meantime is not touched.
  async function set(id: number, from: string, to: string): Promise<any> {
    const { data: u } = await supabase.auth.getUser(), r = await supabase.from("proposals").update({ status: to, ...(from === "pending" ? { decided_at: new Date().toISOString(), decided_by: u.user?.email } : {}) }).eq("id", id).eq("site_id", site).eq("status", from).select("id");
    if (r.error) return r.error; if (!r.data?.length) return { code: "P0001", message: "This change has already moved on. The list is up to date again now." };
    if (from === "pending") await supabase.from("tech_fixes").update({ status: to }).eq("proposal_id", id).eq("status", "proposed");
    return null;
  }
  const decide = (c: Change, to: "approved" | "rejected") => act(c.key, async () => { const e = await set(c.id, "pending", to); return e ? bad(e) : good(to === "approved" ? "Approved. It goes on your website with the next run." : "Skipped. Your website stays as it is."); });
  async function review(c: Change) {
    if (!(await confirm({ title: `Has ${who} read this?`, body: `Confirm only if ${who} has read this text and it is medically correct. Your name is saved with it.`, yes: "Yes, it was read" }))) return;
    act(c.key, async () => { const { data: u } = await supabase.auth.getUser(), r = await supabase.from("proposals").update({ reviewed_by: cur?.reviewer_name || u.user?.email, reviewed_at: new Date().toISOString() }).eq("id", c.id).eq("status", "pending").select("id"); return r.error || !r.data?.length ? bad(r.error, r.error ? undefined : "This change has already moved on.") : good("Saved. You can approve it now."); });
  }
  async function approveAll() {
    const todo = ready; if (!todo.length || !(await confirm({ title: `Approve ${todo.length} safe ${todo.length === 1 ? "change" : "changes"}?`, body: <><p>These are small and can be undone:</p><ul>{byKind(todo).map(([k, l]) => <li key={k}>{k}: {l.length}</li>)}</ul><p>“Read these first” is not included.</p></>, yes: `Approve ${todo.length}` }))) return;
    act("all", async () => { let ok = 0, last: any = null; for (const c of todo) { const e = await set(c.id, "pending", "approved"); if (e) last = e; else ok++; }
      return !last ? good(`${ok} approved. They go on your website with the next run.`) : ok ? { ok: true, kind: "warn", message: `${ok} of ${todo.length} approved. The others are still in the list.`, raw: rawDb(last) } : bad(last); });
  }
  async function undo(c: Change) {
    if (!(await confirm({ title: "Undo this change?", body: "The old version comes back with the next run.", yes: "Undo" }))) return;
    act(c.key, async () => { const e = await set(c.id, "applied", "rollback_requested"); return e ? bad(e) : good("Undo is planned. It happens with the next run."); });
  }

  const cut = (k: string, l: Change[]) => (all[k] ? l : l.slice(0, SHOW)), more = (k: string, l: Change[]) => l.length > SHOW && <button className="linkbtn" onClick={() => setAll({ ...all, [k]: !all[k] })}>{all[k] ? "Show fewer" : `Show all ${l.length}`}</button>;
  const buttons = (c: Change) => <>{c.review && <button disabled={off} onClick={() => review(c)}>{`${who} has read it`}</button>}<button disabled={off || c.review} aria-label={`Approve: ${kindName(c.kind)}, ${path(c.url)}`} onClick={() => decide(c, "approved")}>{busy === c.key ? "Saving…" : "Approve"}</button><button className="linkbtn" disabled={off} aria-label={`Skip: ${kindName(c.kind)}, ${path(c.url)}`} onClick={() => decide(c, "rejected")}>Skip</button></>;
  const groups = (l: Change[], pre: string) => byKind(l).map(([name, g]) => <section key={name} className={css.group}><h3>{name} <span className="muted">({g.length})</span></h3>{kindWhy(g[0].kind) && <p className="small muted">{kindWhy(g[0].kind)}</p>}<ul>{cut(pre + name, g).map(c => <Item key={c.key} c={c}>{buttons(c)}</Item>)}</ul>{more(pre + name, g)}</section>);
  const state = (c: Change): [string, string] => c.status === "failed" ? ["bad", "Did not work"] : c.status === "rolled_back" ? ["warn", "Undone"] : c.status === "rollback_requested" ? ["warn", "Undo planned"] : c.live === "yes" ? ["ok", "Checked live"] : c.live === "no" ? ["bad", "Not seen on the page"] : c.live === "wait" ? ["warn", "Live check still open"] : ["ok", "On your website"];
  const planned = approved.length + history.filter(c => c.status === "rollback_requested").length;

  return (<SitePage s={s} title="SEO agent" lede="It checks your website, suggests exact changes, and makes only the ones you approve.">{dialog}{bar}
    {site && !has && <Skeleton rows={3} h={110} />}
    {has && st && <div className="stack">
      {has.error && <Notice kind="bad" raw={rawDb(has.error)} action={{ label: "Try again", onClick: get }}>{plainDb(has.error, "The suggestions could not be loaded.")}</Notice>}
      {!has.error && has.partial && <Notice kind="warn" raw={rawDb(has.partial)}>{plainDb(has.partial, "Some details could not be loaded, so the list may be incomplete.")}</Notice>}
      {paused && <Notice kind="warn">This website is paused, so the agent does nothing here. <Link href="/?all=1">Change this under All projects</Link></Notice>}
      {hosted && <Notice kind="info">On this platform the agent only checks. The steps to do by hand are at the end of this page.</Notice>}
      {st.failed && <Notice kind="bad" raw={st.failed.detail ? rawDb(st.failed.detail) : undefined}>The last run did not finish. {st.failed.reason_plain} {st.failed.fix_hint}</Notice>}
      {st.late && <Notice kind="warn">A run was started, but nothing has been heard from it. You can start it again.</Notice>}
      <section className="panel"><div className={css.top}><div>{running ? <Spinner label={st.says || "The agent is working. This page updates by itself."} /> : <p>{st.lastScan ? <>Last scan: <b>{when(st.lastScan)}</b></> : "This website has not been scanned yet."}</p>}{!paused && <p className="small muted">Next scan: {when(nextRun())} (India time), every day.</p>}</div>
        <button className="pri" disabled={off || running || paused} onClick={() => act("scan", () => run("Started. The scan usually takes a few minutes."))}>{busy === "scan" ? "Starting…" : running ? "Working…" : "Scan now"}</button></div>
        <dl className={css.nums}><div><dt>Problems found</dt><dd>{has.found ?? "–"}</dd></div><div><dt>Waiting for you</dt><dd>{waiting.length}</dd></div><div><dt>Changes made</dt><dd>{has.fixed}</dd></div></dl></section>
      {planned > 0 && !running && <Notice kind="info" action={paused ? undefined : { label: busy === "apply" ? "Starting…" : "Do it now", disabled: off, onClick: () => act("apply", () => run("Started. This usually takes a few minutes.")) }}>{approved.length > 0 && `${approved.length} approved ${approved.length === 1 ? "change goes" : "changes go"} on your website with the next run. `}{planned > approved.length && "An undo is planned too."}</Notice>}

      {!has.error && !waiting.length && <section className="panel"><h2>Nothing waits for you</h2><p className="small muted">{st.lastScan ? "New suggestions appear here after the next scan." : "Press “Scan now” to get the first suggestions."}</p></section>}
      {safe.length > 0 && <section className="panel"><div className={css.top}><div><h2>Safe changes</h2><p className="small muted">Small, and each one can be undone.</p></div>{ready.length > 0 && <button className="pri" disabled={off} onClick={approveAll}>{busy === "all" ? "Saving…" : `Approve all safe ones (${ready.length})`}</button>}</div>{groups(safe, "s")}</section>}
      {first.length > 0 && <section className="panel"><h2>Read these first</h2><p className="small muted">These change what people read or what Google shows. Decide one at a time.</p>{groups(first, "r")}</section>}

      {history.length > 0 && <details className="panel fold"><summary><h2>What was changed</h2></summary><ul className={css.list}>{cut("h", history).map(c => { const [tone, label] = state(c); return (<Item key={c.key} c={{ ...c, why: "" }} note={<><span className="muted">{kindName(c.kind)}</span><span className={`pill ${tone}`}>{label}</span><span className="small muted">{when(c.at)}</span></>}>
        {(c.undo || c.reason) && <>{c.undo && <button disabled={off} onClick={() => undo(c)}>{busy === c.key ? "Saving…" : "Undo"}</button>}{c.reason && <details className="helper"><summary>Details for your web helper</summary><code>{rawDb(c.reason)}</code></details>}</>}</Item>); })}</ul>{more("h", history)}</details>}
      {manual.length > 0 && <details className="panel fold" open={hosted}><summary><h2>To do by hand ({manual.length})</h2></summary><p className="small muted">The agent cannot change these for you. Your web helper can follow the steps.</p><ul className={css.list}>{cut("m", manual).map(c => <li key={c.key}><div className={css.head}><a href={/^https?:\/\//i.test(c.url) ? c.url : undefined} target="_blank" rel="noreferrer">{path(c.url)}</a></div>{c.why && <p className="small">{c.why}</p>}{c.diff[0].before && <p className="small muted">Found: {c.diff[0].before}</p>}<p className={css.steps}>{c.diff[0].after}</p></li>)}</ul>{more("m", manual)}</details>}
    </div>}
  </SitePage>);
}
