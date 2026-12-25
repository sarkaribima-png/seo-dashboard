"use client";
import Link from "next/link";
import { NotConnected } from "@/components/SitePage";
import { Notice } from "@/components/ui";
import type { Answer } from "@/lib/callApi";

export type Part = { data?: any; error?: string; whole?: boolean; code?: string; off?: boolean };
// Answers that are about the tool, the key or this dashboard, not about one panel. Panel problems come as 502 with another code.
const WHOLE = new Set(["KEY", "PLAN", "UNREACHABLE"]), AT_CONNECTIONS = new Set(["KEY", "UNREACHABLE", "NOT_FOUND", "SCOPE"]);
export const partOf = (r: Answer): Part => (r.ok ? { data: r.data.data } : { error: r.error, code: r.data.code || "", off: !!r.data.not_connected, whole: r.status !== 502 || WHOLE.has(r.data.code) });

/** The one problem that stops the whole page, or null: nothing could be loaded and the reason is a common one. As soon as one panel has data, problems stay in their panels. */
export function downOf(parts: (Part | undefined)[]): Part | null {
  if (parts.some(p => p?.data)) return null; const bad = parts.filter(p => p?.error) as Part[];
  return bad.find(p => p.off) || bad.find(p => p.whole) || (bad.length === parts.length && bad.every(p => p.error === bad[0].error) ? bad[0] : null) || null;
}
export default function ToolDown({ p, title, text, retry }: { p: Part; title: string; text: string; retry: () => void }) {
  if (p.off) return <NotConnected title={title} text={/again/.test(p.error || "") ? p.error! : text} />;      // "enter the key again" says more than the introduction
  return <Notice kind="bad" action={{ label: "Try again", onClick: retry }}>{p.error} {AT_CONNECTIONS.has(p.code || "") && !/Connections page/.test(p.error || "") ? <>Check it under <Link href="/connections">Connections</Link>.</> : AT_CONNECTIONS.has(p.code || "") && <Link href="/connections">Open Connections</Link>}</Notice>;
}
