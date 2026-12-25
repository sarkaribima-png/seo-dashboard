import { Notice } from "@/components/ui";
import css from "@/components/connect.module.css";
export type Check = { ok: boolean; summary: string; fix: string; steps?: { name: string; ok: boolean; detail: string }[]; verified?: string };
// The answer of a connection check: what happened, step by step, and what to do about it.
export default function CheckResult({ r }: { r: Check | null }) {
  if (!r) return null;
  return (<Notice kind={r.ok ? "ok" : "bad"}><b>{r.summary}</b>
    {!!r.steps?.length && <ul className={css.steps}>{r.steps.map((s, i) => <li key={i}>{s.ok ? "✓" : "✗"} {s.name}: {s.detail}</li>)}</ul>}
    {r.fix && <div><b>What to do:</b> {r.fix}</div>}</Notice>);
}
