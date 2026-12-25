"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import ReportSheet from "@/components/ReportSheet";
import { Empty, Notice, Skeleton, useActions } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";
import { plainDb, rawDb } from "@/lib/plainDb";
import { istDay } from "@/lib/dates";
import { NEEDS_41, lacks41 } from "@/lib/brand";
import { Brand, DEFAULT, Report, cleanBrand, contrast, lastMonths, monthName, okColor } from "@/lib/clientReport";

type Share = { id: number; month: string; created_at: string; expires_at: string; revoked_at: string | null };
const date = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
async function server(method: string, body: any) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch("/api/report-share", { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({}));
  return { ok: r.ok, j, error: j.error || `The server did not answer (code ${r.status}). Please try again.` };
}
export default function ClientReport() {
  const months = lastMonths(istDay(new Date())); const [sites, setSites] = useState<any[] | null>(null); const [site, setSite] = useState(""); const [month, setMonth] = useState(months[1]);
  const [r, setR] = useState<Report | null>(null); const [err, setErr] = useState<any>(null); const [shares, setShares] = useState<Share[]>([]); const [b, setB] = useState<Brand>({}); const [days, setDays] = useState(30); const [link, setLink] = useState(""); const want = useRef("");
  useEffect(() => { supabase.from("sites").select("id,domain,active").order("id").then(({ data, error }) => { if (error) setErr(error); const s = (data || []).filter((x: any) => x.active !== false); setSites(s); if (s.length) setSite(pickSite(s)); }); }, []);
  const load = useCallback(async () => {
    if (!site) return; const key = want.current = site + month;
    const [a, s] = await Promise.all([supabase.rpc("client_report", { p_site: site, p_month: month + "-01" }), supabase.from("report_shares").select("id,month,created_at,expires_at,revoked_at").eq("site_id", site).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("id", { ascending: false }).limit(50)]);
    if (want.current !== key) return; setErr(a.error || null); setShares((s.data || []) as Share[]); const d = (a.data as Report) || null; setR(d); if (d) setB(x => (Object.keys(x).length ? x : { ...d.brand }));
  }, [site, month]);
  useEffect(() => { setR(null); setLink(""); load(); }, [load]); useEffect(() => { setB({}); }, [site]);
  const { busy, act, bar } = useActions(load); const f = (k: keyof Brand) => ({ value: b[k] || "", onChange: (e: any) => setB({ ...b, [k]: e.target.value }) });

  const saveBrand = () => act("brand", async () => {
    const logo = (b.logo_url || "").trim(); if (logo && !/^https:\/\/\S+$/.test(logo)) return { ok: false, kind: "bad", message: "The logo address must start with https://" };
    if (okColor(b.color) && contrast(b.color!) < 3) return { ok: false, kind: "bad", message: "This colour is too light to see on white paper. Choose a darker one." };
    const report_brand = { agency: (b.agency || "").trim().slice(0, 80), logo_url: logo.slice(0, 500), color: okColor(b.color) ? b.color : "", contact: (b.contact || "").trim().slice(0, 200) };
    const { error } = await supabase.from("site_settings_owner").upsert({ site_id: site, report_brand }, { onConflict: "site_id" });
    return error ? { ok: false, kind: "bad", message: plainDb(error), raw: rawDb(error) } : { ok: true, kind: "ok", message: "Saved. The report below shows it now." };
  });
  const share = () => act("share", async () => { const x = await server("POST", { site, month, days }); if (!x.ok) return { ok: false, kind: "bad", message: x.error }; setLink(`${window.location.origin}/r/${x.j.token}`); return { ok: true, kind: "ok", message: "The link is ready. Copy it now: it is shown only once." }; });
  const stop = (id: number) => act("stop" + id, async () => { const x = await server("DELETE", { site, id }); return x.ok ? { ok: true, kind: "ok", message: "The link no longer works." } : { ok: false, kind: "bad", message: x.error }; });
  const print = () => { const old = document.title; document.title = `${cleanBrand(r?.brand).agency || r?.site.domain}: ${monthName(month)}`; window.print(); document.title = old; };

  return (<Shell>
    <div className="noprint">
      <div className="pagehead"><h1>Client report</h1><span className="sp" />{(sites?.length || 0) > 1 && <SiteSelect sites={sites!} value={site} onChange={setSite} />}
        <select aria-label="Month" value={month} onChange={e => setMonth(e.target.value)}>{months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}</select><button className="pri" disabled={!r} onClick={print}>Print or save as PDF</button></div>
      <p className="lede">One month of work and results on paper, under your agency’s name.</p>
      {r && <section className="panel" style={{ marginBottom: 16, maxWidth: 794 }}>
        <details className="fold"><summary><b>Your name and logo</b> <span className="muted small">{cleanBrand(r.brand).agency || "Not set yet"}</span></summary>
          <div className="fields" style={{ margin: "12px 0" }}><label>Agency name<input maxLength={80} {...f("agency")} /></label><label>Logo address<input type="url" placeholder="https://…/logo.png" {...f("logo_url")} /></label>
            <label>Colour<input type="color" value={okColor(b.color) ? b.color : DEFAULT} onChange={e => setB({ ...b, color: e.target.value })} style={{ width: 72, padding: 4 }} /></label><label>Contact line<input maxLength={200} placeholder="Email or phone" {...f("contact")} /></label></div>
          <button disabled={!!busy} onClick={saveBrand}>{busy === "brand" ? "Saving…" : "Save"}</button></details>
        <details className="fold" style={{ marginTop: 10 }}><summary><b>Share as a private link</b> <span className="muted small">{shares.length ? `${shares.length} ${shares.length === 1 ? "link works" : "links work"} now` : "No links yet"}</span></summary>
          <p className="small muted">Anyone with the link can read this one report. Nothing else, and no sign-in is needed.</p>
          <div className="btnrow"><select aria-label="How long the link works" value={days} onChange={e => setDays(+e.target.value)}><option value={7}>Works for 7 days</option><option value={30}>Works for 30 days</option><option value={90}>Works for 90 days</option><option value={365}>Works for one year</option></select><button disabled={!!busy} onClick={share}>{busy === "share" ? "Making the link…" : `Make a link for ${monthName(month)}`}</button></div>
          {link && <div className="btnrow" style={{ marginTop: 12 }}><input readOnly aria-label="The link" value={link} onFocus={e => e.target.select()} style={{ flex: "1 1 260px" }} /><button onClick={() => act("copy", async () => { try { await navigator.clipboard.writeText(link); return { ok: true, kind: "ok", message: "Link copied." }; } catch { return { ok: false, kind: "bad", message: "Copying was blocked. Select the link and copy it yourself." }; } })}>Copy</button></div>}
          {shares.length > 0 && <ul className="list">{shares.map(x => <li key={x.id} className="item"><span className="txt">{monthName(x.month)} <span className="muted small">made on {date(x.created_at)}, works until {date(x.expires_at)}</span></span><button disabled={!!busy} onClick={() => stop(x.id)}>Stop this link</button></li>)}</ul>}</details>
      </section>}
    </div>
    {err ? <Notice kind="bad" raw={rawDb(err)} action={{ label: "Try again", onClick: load }}>{lacks41(err) ? NEEDS_41 : plainDb(err, "The report could not be loaded. Please try again in a minute.")}</Notice>
      : sites && !sites.length ? <Empty title="No websites yet" text="Connect a website first. Its report appears here."><Link href="/sites/new"><button className="pri">Connect a website</button></Link></Empty>
      : r ? <ReportSheet r={r} /> : <Skeleton rows={2} h={260} />}
    {bar}
  </Shell>);
}
