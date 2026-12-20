"use client";
// Small shared pieces for the owner screens. Presentation only: no data calls here.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

export function Notice({ kind = "info", children, action }: { kind?: "ok" | "warn" | "bad" | "info"; children: ReactNode; action?: { label: string; onClick: () => void } }) {
  return (<div className={`notice ${kind}`} role={kind === "bad" ? "alert" : "status"}>
    <div className="grow">{children}</div>
    {action && <button onClick={action.onClick}>{action.label}</button>}
  </div>);
}

// "What happens next": one plain sentence under every action.
export const Next = ({ children }: { children: ReactNode }) => <p className="next">{children}</p>;

export function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (<div className="empty"><h2>{title}</h2><p>{text}</p>{children}</div>);
}

export const Spinner = ({ label }: { label: string }) => <span className="muted" role="status"><span className="spin" aria-hidden="true" />{label}</span>;

export function Skeleton({ rows = 2, h = 74 }: { rows?: number; h?: number }) {
  return (<div aria-busy="true" aria-label="Loading" className="stack">{Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ height: h }} />)}</div>);
}

// Same words as the status page used, now shared. Never shows a technical message to the owner.
export const plainRun = (m: string) =>
  /401|403|bad credentials/i.test(m) ? "The key that lets this page start tasks has expired. Ask your web helper to renew it." :
  /expired|switched on/i.test(m) ? m :
  /not configured/i.test(m) ? "Starting tasks from this page is not switched on yet. The task will still run on its normal schedule." :
  /unauthorized/i.test(m) ? "Please sign in again." : m ? "The task could not be started. Wait a few minutes and try again." : "Started. Check back in 2 to 5 minutes.";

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

// A message that clears itself, with an optional Undo that stays for 12 seconds.
export function useFlash() {
  const [f, setF] = useState<{ kind: "ok" | "bad" | "info" | "warn"; text: string; undo?: () => void } | null>(null); const t = useRef<any>();
  const show = useCallback((kind: "ok" | "bad" | "info" | "warn", text: string, undo?: () => void) => { clearTimeout(t.current); setF({ kind, text, undo }); if (kind !== "bad") t.current = setTimeout(() => setF(null), undo ? 12000 : 8000); }, []);
  const clear = useCallback(() => { clearTimeout(t.current); setF(null); }, []);
  return { flash: f, show, clear };
}
