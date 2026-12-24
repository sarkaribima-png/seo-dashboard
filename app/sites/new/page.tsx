"use client";
import { useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";

type Step = { name: string; ok: boolean; detail: string };
type Result = { ok: boolean; summary: string; fix: string; steps: Step[]; verified?: string };
const TYPES = [
  { v: "wordpress", t: "WordPress", d: "A WordPress site. You need an Application Password (not your normal password)." },
  { v: "html", t: "Plain HTML site", d: "Pages are .html files. You need the FTP login from your host." },
  { v: "php", t: "PHP site", d: "Pages are .php files built from shared parts. You need the FTP login from your host." },
] as const;

async function token() { const { data } = await supabase.auth.getSession(); return data.session?.access_token || ""; }

export default function NewSite() {
  const [step, setStep] = useState(1);
  const [type, setType] = useState<"wordpress" | "html" | "php">("wordpress");
  const [domain, setDomain] = useState(""); const [niche, setNiche] = useState("medical"); const [reviewer, setReviewer] = useState("");
  const [wpUser, setWpUser] = useState(""); const [wpPw, setWpPw] = useState("");
  const [proto, setProto] = useState("ftp"); const [host, setHost] = useState(""); const [fu, setFu] = useState(""); const [fp, setFp] = useState(""); const [port, setPort] = useState("");
  const [root, setRoot] = useState("public_html"); const [blog, setBlog] = useState("blog"); const [tpl, setTpl] = useState("");
  const [ppd, setPpd] = useState(1); const [auto, setAuto] = useState(true);
  const [busy, setBusy] = useState(false); const [res, setRes] = useState<Result | null>(null); const [err, setErr] = useState(""); const [done, setDone] = useState<any>(null);
  const isWp = type === "wordpress";
  const cleanDomain = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");

  const payload = () => ({ type, domain: cleanDomain, base: "https://" + cleanDomain, niche, reviewer, posts_per_day: ppd, autopilot: auto,
    wp_user: wpUser, wp_app_password: wpPw, ftp_protocol: proto, ftp_host: host, ftp_user: fu, ftp_password: fp, ftp_port: port ? Number(port) : undefined,
    ftp_root: root, blog_path: blog, template_url: tpl });

  function next() {
    setErr("");
    if (step === 1 && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleanDomain)) return setErr("Enter the domain, for example drashishkhareplasticsurgeon.com");
    if (step === 2 && isWp && (!wpUser.trim() || !wpPw.trim())) return setErr("Enter the WordPress user name and the Application Password.");
    if (step === 2 && !isWp && (!host.trim() || !fu.trim() || !fp)) return setErr("Enter the server name, user name and password.");
    setStep(step + 1);
  }
  async function test() {
    setBusy(true); setErr(""); setRes(null);
    try {
      const r = await fetch("/api/sites/test-connection", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify({ cfg: payload() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(j.error || "The check could not run. Try again."); else setRes(j);
    } catch { setErr("The check could not run. Check your internet and try again."); }
    setBusy(false);
  }
  async function save(anyway: boolean) {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/sites/create", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify({ ...payload(), save_anyway: anyway }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || "Could not add the site."); if (j.steps) setRes({ ok: false, summary: j.error, fix: j.fix || "", steps: j.steps }); }
      else { setDone(j); setWpPw(""); setFp(""); }   // forget the passwords as soon as they are saved
    } catch { setErr("Could not add the site. Try again."); }
    setBusy(false);
  }

  if (done) return (<Shell><h1>Site added</h1>
    <div className="card" style={{ borderColor: "var(--ok)" }}>
      <p><b>{done.domain}</b> is added. {done.connection}</p>
      {done.verified === "partial" && <p className="small muted">The login on secure connections is checked the first time the agent works on this site.</p>}
      <p className="small">One step is left that only you can do, because it needs your Google login:</p>
      <ol className="small">{(done.next || []).map((n: string, i: number) => <li key={i}>{n}</li>)}</ol>
      <p className="row"><Link href="/sites"><button className="pri">Go to Sites</button></Link></p>
    </div></Shell>);

  return (<Shell>
    <h1>Add a site</h1>
    <p className="muted small">Step {step} of 4. Your passwords are stored encrypted and are never shown again.</p>
    {err && <p className="small" style={{ color: "var(--bad)" }}>{err}</p>}

    {step === 1 && <div className="card" style={{ display: "grid", gap: 10 }}>
      <b>What kind of website is it?</b>
      {TYPES.map(o => (<label key={o.v} className="small" style={{ display: "block" }}><input type="radio" name="type" checked={type === o.v} onChange={() => setType(o.v)} /> <b>{o.t}</b> <span className="muted">{o.d}</span></label>))}
      <input placeholder="Domain, e.g. drashishkhareplasticsurgeon.com" value={domain} onChange={e => setDomain(e.target.value)} />
      <div className="row" style={{ marginBottom: 0 }}>
        <select value={niche} onChange={e => setNiche(e.target.value)}><option value="medical">Medical / clinic</option><option value="general">Other business</option></select>
        <input style={{ flex: 1, minWidth: 220 }} placeholder="Medical reviewer name (optional)" value={reviewer} onChange={e => setReviewer(e.target.value)} />
      </div>
      {niche === "medical" && <p className="small muted">You read and approve every post before it goes live. The page names the doctor as reviewer only when you confirm that the doctor read it.</p>}
    </div>}

    {step === 2 && isWp && <div className="card" style={{ display: "grid", gap: 10 }}>
      <b>WordPress login</b>
      <p className="small muted">In WordPress open Users, then your profile, then Application Passwords. Type a name such as “SEO Agent”, press Add, and copy the password it shows. Also install the SEO Agent Bridge plugin on the site.</p>
      <input placeholder="WordPress user name" autoComplete="off" value={wpUser} onChange={e => setWpUser(e.target.value)} />
      <input type="password" placeholder="Application Password" autoComplete="new-password" value={wpPw} onChange={e => setWpPw(e.target.value)} />
    </div>}

    {step === 2 && !isWp && <div className="card" style={{ display: "grid", gap: 10 }}>
      <b>FTP login</b>
      <p className="small muted">Find these in your hosting control panel under “FTP accounts”. If your host offers a login limited to this website’s folder, use that one.</p>
      <div className="row" style={{ marginBottom: 0 }}>
        <select value={proto} onChange={e => setProto(e.target.value)}><option value="ftp">FTP</option><option value="ftps">FTPS (secure FTP)</option><option value="sftp">SFTP</option></select>
        <input style={{ flex: 1, minWidth: 200 }} placeholder="Server name, e.g. ftp.example.com" value={host} onChange={e => setHost(e.target.value)} />
        <input style={{ width: 90 }} placeholder="Port" value={port} onChange={e => setPort(e.target.value.replace(/\D/g, ""))} />
      </div>
      <input placeholder="FTP user name" autoComplete="off" value={fu} onChange={e => setFu(e.target.value)} />
      <input type="password" placeholder="FTP password" autoComplete="new-password" value={fp} onChange={e => setFp(e.target.value)} />
    </div>}

    {step === 3 && <div className="card" style={{ display: "grid", gap: 10 }}>
      <b>How should new posts be published?</b>
      {!isWp && <>
        <div className="row" style={{ marginBottom: 0 }}>
          <label className="small">Website folder <input value={root} onChange={e => setRoot(e.target.value)} title="Often public_html, www or htdocs" /></label>
          <label className="small">Blog folder <input value={blog} onChange={e => setBlog(e.target.value)} /></label>
        </div>
        <input placeholder="Template page address: an existing page whose look new posts should copy (optional)" value={tpl} onChange={e => setTpl(e.target.value)} />
        <p className="small muted">The blog list page should contain the comment <code>&lt;!--SAB-POSTS--&gt;</code> where the list of posts starts, and the site needs a sitemap.xml.</p></>}
      <div className="row" style={{ marginBottom: 0 }}>
        <label className="small">Posts per day <select value={ppd} onChange={e => setPpd(+e.target.value)}>{[0, 1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
        <label className="small"><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} /> Let the agent pick topics and write drafts every day{niche === "medical" || reviewer.trim() ? " (you still approve each post)" : ""}</label>
      </div>
    </div>}

    {step === 4 && <div className="card" style={{ display: "grid", gap: 10 }}>
      <b>Check the connection</b>
      <p className="small muted">{cleanDomain} · {TYPES.find(t => t.v === type)!.t}. Nothing is saved until you press “Add site”.</p>
      <div className="row" style={{ marginBottom: 0 }}><button onClick={test} disabled={busy}>{busy ? "Checking…" : "Test connection"}</button></div>
      {res && <div className="small" style={{ borderLeft: `4px solid ${res.ok ? "var(--ok)" : "var(--bad)"}`, paddingLeft: 10 }}>
        <b>{res.summary}</b>
        <ul style={{ margin: "6px 0" }}>{res.steps.map((s, i) => <li key={i}>{s.ok ? "✓" : "✗"} {s.name}: {s.detail}</li>)}</ul>
        {res.fix && <div><b>What to do:</b> {res.fix}</div>}
      </div>}
      <div className="row" style={{ marginBottom: 0 }}>
        <button className="ok" disabled={busy || !res?.ok} onClick={() => save(false)}>Add site</button>
        {res && !res.ok && <button disabled={busy} onClick={() => confirm("The check did not pass. Save anyway? The agent will not be able to work on this site until the login is fixed.") && save(true)}>Save anyway</button>}
      </div>
    </div>}

    <div className="row" style={{ marginTop: 12 }}>
      {step > 1 && <button onClick={() => { setStep(step - 1); setErr(""); }} disabled={busy}>Back</button>}
      {step < 4 && <button className="pri" onClick={next}>Next</button>}
      <Link href="/sites" className="small">Cancel</Link>
    </div>
  </Shell>);
}
