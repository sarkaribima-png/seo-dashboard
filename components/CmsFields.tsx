"use client";
import { useState } from "react";
import { callApi } from "@/lib/callApi";
import { Notice, Spinner } from "@/components/ui";
import CheckResult, { Check } from "@/components/CheckResult";
import css from "@/components/connect.module.css";

export type CmsForm = { shop: string; blog: string; author: string; host: string; collection_id: string; body_field: string; url: string; url_pattern: string; key: string; secret: string };
export const EMPTY_CMS: CmsForm = { shop: "", blog: "", author: "", host: "", collection_id: "", body_field: "", url: "", url_pattern: "", key: "", secret: "" };
export const PLATFORM_NAME: Record<string, string> = { shopify: "Shopify", ghost: "Ghost", webflow: "Webflow", webhook: "Other platform (webhook)" };
/** What goes to our server: the settings under `cms`, the keys beside them. */
export const cmsPayload = (platform: string, v: CmsForm) => { const { key, secret, ...rest } = v; return { cms: { platform, ...rest }, key, secret }; };
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");

const PAYLOAD = `POST <your webhook address>
Content-Type: application/json
X-SEO-Timestamp: 1766650000
X-SEO-Signature: sha256=<signature>

{
  "event": "post.publish",      // or "post.update", or "test"
  "id": "post-123",             // stays the same when a post is updated
  "title": "...",
  "slug": "my-new-post",
  "html": "<p>...</p>",
  "meta_title": "...",
  "meta_description": "...",
  "images": [{ "url": "https://...", "alt": "..." }],
  "published_at": "2026-12-25T09:00:00Z",
  "domain": "example.com"
}

signature = HMAC-SHA256(signing key, timestamp + "." + body), as hex
Optional answer: { "url": "https://www.example.com/blog/my-new-post" }`;

type P = { platform: string; v: CmsForm; set: (v: CmsForm) => void; domain: string; site?: string; saved?: boolean };
// The settings and keys of a hosted platform. Used when a website is added and, with `site`, when its keys are changed.
export default function CmsFields({ platform, v, set, domain, site, saved }: P) {
  const on = (k: keyof CmsForm) => (e: any) => set({ ...v, [k]: e.target.value }), keep = saved ? "Leave empty to keep the saved key" : undefined;
  if (platform === "shopify") return <Shopify {...{ v, on, keep }} />;
  if (platform === "ghost") return (<div className={css.form}>
    <ol className={css.how}><li>In Ghost open Settings, then Integrations, and press “Add custom integration”.</li><li>Give it a name, for example “SEO Agent”.</li><li>Copy the <b>Admin API key</b> (not the Content API key).</li></ol>
    <label>Admin API key<input type="password" autoComplete="new-password" value={v.key} onChange={on("key")} placeholder={keep} /></label>
    <label>Ghost sign-in address (only if it differs from your domain)<input value={v.host} onChange={on("host")} placeholder="yourname.ghost.io" autoCapitalize="none" /></label></div>);
  if (platform === "webflow") return <Webflow {...{ v, set, on, site, keep }} />;
  return <Webhook {...{ v, set, on, site, domain, saved }} />;
}

function Shopify({ v, on, keep }: any) {
  const [way, setWay] = useState<"app" | "token">("app");
  return (<div className={css.form}>
    <label>Shopify address<input value={v.shop} onChange={on("shop")} placeholder="yourshop.myshopify.com" autoCapitalize="none" /><span className="muted">In Shopify: Settings, Domains. It ends in .myshopify.com.</span></label>
    <fieldset><legend>How do you want to give access?</legend>
      <label className={css.pick}><input type="radio" name="shopway" checked={way === "app"} onChange={() => setWay("app")} /><span>My own app (Client ID and secret)<small>The normal way today. Takes about five minutes.</small></span></label>
      <label className={css.pick}><input type="radio" name="shopway" checked={way === "token"} onChange={() => setWay("token")} /><span>I already have a permanent Admin API token<small>From an app that was made earlier inside the Shopify admin. New ones can no longer be made there; old ones keep working.</small></span></label></fieldset>
    {way === "app" ? <>
      <ol className={css.how}><li>The shop owner signs in to the Shopify Dev Dashboard (dev.shopify.com) with the account that owns the shop. App and shop must be in the same organization.</li>
        <li>Press “Create app”, choose “Start from Dev Dashboard” and give it a name.</li><li>Under Versions enter the scopes <code>read_content,write_content</code> and press “Release”.</li>
        <li>On the app’s page press “Install app” and choose the shop.</li><li>Open the app’s Settings and copy the Client ID and the Client secret.</li></ol>
      <label>Client ID<input value={v.key} onChange={on("key")} autoComplete="off" placeholder={keep} /></label>
      <label>Client secret<input type="password" autoComplete="new-password" value={v.secret} onChange={on("secret")} placeholder={keep} /></label></>
      : <label>Admin API access token<input type="password" autoComplete="new-password" value={v.key} onChange={on("key")} placeholder={keep || "shpat_…"} /><span className="muted">It needs the scopes read_content and write_content.</span></label>}
    <div className="fields"><label>Blog (empty = the first one)<input value={v.blog} onChange={on("blog")} placeholder="News" /></label><label>Author name shown on posts (optional)<input value={v.author} onChange={on("author")} /></label></div></div>);
}

function Webflow({ v, set, on, site, keep }: any) {
  const [sites, setSites] = useState<any[] | null>(null); const [ws, setWs] = useState(""); const [cols, setCols] = useState<any[] | null>(null); const [f, setF] = useState<any>(null); const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  const ask = async (label: string, body: any) => { setBusy(label); setErr(""); const r = await callApi("/api/sites/platform", { ...body, key: v.key, site }); setBusy(""); if (!r.ok) setErr(r.error); return r.ok ? r.data : null; };
  async function pickSite(id: string) { setWs(id); setCols(null); setF(null); if (!id) return; const d = await ask("Reading the collections…", { action: "webflow_collections", webflow_site: id }); if (d) setCols(d.collections); }
  async function load() { setSites(null); setCols(null); setF(null); const d = await ask("Reading your sites…", { action: "webflow_sites" }); if (!d) return; setSites(d.sites); if (d.sites.length === 1) pickSite(d.sites[0].id); }
  async function pickCol(id: string, body = "") { set({ ...v, collection_id: id, body_field: body }); setF(null); if (!id) return; const d = await ask("Reading the fields…", { action: "webflow_fields", collection_id: id, body_field: body }); if (d) setF(d); }
  return (<div className={css.form}>
    <ol className={css.how}><li>In Webflow open Site settings, then “Apps &amp; integrations”, and scroll to “API access”.</li><li>Press “Generate API token”. Choose <b>CMS: read and write</b> and <b>Sites: read</b>.</li><li>Copy the token and paste it here.</li></ol>
    <label>API token<input type="password" autoComplete="new-password" value={v.key} onChange={e => { setSites(null); setCols(null); setF(null); on("key")(e); }} placeholder={keep} /></label>
    <div className="btnrow"><button type="button" disabled={!!busy || (!v.key && !site)} onClick={load}>Show my sites and collections</button>{busy && <Spinner label={busy} />}</div>
    {err && <Notice kind="bad">{err}</Notice>}
    {sites && !sites.length && <Notice kind="warn">This token shows no Webflow site.</Notice>}
    {!!sites?.length && <label>Webflow site<select value={ws} onChange={e => pickSite(e.target.value)}><option value="">Choose…</option>{sites.map(s => <option key={s.id} value={s.id}>{s.name}{s.domains[0] ? ` (${s.domains[0]})` : ""}</option>)}</select></label>}
    {cols && !cols.length && <Notice kind="warn">This site has no CMS collection yet. Add one in Webflow, for example “Blog posts”.</Notice>}
    {!!cols?.length && <label>Collection for new posts<select value={v.collection_id} onChange={e => pickCol(e.target.value)}><option value="">Choose…</option>{cols.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
    {f && <>
      {f.rich.length > 1 && <label>Field for the article<select value={f.body} onChange={e => pickCol(v.collection_id, e.target.value)}>{f.rich.map((x: any) => <option key={x.slug} value={x.slug}>{x.name}</option>)}</select></label>}
      {!f.body && <Notice kind="bad">This collection has no rich text field for the article. Add one in Webflow, or choose another collection.</Notice>}
      {!!f.missing.length && <Notice kind="bad">Webflow requires these fields, but we do not fill them: <b>{f.missing.join(", ")}</b>. Switch off “Required” for them in the collection settings, then choose the collection again.</Notice>}
      <div className="tw"><table><thead><tr><th>Field in Webflow</th><th>We fill it with</th></tr></thead><tbody>{f.fields.map((x: any) => <tr key={x.slug}><td>{x.name}{x.required && <span className="muted"> (required)</span>}</td><td>{x.use || <span className="muted">Nothing</span>}</td></tr>)}</tbody></table></div></>}
    {!f && v.collection_id && <p className="small muted" style={{ margin: 0 }}>Collection id: {v.collection_id}</p>}
  </div>);
}

function Webhook({ v, set, on, site, domain, saved }: any) {
  const [busy, setBusy] = useState(false); const [res, setRes] = useState<Check | null>(null); const [copied, setCopied] = useState(false);
  async function test() { setBusy(true); setRes(null); const r = await callApi("/api/sites/platform", { action: "webhook_test", url: v.url, secret: v.secret, domain, site }); setBusy(false); setRes(r.ok ? r.data : { ok: false, summary: r.error, fix: "" }); }
  return (<div className={css.form}>
    <p className="small" style={{ margin: 0 }}>For Zapier, Make, Wix, Squarespace, Framer or your own code. When you approve a post, we send it to the address below, and your scenario puts it on the website.</p>
    <ol className={css.how}><li>In Zapier choose “Webhooks by Zapier”, “Catch Hook”. In Make add the module “Custom webhook”. Copy the address it shows.</li><li>Paste the address here, make a signing key, and press “Send test”.</li><li>Add the step that creates the post on your website, and switch the scenario on.</li></ol>
    <label>Webhook address<input value={v.url} onChange={on("url")} placeholder="https://…" autoCapitalize="none" /></label>
    <div><label>Signing key<div className={css.withbtn}><input value={v.secret} onChange={on("secret")} autoComplete="off" spellCheck={false} placeholder={saved ? "Leave empty to keep the saved key" : ""} />
      <button type="button" onClick={() => { set({ ...v, secret: newKey() }); setCopied(false); }}>Make a new signing key</button>{v.secret && <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(v.secret); setCopied(true); } catch { setCopied(false); } }}>{copied ? "Copied" : "Copy"}</button>}</div></label>
      <p className="small muted" style={{ margin: "4px 0 0" }}>Your own code can use it to check that a message really comes from us. Copy it now: it is not shown again after saving. Zapier and Make work without checking it.</p></div>
    <label>Address pattern of your posts (optional)<input value={v.url_pattern} onChange={on("url_pattern")} placeholder={`https://${domain || "www.example.com"}/blog/{slug}`} autoCapitalize="none" /><span className="muted">Used for the link to the live post when your webhook does not send one back.</span></label>
    <div className="btnrow"><button type="button" disabled={busy || !v.url} onClick={test}>{busy ? "Sending…" : "Send test"}</button><span className="small muted">Sends an event called “test”. Your scenario should ignore it.</span></div>
    <CheckResult r={res} />
    <details><summary className="small">What we send (for your web helper)</summary><pre className={css.code}>{PAYLOAD}</pre></details></div>);
}
