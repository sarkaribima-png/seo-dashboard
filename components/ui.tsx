"use client";
// Small shared pieces for the owner screens. Presentation only: no data calls here.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

export function Notice({ kind = "info", children, action, raw }: { kind?: "ok" | "warn" | "bad" | "info"; children: ReactNode; raw?: string; action?: { label: string; onClick: () => void; disabled?: boolean } }) {
  return (<div className={`notice ${kind}`} role={kind === "bad" ? "alert" : "status"}>
    <div className="grow">{children}<Details raw={raw} /></div>
    {action && <button onClick={action.onClick} disabled={action.disabled}>{action.label}</button>}
  </div>);
}

// "What happens next": one plain sentence under every action.
export const Next = ({ children }: { children: ReactNode }) => <p className="next"><span>{children}</span></p>;

export function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (<div className="empty"><h2>{title}</h2><p>{text}</p>{children}</div>);
}

export const Spinner = ({ label }: { label: string }) => <span className="muted" role="status"><span className="spin" aria-hidden="true" />{label}</span>;

export function Skeleton({ rows = 2, h = 74 }: { rows?: number; h?: number }) {
  return (<div aria-busy="true" aria-label="Loading" className="stack">{Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ height: h }} />)}</div>);
}

// Turns the answer of a Run button into a sentence. The status code always stays visible: without it nobody can help.
export const plainRun = (m: string) => {
  if (!m) return "Started. Check back in 2 to 5 minutes.";
  if (/unauthorized/i.test(m)) return "Please sign in again.";
  if (/not configured/i.test(m)) return "Starting tasks from this page is not switched on yet. The task will still run on its normal schedule.";
  if (/bad command/i.test(m)) return "The task could not be started (code: unknown command). Ask your web helper to look at it.";
  if (/\(code |switched on|have access to|sign in again|reach the server/i.test(m)) return m;
  const c = m.match(/refused:? *(\d{3})/i)?.[1];
  if (c === "401" || c === "403" || /bad credentials/i.test(m)) return `The key that lets this page start tasks was refused${c ? ` (code ${c})` : ""}. Ask your web helper to renew it.`;
  return `The task could not be started${c ? ` (code ${c})` : ""}. Wait a few minutes and try again.`;
};

// The raw message, closed by default and only put on the page when opened, so one screenshot is enough for the web helper.
export function Details({ raw }: { raw?: string }) {
  const [open, setOpen] = useState(false);
  if (!raw) return null;
  return (<details className="helper" onToggle={e => setOpen((e.target as HTMLDetailsElement).open)}><summary>Details for your web helper</summary>{open && <code>{raw}</code>}</details>);
}

type Ask = { title: string; body: ReactNode; yes: string; no?: string; danger?: boolean };
// Replaces window.confirm: a clear question, a button named for the action, and Cancel.
export function useConfirm(): [(a: Ask) => Promise<boolean>, ReactNode] {
  const [ask, setAsk] = useState<Ask | null>(null); const res = useRef<(v: boolean) => void>();
  const confirm = useCallback((a: Ask) => new Promise<boolean>(r => { res.current = r; setAsk(a); }), []);
  const close = (v: boolean) => { setAsk(null); res.current?.(v); };
  useEffect(() => { if (!ask) return; const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(false); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [ask]);
  const node = ask ? (<div className="scrim" onClick={() => close(false)}>
    <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" onClick={e => e.stopPropagation()}>
      <h2 id="dlg-t">{ask.title}</h2><div className="small">{ask.body}</div>
      <div className="btnrow"><button autoFocus onClick={() => close(false)}>{ask.no || "Cancel"}</button><button className={ask.danger ? "bad" : "ok"} onClick={() => close(true)}>{ask.yes}</button></div>
    </div></div>) : null;
  return [confirm, node];
}

type Say = { ok: boolean; kind: "ok" | "bad" | "info" | "warn"; message: string; raw?: string; undo?: { label: string; run: () => Promise<Say> } };
// Runs one action at a time, shows its answer in a bar at the bottom (with Undo when there is one), then reloads the page's data.
export function useActions(reload: () => void | Promise<void>) {
  const [busy, setBusy] = useState(""); const [say, setSay] = useState<Say | null>(null); const t = useRef<any>(); const again = useRef(reload); again.current = reload;
  const tell = useCallback((s: Say | null) => { clearTimeout(t.current); setSay(s); if (s && s.kind === "ok") t.current = setTimeout(() => setSay(null), s.undo ? 20000 : 10000); }, []);
  useEffect(() => () => clearTimeout(t.current), []);
  const act = useCallback(async (key: string, fn: () => Promise<Say>) => {
    setBusy(key); tell(null); let r: Say;
    try { r = await fn(); } catch (e: any) { r = { ok: false, kind: "bad", message: "We could not reach the server. Check your internet connection and try again.", raw: String(e?.message || e).slice(0, 300) }; }
    try { await again.current(); } catch { /* the page shows its own loading problem */ }
    setBusy(""); tell(r); return r;
  }, [tell]);
  const bar = say ? (<div className={`toast ${say.kind}`} role={say.kind === "bad" ? "alert" : "status"}>
    <div className="grow"><span>{say.message}</span><Details raw={say.raw} /></div>
    <div className="btnrow">{say.undo && <button onClick={() => act("undo", say.undo!.run)}>{say.undo.label}</button>}<button onClick={() => tell(null)}>Close</button></div></div>) : null;
  return { busy, act, bar };
}
