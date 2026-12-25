"use client";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import AssistantKeys from "@/components/AssistantKeys";
import CheckResult, { Check } from "@/components/CheckResult";
import CmsFields, { CmsForm, EMPTY_CMS, PLATFORM_NAME, cmsPayload } from "@/components/CmsFields";
import SitePage from "@/components/SitePage";
import useSites from "@/components/useSites";
import { Notice, Skeleton, Spinner, useConfirm } from "@/components/ui";
import { callApi } from "@/lib/callApi";
import css from "@/components/connect.module.css";

type Key = { kind: string; updated_at: string; last_test_at: string | null; last_test_ok: boolean | null; last_test_msg: string };
type Data = { site: any; tools: any; keys: Key[] };
type State = "none" | "ok" | "bad" | "saved";
const PILL: Record<State, [string, string]> = { none: ["warn", "Not connected"], ok: ["ok", "Connected"], bad: ["bad", "Needs attention"], saved: ["ok", "Saved"] };
const day = (d?: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

function Connection({ title, what, state, children }: { title: string; what: string; state: State; children: ReactNode }) {
  const [open, setOpen] = useState(state === "none" || state === "bad");
  return (<details className={`panel ${css.conn}`} open={open} onToggle={e => setOpen((e.target as HTMLDetailsElement).open)}><summary><h2>{title}</h2><span className={`pill ${PILL[state][0]}`}>{PILL[state][1]}</span><span className={css.what}>{what}</span></summary><div>{children}</div></details>);
}

// The form is simply there while nothing is connected; afterwards it is one more click away.
const Fold = ({ label, open, children }: { label: string; open?: boolean; children: ReactNode }) => (label ? <details className="fold" open={open}><summary style={{ marginBottom: 12 }}>{label}</summary>{children}</details> : <>{children}</>);

export default function Connections() {
  const s = useSites(), { site } = s; const [d, setD] = useState<Data | null>(null); const [err, setErr] = useState(""); const want = useRef(""); want.current = site;
  const load = useCallback(async () => { if (!site) return; const r = await callApi(`/api/connections?site=${encodeURIComponent(site)}`); if (want.current !== site) return; setErr(r.error); if (r.ok) setD(r.data); }, [site]);
  useEffect(() => { setD(null); setErr(""); load(); }, [load]);
  return (<SitePage s={s} title="Connections" lede="Connect your website and your other tools. Keys are stored encrypted and never shown again.">
    {err && <Notice kind="bad" action={{ label: "Try again", onClick: load }}>{err}</Notice>}
    {!d && !err && <Skeleton rows={4} h={84} />}
    <div className="stack">{d && <div className="stack" key={d.site.id}><Website d={d} reload={load} /><Tool tool="citestream" d={d} reload={load} /><Tool tool="gmb" d={d} reload={load} /></div>}
      <AssistantKeys /></div>
  </SitePage>);
}

// ---------------------------------------------------------------- the website itself
function Website({ d, reload }: { d: Data; reload: () => Promise<void> }) {
  const w = d.site, cms = w.type === "cms", wp = w.type === "wordpress", platform = w.cms?.platform || "", kinds = cms ? ["cms_key", "cms_secret"] : wp ? ["wp_user", "wp_app_password"] : ["ftp_host", "ftp_user", "ftp_password"];
  const have = d.keys.filter(k => kinds.includes(k.kind)), last = have[0], state: State = !have.length || (!cms && have.length < kinds.length) ? "none" : have.some(k => k.last_test_ok === false) ? "bad" : have.some(k => k.last_test_ok) ? "ok" : "saved";
  const name = cms ? PLATFORM_NAME[platform] || "Hosted platform" : wp ? "WordPress" : "FTP";
  const [f, setF] = useState<Record<string, string>>({ ftp_protocol: w.ftp_protocol || "ftp", ftp_port: w.ftp_port ? String(w.ftp_port) : "" }); const [c, setC] = useState<CmsForm>({ ...EMPTY_CMS, ...(w.cms || {}) }); const [busy, setBusy] = useState(""); const [res, setRes] = useState<Check | null>(null);
  const inp = (k: string, label: string, secret = false, ph = "") => <label>{label}<input type={secret ? "password" : "text"} autoComplete={secret ? "new-password" : "off"} value={f[k] || ""} onChange={e => setF({ ...f, [k]: e.target.value })} placeholder={ph} /></label>;
  async function go(action: "test" | "save") {
    setBusy(action); setRes(null); const { ftp_port, ...rest } = f;
    const r = await callApi("/api/connections/website", { site: w.id, action, ...(action === "save" ? (cms ? cmsPayload(platform, c) : { ...rest, ftp_port: ftp_port ? Number(ftp_port) : undefined }) : {}) });
    setRes(r.data.steps ? r.data : { ok: false, summary: r.error, fix: "" }); setBusy("");
    if (r.ok && action === "save") { setC(x => ({ ...x, key: "", secret: "" })); setF(x => ({ ftp_protocol: x.ftp_protocol, ftp_port: x.ftp_port })); } if (r.ok) reload();
  }
  return (<Connection key={state} title={`Website: ${name}`} what={state === "none" ? `Needed to publish on ${w.domain}.` : `${w.domain}${last?.last_test_at ? ` · last checked ${day(last.last_test_at)}` : ""}`} state={state}>
    {state === "bad" && !res && last?.last_test_msg && <Notice kind="bad">{have.find(k => k.last_test_ok === false)?.last_test_msg}</Notice>}
    {state !== "none" && <div className="btnrow" style={{ marginBottom: 14 }}><button disabled={!!busy} onClick={() => go("test")}>{busy === "test" ? "Checking…" : "Check the saved login"}</button></div>}
    <CheckResult r={res} />
    <Fold label={state === "none" ? "" : "Change the login"} open={state === "bad"}><div className={css.form}>
      {cms ? <CmsFields platform={platform} v={c} set={setC} domain={w.domain} site={w.id} saved={state !== "none"} /> : wp ? <>
        <p className="small muted" style={{ margin: 0 }}>In WordPress open Users, your profile, Application Passwords. Type a name, press Add, and copy the password it shows.</p>
        {inp("wp_user", "WordPress user name")}{inp("wp_app_password", "Application Password", true)}</> : <>
        <p className="small muted" style={{ margin: 0 }}>You find these in your hosting control panel under “FTP accounts”.</p>
        <div className="fields"><label>Type<select value={f.ftp_protocol} onChange={e => setF({ ...f, ftp_protocol: e.target.value })}><option value="ftp">FTP</option><option value="ftps">FTPS (secure FTP)</option><option value="sftp">SFTP</option></select></label>{inp("ftp_host", "Server name", false, "ftp.example.com")}{inp("ftp_port", "Port (optional)")}</div>
        {inp("ftp_user", "FTP user name")}{inp("ftp_password", "FTP password", true)}</>}
      <div className="btnrow"><button className="pri" disabled={!!busy} onClick={() => go("save")}>{busy === "save" ? "Checking…" : "Check and save"}</button><span className="small muted">Saved only when the check passes.</span></div></div></Fold>
  </Connection>);
}

// ---------------------------------------------------------------- CiteStream and the Google Business tool
const TOOL = {
  citestream: { title: "CiteStream", what: "Shows how ChatGPT and other AI assistants talk about your business.", address: "https://cite-stream.vercel.app", choice: "Brand", id: "brand", kind: "citestream_key",
    how: ["Sign in to CiteStream and open the organization settings.", "Under “API Keys” press “Add Key”. The access “Read” is enough.", "Copy the key. It is shown only once. Only organization admins can make keys."] },
  gmb: { title: "Google Business tool", what: "Your Google reviews, posts and numbers on Maps.", address: "https://your-google-business-tool.com", choice: "Location", id: "location_id", kind: "gmb_key",
    how: ["Sign in to your Google Business tool and open Settings, “API tokens”.", "Type a name. Choose the access “Read & write” and the mode “Human in the loop”. Leave all tool groups ticked.", "Press “Create token” and copy it. It is shown only once."] },
} as const;
function Tool({ tool, d, reload }: { tool: keyof typeof TOOL; d: Data; reload: () => Promise<void> }) {
  const t = TOOL[tool], saved = d.tools[tool], key = d.keys.find(k => k.kind === t.kind), state: State = !saved || !key ? "none" : key.last_test_ok === false ? "bad" : "ok";
  const [url, setUrl] = useState<string>(saved?.url || ""); const [k, setK] = useState(""); const [list, setList] = useState<any[] | null>(null); const [pick, setPick] = useState<string>(saved?.[t.id] || ""); const [busy, setBusy] = useState(""); const [say, setSay] = useState<{ ok: boolean; text: string } | null>(null); const [confirm, box] = useConfirm();
  const moved = !!saved && url.trim().replace(/\/+$/, "") !== saved.url;
  async function go(action: "list" | "save" | "test" | "disconnect") {
    if (action === "disconnect" && !(await confirm({ title: `Disconnect ${t.title}?`, body: "The key is deleted here. Nothing changes in the tool itself.", yes: "Disconnect", danger: true }))) return;
    setBusy(action); setSay(null); const r = await callApi("/api/connections/tools", { site: d.site.id, tool, action, url, key: k, choice: pick }); setBusy("");
    if (!r.ok) return setSay({ ok: false, text: r.error });
    if (action === "list") { setList(r.data.choices); const own = r.data.choices.find((x: any) => x.id === pick) || (r.data.choices.length === 1 ? r.data.choices[0] : r.data.choices.find((x: any) => String(x.note).replace(/www\./g, "").includes(String(d.site.domain).replace(/^www\./, "")))); setPick(own?.id || ""); return; }
    setSay({ ok: r.data.ok !== false, text: r.data.message }); if (action !== "test") { setK(""); setList(null); } if (action === "disconnect") { setUrl(""); setPick(""); } reload();
  }
  return (<Connection key={state} title={t.title} what={state === "none" ? t.what : `${saved.name || saved[t.id]} · ${saved.url.replace("https://", "")}`} state={state}>{box}
    {say && <Notice kind={say.ok ? "ok" : "bad"}>{say.text}</Notice>}
    {state === "bad" && !say && <Notice kind="bad">{key?.last_test_msg || "The last check failed."}</Notice>}
    {state !== "none" && <div className="btnrow" style={{ marginBottom: 14 }}><button disabled={!!busy} onClick={() => go("test")}>{busy === "test" ? "Checking…" : "Check"}</button><button disabled={!!busy} onClick={() => go("disconnect")}>Disconnect</button></div>}
    <Fold label={state === "none" ? "" : "Change"}><div className={css.form}>
      <ol className={css.how}>{t.how.map(x => <li key={x}>{x}</li>)}</ol>
      <label>Address<input value={url} onChange={e => { setUrl(e.target.value); setList(null); }} placeholder={t.address} autoCapitalize="none" /></label>
      <label>Key<input type="password" autoComplete="new-password" value={k} onChange={e => { setK(e.target.value); setList(null); }} placeholder={saved && !moved ? "Leave empty to keep the saved key" : ""} />{moved && <span className="muted">New address: enter the key again. A saved key is never sent to another address.</span>}</label>
      {list && <label>{t.choice}<select value={pick} onChange={e => setPick(e.target.value)}><option value="">Choose…</option>{list.map(x => <option key={x.id} value={x.id}>{x.name}{x.note ? ` (${x.note})` : ""}</option>)}</select></label>}
      <div className="btnrow">{list ? <button className="pri" disabled={!!busy || !pick} onClick={() => go("save")}>{busy === "save" ? "Saving…" : "Save"}</button> : <button className="pri" disabled={!!busy || !url.trim() || (!k && (!saved || moved))} onClick={() => go("list")}>{busy === "list" ? "Checking…" : `Next: choose the ${t.choice.toLowerCase()}`}</button>}{busy === "list" && <Spinner label="Asking the tool…" />}</div></div></Fold>
  </Connection>);
}
