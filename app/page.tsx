"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import Shell from "@/components/Shell";
import { runAgent, supabase } from "@/lib/supabase";
import { setCurrentSite } from "@/lib/currentSite";
import { Empty, Next, Notice, Skeleton, plainRun, useConfirm } from "@/components/ui";
import { plainDb } from "@/lib/plainDb";
import { placeAfterLogin } from "@/lib/afterLogin";

const DAY = 864e5;
const d10 = (t: number) => new Date(t).toISOString().slice(0, 10);
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sum = (a: any[], k: string) => a.reduce((s, r) => s + (+r[k] || 0), 0);
const wpos = (a: any[]) => { const i = sum(a, "impressions"); return i ? a.reduce((s, r) => s + (+r.position || 0) * (+r.impressions || 0), 0) / i : null; };
const pct = (n: number, p: number) => (p > 0 ? ((n - p) / p) * 100 : null);
const bucket = (p: number) => (p <= 3 ? 0 : p <= 10 ? 1 : p <= 20 ? 2 : 3);
const BUCKETS = ["#1–3", "#4–10", "#11–20", "#21+"];
async function fetchAll(build: (f: number, t: number) => any) {
  let out: any[] = []; for (let i = 0; i < 40; i++) { const { data } = await build(i * 1000, i * 1000 + 999); out = out.concat(data || []); if (!data || data.length < 1000) break; } return out;
}

function Delta({ v, inv }: { v: number | null; inv?: boolean }) {
  if (v == null || !isFinite(v)) return null;
  const good = inv ? v < 0 : v > 0;
  return <span className={good ? "up" : "down"} style={{ fontSize: 12 }}> {v > 0 ? "▲" : "▼"} {Math.abs(v).toFixed(0)}%</span>;
}
function Spark({ data, color }: { data: { v: number }[]; color: string }) {
  if (data.length < 2) return <div style={{ height: 44 }} className="muted small">no data yet</div>;
  return <div style={{ height: 44 }}><ResponsiveContainer><AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}><Area type="monotone" dataKey="v" stroke={color} fill={color} fillOpacity={0.18} strokeWidth={1.5} isAnimationActive={false} /></AreaChart></ResponsiveContainer></div>;
}

// "/" only decides where to go: visitors see the public page, signed-in people "My posts" (or the welcome while they have no website). Projects stays at /?all=1.
export default function Front() {
  const router = useRouter(); const [show, setShow] = useState(false);
  useEffect(() => { (async () => {
    const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
    if (!data.session) router.replace("/welcome"); else if (new URLSearchParams(window.location.search).get("all") === "1") setShow(true); else router.replace(await placeAfterLogin());
  })(); }, [router]);
  return show ? <Projects /> : <div className="center muted" role="status"><span><span className="spin" aria-hidden="true" />Loading…</span></div>;
}
function Projects() {
  const [sites, setSites] = useState<any[]>([]); const [gsc, setGsc] = useState<any[]>([]); const [kws, setKws] = useState<any[]>([]); const [rk, setRk] = useState<any[]>([]);
  const [audits, setAudits] = useState<any[]>([]); const [props, setProps] = useState<any[]>([]); const [posts, setPosts] = useState<any[]>([]);
  const [dev, setDev] = useState<"desktop" | "mobile">("desktop"); const [msg, setMsg] = useState(""); const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const s = await supabase.from("sites").select("*").order("id"); setSites((s.data || []).filter((x: any) => x.active !== false));
      const since = d10(Date.now() - 60 * DAY), since2 = d10(Date.now() - 24 * DAY);
      const [g, k, r, a, p, c] = await Promise.all([
        fetchAll((f, t) => supabase.from("gsc_by_day").select("site_id,date,device,clicks,impressions,position").gte("date", since).range(f, t)),
        supabase.from("tracked_keywords").select("site_id,keyword,active"),
        fetchAll((f, t) => supabase.from("rank_daily").select("site_id,keyword,day,device,position").gte("day", since2).range(f, t)),
        fetchAll((f, t) => supabase.from("page_audits").select("site_id,page,h1,images_no_alt,risky_claims,schema_issues,audited_at").order("audited_at", { ascending: false }).range(f, t)),
        fetchAll((f, t) => supabase.from("proposals").select("site_id,status").range(f, t)),
        fetchAll((f, t) => supabase.from("content_posts").select("site_id,status").range(f, t))]);
      setGsc(g); setKws((k.data || []).filter((x: any) => x.active !== false)); setRk(r); setAudits(a); setProps(p); setPosts(c); setLoading(false);
    })();
  }, []);

  const cards = useMemo(() => sites.map(site => {
    const id = site.id, now = Date.now(), c1 = d10(now - 28 * DAY), c0 = d10(now - 56 * DAY);
    const g = gsc.filter(r => r.site_id === id), cur = g.filter(r => r.date >= c1), prev = g.filter(r => r.date >= c0 && r.date < c1);
    const byDay = (key: string) => { const m: Record<string, number> = {}; cur.forEach(r => { m[r.date] = (m[r.date] || 0) + (+r[key] || 0); }); return Object.keys(m).sort().map(d => ({ v: m[d] })); };
    const D = dev.toUpperCase();
    const pos = wpos(cur.filter(r => r.device === D)), posPrev = wpos(prev.filter(r => r.device === D));
    // tracked keywords: last 3 days vs the 7 days before, by position bucket
    const ks = kws.filter(k => k.site_id === id).map(k => k.keyword); const rows = rk.filter(r => r.site_id === id && r.device === dev);
    const last = d10(now - 3 * DAY), mid = d10(now - 10 * DAY); const counts = [0, 0, 0, 0], before = [0, 0, 0, 0]; let tracked = 0;
    ks.forEach(k => {
      const r = rows.filter(x => x.keyword === k && x.position != null);
      const a = avg(r.filter(x => x.day >= last).map(x => +x.position)) ?? avg(r.sort((x, y) => y.day.localeCompare(x.day)).slice(0, 3).map(x => +x.position));
      const b = avg(r.filter(x => x.day < last && x.day >= mid).map(x => +x.position));
      if (a != null) { counts[bucket(a)]++; tracked++; } if (b != null) before[bucket(b)]++;
    });
    // health: share of audited pages with no issue
    const seen = new Set<string>(); const pages: any[] = [];
    audits.filter(a => a.site_id === id).forEach(a => { if (!seen.has(a.page)) { seen.add(a.page); pages.push(a); } });
    const issue = (a: any) => a.h1 !== 1 || (a.images_no_alt || 0) > 0 || (a.risky_claims || []).length > 0 || (a.schema_issues || []).length > 0;
    const bad = pages.filter(issue).length, health = pages.length ? Math.round(100 * (pages.length - bad) / pages.length) : null;
    const pr = props.filter(p => p.site_id === id), cnt = (s: string) => pr.filter(p => p.status === s).length;
    const po = posts.filter(p => p.site_id === id);
    return { site, clicks: sum(cur, "clicks"), clicksP: sum(prev, "clicks"), impr: sum(cur, "impressions"), imprP: sum(prev, "impressions"), cs: byDay("clicks"), is: byDay("impressions"),
      pos, posPrev, counts, before, tracked, ntracked: ks.length, health, pages: pages.length, noAlt: pages.filter(a => (a.images_no_alt || 0) > 0).length, badH1: pages.filter(a => a.h1 !== 1).length,
      risky: pages.filter(a => (a.risky_claims || []).length).length, pending: cnt("pending"), approved: cnt("approved"), applied: cnt("applied"), failed: cnt("failed"),
      published: po.filter(p => p.status === "published").length, drafts: po.filter(p => p.status === "draft").length };
  }), [sites, gsc, kws, rk, audits, props, posts, dev]);

  const [confirm, dialog] = useConfirm(); const [msgKind, setMsgKind] = useState<"info" | "ok" | "bad">("info");
  async function setMode(site: any, mode: string) {
    if (mode === "live" && !(await confirm({ title: "Let the agent change your site?", yes: "Yes, turn it on", body: <>With this on, approved fixes and new page titles and descriptions are put on <b>{site.domain}</b>, one page a day. You can switch back at any time.</> }))) return;
    const { error } = await supabase.from("sites").update({ mode }).eq("id", site.id);
    if (error) { setMsgKind("bad"); setMsg("The setting could not be saved. Nothing was changed. Please try again in a minute."); }
    else { setSites(sites.map(s => (s.id === site.id ? { ...s, mode } : s))); setMsgKind("ok"); setMsg(mode === "live" ? "Saved. Approved fixes will now go onto the site." : mode === "paused" ? "Saved. The agent will not touch this site until you turn it back on." : "Saved. The agent will only prepare changes. Nothing goes on the site."); }
  }
  async function run(cmd: string, id?: string) { setMsgKind("info"); setMsg("Starting…"); const r = await runAgent(cmd, undefined, id); setMsgKind(r.ok ? "ok" : "bad"); setMsg(r.ok ? "Started. The checks take a few minutes. Refresh this page later to see new numbers." : plainRun(r.message)); }
  const f1 = (x: number | null) => (x == null ? "–" : x.toFixed(1));
  const hcol = (h: number | null) => (h == null ? "var(--mut)" : h >= 90 ? "var(--ok)" : h >= 70 ? "var(--warn)" : "var(--bad)");
  const MODE: Record<string, string> = { "dry-run": "Preview only (nothing changes on the site)", live: "On (approved changes go on the site)", paused: "Paused" };

  return (<Shell>
    {dialog}
    <div className="pagehead"><h1>Your websites</h1><span className="muted small">Last 28 days</span><span className="sp" />
      <select value={dev} onChange={e => setDev(e.target.value as any)} aria-label="Device for position"><option value="desktop">Position on computers</option><option value="mobile">Position on phones</option></select>
      <button onClick={() => run("daily")}>Check all sites now</button><Link href="/sites"><button className="ok">Add a website</button></Link></div>
    <p className="lede">Pick a website to work on. Everything else in the dashboard then shows that website.</p>
    {msg && <Notice kind={msgKind}>{msg}</Notice>}
    {loading && <Skeleton rows={2} h={220} />}
    {cards.map(c => (<div key={c.site.id} className="panel" style={{ marginBottom: 14 }}>
      <div className="row" style={{ marginBottom: 12 }}>
        <div aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 10, background: "var(--acc)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontFamily: "var(--serif)", fontSize: 20 }}>{c.site.domain[0].toUpperCase()}</div>
        <div style={{ flex: 1, minWidth: 180 }}><b style={{ fontSize: 18, wordBreak: "break-all" }}>{c.site.domain}</b> <span className="badge">{c.site.type === "static" ? "HTML site" : "WordPress"}</span><div className="muted small">{c.site.gsc_property}</div></div>
        <div className="btnrow">
          <Link href="/home" onClick={() => setCurrentSite(c.site.id, c.site.domain)}><button className="primary">Work on this website</button></Link>
          <button onClick={() => { setCurrentSite(c.site.id, c.site.domain); run("daily", c.site.id); }}>Check now</button>
          <Link href={`/site?site=${c.site.id}`}><button>Details</button></Link></div></div>
      <label className="small" style={{ display: "grid", gap: 4, maxWidth: 420, marginBottom: 14 }}>Should the agent change this site?
        <select value={c.site.mode} onChange={e => setMode(c.site, e.target.value)}>{Object.keys(MODE).map(m => <option key={m} value={m}>{MODE[m]}</option>)}{!MODE[c.site.mode] && <option value={c.site.mode}>{c.site.mode}</option>}</select></label>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 20 }}>
        <div><div className="muted small">Site health</div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", border: `4px solid ${hcol(c.health)}`, display: "grid", placeItems: "center", fontWeight: 700, fontSize: 18 }}>{c.health ?? "–"}</div>
            <div className="small muted">{c.pages ? <>{c.pages} pages checked<br />{c.noAlt} missing picture text<br />{c.badH1} heading {c.badH1 === 1 ? "problem" : "problems"}{c.risky ? <><br />{c.risky} risky {c.risky === 1 ? "claim" : "claims"}</> : null}</> : <a href="#" onClick={e => { e.preventDefault(); run("audit-all", c.site.id); }}>Check this site now</a>}</div></div></div>
        <div><div className="muted small">Visits from Google</div><div style={{ fontSize: 26, fontWeight: 700 }}>{c.clicks.toLocaleString()}<Delta v={pct(c.clicks, c.clicksP)} /></div><Spark data={c.cs} color="#005f8a" /></div>
        <div><div className="muted small">Times shown on Google</div><div style={{ fontSize: 26, fontWeight: 700 }}>{c.impr.toLocaleString()}<Delta v={pct(c.impr, c.imprP)} /></div><Spark data={c.is} color="#a869b5" /></div>
        <div><div className="muted small">Average position on Google</div><div style={{ fontSize: 26, fontWeight: 700 }}>{f1(c.pos)}<Delta v={c.pos && c.posPrev ? pct(c.pos, c.posPrev) : null} inv /></div>
          <div className="small muted" style={{ marginTop: 6 }}>A lower number is better.<br />From Google Search Console.</div></div>
        <div><div className="muted small">Search words we follow: <b style={{ color: "var(--ink)" }}>{c.tracked}</b>{c.ntracked > c.tracked ? ` of ${c.ntracked}` : ""}</div>
          <table style={{ marginTop: 4 }}><tbody>{BUCKETS.map((b, i) => { const d = c.counts[i] - c.before[i]; return (<tr key={b}><td className="small" style={{ padding: "2px 6px" }}>{b}</td><td className="small" style={{ padding: "2px 6px", fontWeight: 700 }}>{c.counts[i]}</td>
            <td className="small" style={{ padding: "2px 6px", color: d === 0 ? "var(--mut)" : (i < 2 ? d > 0 : d < 0) ? "var(--ok)" : "var(--bad)" }}>{d === 0 ? "no change" : (d > 0 ? "▲ " : "▼ ") + Math.abs(d)}</td></tr>); })}</tbody></table>
          {!c.ntracked && <Link href="/tracking" className="small">Add search words</Link>}</div>
        <div><div className="muted small">Posts</div>
          <div className="small" style={{ marginTop: 4 }}>{c.published} live on your site{c.drafts ? <><br />{c.drafts} written, waiting to be read</> : null}<br /><br /><Link href="/proposals"><b>{c.pending}</b> site {c.pending === 1 ? "fix" : "fixes"} waiting for your OK</Link><br /><span className="muted">{c.applied} done · {c.failed} did not finish</span></div></div>
      </div>
      <Next>"Work on this website" opens its posts. Your choice is remembered on every page.</Next></div>))}
    {!loading && !sites.length && <Empty title="No websites yet" text="Add your first website to get started."><Link href="/sites"><button className="pri">Add a website</button></Link></Empty>}
  </Shell>);
}
