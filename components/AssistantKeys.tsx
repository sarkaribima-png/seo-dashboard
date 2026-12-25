"use client";
import { useCallback, useEffect, useState } from "react";
import { Notice, Skeleton, useConfirm } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { plainDb, rawDb } from "@/lib/plainDb";
import css from "./AssistantKeys.module.css";

type Key = { id: number; name: string; created_at: string; last_used_at: string | null; revoked_at: string | null };
const when = (s: string) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
async function post(body: object): Promise<any> {
  try {
    const { data } = await supabase.auth.getSession();
    const r = await fetch("/api/mcp/tokens", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); return r.ok ? j : { error: j.error || `That did not work (code ${r.status}). Please try again.` };
  } catch { return { error: "We could not reach the server. Check your internet connection and try again." }; }
}
function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [s, setS] = useState("");
  return <button onClick={async () => { try { await navigator.clipboard.writeText(text); setS("Copied"); } catch { setS("Select the text and copy it"); } setTimeout(() => setS(""), 4000); }}>{s || label}</button>;
}
const Code = ({ text }: { text: string }) => <div className={css.code}><pre tabIndex={0}>{text}</pre><Copy text={text} /></div>;

// "Use this tool from your AI assistant": keys and how to connect. Rendered on /connections.
export default function AssistantKeys() {
  const [keys, setKeys] = useState<Key[] | null>(null); const [err, setErr] = useState<{ text: string; raw?: string } | null>(null); const [note, setNote] = useState("");
  const [name, setName] = useState(""); const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null); const [busy, setBusy] = useState(false); const [url, setUrl] = useState(""); const [confirm, dialog] = useConfirm();
  const load = useCallback(async () => {
    const r = await supabase.from("mcp_tokens").select("id,name,created_at,last_used_at,revoked_at").is("revoked_at", null).order("id", { ascending: false });
    if (r.error) setErr({ text: plainDb(r.error, "Your keys could not be loaded. Please refresh in a minute."), raw: rawDb(r.error) }); setKeys((r.data || []) as Key[]);
  }, []);
  useEffect(() => { setUrl(window.location.origin + "/api/mcp"); load(); }, [load]);
  async function create() {
    setBusy(true); setErr(null); setNote(""); const r = await post({ action: "create", name });
    if (r.error) setErr({ text: r.error }); else { setFresh({ name: r.name, token: r.token }); setName(""); await load(); } setBusy(false);
  }
  async function revoke(k: Key) {
    if (!(await confirm({ title: `Switch off “${k.name}”?`, body: "The app that uses this key can no longer connect. This cannot be undone, but you can create a new key.", yes: "Switch off", danger: true }))) return;
    setBusy(true); setErr(null); setNote(""); const r = await post({ action: "revoke", id: k.id }); if (r.error) setErr({ text: r.error }); else { setNote(r.message); if (fresh?.name === k.name) setFresh(null); await load(); } setBusy(false);
  }
  const shown = fresh?.token || "YOUR-KEY";
  return (<section className="panel sec" id="assistant-keys">{dialog}
    <h2>Use this from your own AI app</h2>
    <p className="muted">Connect Claude Code or Cursor to your posts, topics and Google numbers. It can start articles and change the text of a post. It can never approve or publish.</p>
    {err && <Notice kind="bad" raw={err.raw}>{err.text}</Notice>}{note && <Notice kind="ok">{note}</Notice>}
    {fresh && <Notice kind="warn"><b>Copy your new key now. It is shown only once.</b><div className={css.key}><code>{fresh.token}</code><Copy text={fresh.token} label="Copy key" /></div>
      <div className="small">Treat it like a password: whoever has it can read and work on your websites. If you lose it, switch it off and create a new one.</div></Notice>}
    {!keys && <Skeleton rows={1} h={60} />}
    {keys && <ul className="list">{keys.map(k => <li key={k.id}><div className="item"><div className="txt"><div className="t">{k.name}</div><div className="small muted">Created {when(k.created_at)} · {k.last_used_at ? `last used ${when(k.last_used_at)}` : "not used yet"}</div></div>
      <div className="btnrow"><button disabled={busy} onClick={() => revoke(k)}>Switch off</button></div></div></li>)}{!keys.length && !err && <li className="muted">No keys yet.</li>}</ul>}
    <form className={css.create} onSubmit={e => { e.preventDefault(); create(); }}><label>Name of the new key<input value={name} maxLength={60} placeholder="For example: Claude Code on my laptop" onChange={e => setName(e.target.value)} /></label><button className="pri" disabled={busy || !keys}>{busy ? "Please wait…" : "Create a key"}</button></form>

    <details className="fold" open={!!fresh || undefined}><summary><h2>How to connect</h2></summary><div className={css.how}>
      <h3>Claude Code</h3><p className="small">Paste this line in the terminal, with your key in it. Then type <code>/mcp</code> in Claude Code to check that it is connected.</p>
      <Code text={`claude mcp add --transport http --scope user seo-tool ${url} --header "Authorization: Bearer ${shown}"`} />
      <h3>Cursor</h3><p className="small">Put this in the file <code>.cursor/mcp.json</code> in your home folder. If it already lists other servers, add only the “seo-tool” part.</p>
      <Code text={JSON.stringify({ mcpServers: { "seo-tool": { url, headers: { Authorization: `Bearer ${shown}` } } } }, null, 2)} />
      <h3>Other apps</h3><div className="small"><p>An app works if it can connect to a remote MCP server and lets you add a request header. Address: <code className={css.addr}>{url}</code>. Header: <code>Authorization</code>. Value: <code>Bearer</code>, a space, then your key.</p>
        <p><b>Claude on the web, desktop and phone:</b> this works only if you see “Request headers” when you add a custom connector. Anthropic offers that to some organizations as a test, and everyone who uses the connector then works with your access. If you do not see it, use Claude Code.</p>
        <p><b>ChatGPT</b> and other apps that connect only with a sign-in (OAuth) cannot use a key, so they do not work with this tool.</p></div></div></details>
  </section>);
}
