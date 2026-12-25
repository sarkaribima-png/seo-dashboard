"use client";
import { useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import CmsFields, { CmsForm, EMPTY_CMS, cmsPayload } from "@/components/CmsFields";
import CheckResult, { Check as Result } from "@/components/CheckResult";
import css from "@/components/connect.module.css";
import { Notice } from "@/components/ui";
import { callApi } from "@/lib/callApi";
type Kind = "wordpress" | "shopify" | "ghost" | "webflow" | "html" | "php" | "webhook";
const TYPES: { v: Kind; t: string; d: string }[] = [
  { v: "wordpress", t: "WordPress", d: "You need an Application Password (not your normal password)." },
  { v: "shopify", t: "Shopify", d: "Posts go to the blog of your shop. You need an app of your own or an Admin API token." },
  { v: "ghost", t: "Ghost", d: "You need the Admin API key of a custom integration." },
  { v: "webflow", t: "Webflow", d: "Posts go into a CMS collection. You need an API token of the site." },
  { v: "html", t: "Plain HTML site", d: "Pages are .html files. You need the FTP login from your host." },
  { v: "php", t: "PHP site", d: "Pages are .php files built from shared parts. You need the FTP login from your host." },
  { v: "webhook", t: "Other platform (webhook)", d: "Wix, Squarespace, Framer or your own code, through Zapier, Make or a webhook." },
];

export default function NewSite() {
  const [step, setStep] = useState(1);
  const [type, setType] = useState<Kind>("wordpress");
  const [domain, setDomain] = useState(""); const [niche, setNiche] = useState("general"); const [reviewer, setReviewer] = useState("");
  const [wpUser, setWpUser] = useState(""); const [wpPw, setWpPw] = useState("");
  const [proto, setProto] = useState("ftp"); const [host, setHost] = useState(""); const [fu, setFu] = useState(""); const [fp, setFp] = useState(""); const [port, setPort] = useState("");
  const [root, setRoot] = useState("public_html"); const [blog, setBlog] = useState("blog"); const [tpl, setTpl] = useState("");
  const [ppd, setPpd] = useState(1); const [auto, setAuto] = useState(true);
  const [busy, setBusy] = useState(false); const [res, setRes] = useState<Result | null>(null); const [err, setErr] = useState(""); const [done, setDone] = useState<any>(null);
  const [cms, setCms] = useState<CmsForm>(EMPTY_CMS);
  const isWp = type === "wordpress", isCms = ["shopify", "ghost", "webflow", "webhook"].includes(type), isFtp = !isWp && !isCms;
  const cleanDomain = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");

  const payload = () => ({ type: isCms ? "cms" : type, ...(isCms ? cmsPayload(type, cms) : {}), domain: cleanDomain, base: "https://" + cleanDomain, niche, reviewer: niche === "medical" ? reviewer : "", posts_per_day: ppd, autopilot: auto,
    wp_user: wpUser, wp_app_password: wpPw, ftp_protocol: proto, ftp_host: host, ftp_user: fu, ftp_password: fp, ftp_port: port ? Number(port) : undefined,
    ftp_root: root, blog_path: blog, template_url: tpl });

  function next() {
    setErr("");
    if (step === 1 && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleanDomain)) return setErr("Enter the domain, for example example.com");
    if (step === 2 && isWp && (!wpUser.trim() || !wpPw.trim())) return setErr("Enter the WordPress user name and the Application Password.");
    if (step === 2 && isCms && type !== "webhook" && !cms.key.trim()) return setErr("Enter the key first. The steps above show where to find it.");
    if (step === 2 && type === "shopify" && !cms.shop.trim()) return setErr("Enter the Shopify address that ends in .myshopify.com.");
    if (step === 2 && type === "webflow" && !cms.collection_id) return setErr("Press “Show my sites and collections” and choose the collection for new posts.");
    if (step === 2 && type === "webhook" && (!cms.url.trim() || !cms.secret.trim())) return setErr("Enter the webhook address and make a signing key.");
    if (step === 2 && isFtp && (!host.trim() || !fu.trim() || !fp)) return setErr("Enter the server name, user name and password.");
    setRes(null); setStep(step + 1);
  }
  async function test() {
    setBusy(true); setErr(""); setRes(null);
    const r = await callApi("/api/sites/test-connection", { cfg: payload() }); if (r.ok) setRes(r.data); else setErr(r.error);
    setBusy(false);
  }
  async function save(anyway: boolean) {
    setBusy(true); setErr("");
    const r = await callApi("/api/sites/create", { ...payload(), save_anyway: anyway });
    if (!r.ok) { setErr(r.error); if (r.data.steps) setRes({ ok: false, summary: r.error, fix: r.data.fix || "", steps: r.data.steps }); }
    else { setDone(r.data); setWpPw(""); setFp(""); setCms(EMPTY_CMS); }   // forget the passwords as soon as they are saved
    setBusy(false);
  }

  if (done) return (<Shell><div className="pagehead"><h1>Website added</h1></div>
    <div className="panel">
      <p><b>{done.domain}</b> is added. {done.connection}</p>
      {done.verified === "partial" && <p className="small muted">{isCms ? "Whether new posts may be written is only seen when the first post you approve is sent." : "The login on secure connections is checked the first time the agent works on this site."}</p>}
      <p className="small">One step is left that only you can do, because it needs your Google login:</p>
      <ol className="small">{(done.next || []).map((n: string, i: number) => <li key={i}>{n}</li>)}</ol>
      <p className="row"><Link href="/home"><button className="pri">Go to My posts</button></Link><Link href="/connections">Change the login later under Connections</Link></p>
    </div></Shell>);

  return (<Shell>
    <div className="pagehead"><h1>Add a website</h1></div>
    <p className="lede">Step {step} of 4. Passwords and keys are stored encrypted and are never shown again.</p>
    {err && !res && <Notice kind="bad">{err}</Notice>}

    {step === 1 && <div className="panel" style={{ display: "grid", gap: 10 }}>
      <h2 style={{ margin: 0 }}>What kind of website is it?</h2>
      <div className={css.form}>{TYPES.map(o => (<label key={o.v} className={css.pick}><input type="radio" name="type" checked={type === o.v} onChange={() => { setType(o.v); setCms(EMPTY_CMS); setRes(null); }} /><span>{o.t}<small>{o.d}</small></span></label>))}
        <label>Your domain<input placeholder="example.com" value={domain} onChange={e => setDomain(e.target.value)} autoCapitalize="none" /></label>
        <label>Kind of business<select value={niche} onChange={e => setNiche(e.target.value)}><option value="general">Any business</option><option value="medical">Medical / clinic (stricter wording checks)</option></select></label>
        {niche === "medical" && <><label>Medical reviewer name (optional)<input placeholder="Dr. Jane Doe" value={reviewer} onChange={e => setReviewer(e.target.value)} /></label>
          <p className="small muted" style={{ margin: 0 }}>The page names the doctor as reviewer only when you confirm that the doctor read the post.</p></>}
        <p className="small muted" style={{ margin: 0 }}>You read and approve every post before it goes live.</p></div>
    </div>}

    {step === 2 && isCms && <div className="panel" style={{ display: "grid", gap: 10 }}><h2 style={{ margin: 0 }}>Connect {TYPES.find(t => t.v === type)!.t}</h2><CmsFields platform={type} v={cms} set={v => { setCms(v); setRes(null); }} domain={cleanDomain} /></div>}

    {step === 2 && isWp && <div className="panel" style={{ display: "grid", gap: 10 }}>
      <h2 style={{ margin: 0 }}>WordPress login</h2>
      <p className="small muted">In WordPress open Users, then your profile, then Application Passwords. Type a name such as “SEO Agent”, press Add, and copy the password it shows. Also install the SEO Agent Bridge plugin on the site.</p>
      <input placeholder="WordPress user name" autoComplete="off" value={wpUser} onChange={e => setWpUser(e.target.value)} />
      <input type="password" placeholder="Application Password" autoComplete="new-password" value={wpPw} onChange={e => setWpPw(e.target.value)} />
    </div>}

    {step === 2 && isFtp && <div className="panel" style={{ display: "grid", gap: 10 }}>
      <h2 style={{ margin: 0 }}>FTP login</h2>
      <p className="small muted">Find these in your hosting control panel under “FTP accounts”. If your host offers a login limited to this website’s folder, use that one.</p>
      <div className="row" style={{ marginBottom: 0 }}>
        <select value={proto} onChange={e => setProto(e.target.value)}><option value="ftp">FTP</option><option value="ftps">FTPS (secure FTP)</option><option value="sftp">SFTP</option></select>
        <input style={{ flex: 1, minWidth: 200 }} placeholder="Server name, e.g. ftp.example.com" value={host} onChange={e => setHost(e.target.value)} />
        <input style={{ width: 90 }} placeholder="Port" value={port} onChange={e => setPort(e.target.value.replace(/\D/g, ""))} />
      </div>
      <input placeholder="FTP user name" autoComplete="off" value={fu} onChange={e => setFu(e.target.value)} />
      <input type="password" placeholder="FTP password" autoComplete="new-password" value={fp} onChange={e => setFp(e.target.value)} />
    </div>}

    {step === 3 && <div className="panel" style={{ display: "grid", gap: 10 }}>
      <h2 style={{ margin: 0 }}>How should new posts be published?</h2>
      {isFtp && <>
        <div className="row" style={{ marginBottom: 0 }}>
          <label className="small">Website folder <input value={root} onChange={e => setRoot(e.target.value)} title="Often public_html, www or htdocs" /></label>
          <label className="small">Blog folder <input value={blog} onChange={e => setBlog(e.target.value)} /></label>
        </div>
        <input placeholder="Template page address: an existing page whose look new posts should copy (optional)" value={tpl} onChange={e => setTpl(e.target.value)} />
        <p className="small muted">The blog list page should contain the comment <code>&lt;!--SAB-POSTS--&gt;</code> where the list of posts starts, and the site needs a sitemap.xml.</p></>}
      <div className="row" style={{ marginBottom: 0 }}>
        <label className="small">Posts per day <select value={ppd} onChange={e => setPpd(+e.target.value)}>{[0, 1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
        <label className="small"><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} /> Let the agent pick topics and write drafts every day (you still approve each post)</label>
      </div>
    </div>}

    {step === 4 && <div className="panel" style={{ display: "grid", gap: 10 }}>
      <h2 style={{ margin: 0 }}>Check the connection</h2>
      <p className="small muted">{cleanDomain} · {TYPES.find(t => t.v === type)!.t}. Nothing is saved until you press “Add site”.</p>
      <div className="row" style={{ marginBottom: 0 }}><button onClick={test} disabled={busy}>{busy ? "Checking…" : "Test connection"}</button></div>
      <CheckResult r={res} />
      <div className="row" style={{ marginBottom: 0 }}>
        <button className="pri" disabled={busy || !res?.ok} onClick={() => save(false)}>Add site</button>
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
