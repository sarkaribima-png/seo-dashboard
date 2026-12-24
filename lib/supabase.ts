import { createClient } from "@supabase/supabase-js";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "http://localhost:54321";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "missing-key";
export const configured = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const supabase = createClient(url, key);
export async function runAgent(command: string, proposal_id?: number, site?: string) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch("/api/run", { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` },
    body: JSON.stringify({ command, proposal_id, site }) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, message: j.message || j.error || "" };
}
export type RunResult = { ok: boolean; message: string; code: string; detail: string };
// Never throws: "no connection" is just another reason why the worker did not start.
export async function runContent(command: string, site: string, extra: { limit?: number; keyword?: string } = {}): Promise<RunResult> {
  try {
    const { data } = await supabase.auth.getSession();
    const r = await fetch("/api/content-run", { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` },
      body: JSON.stringify({ command, site, ...extra }) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, message: j.message || j.error || (r.ok ? "" : `The task could not be started (code ${r.status}).`), code: r.ok ? "" : String(j.code || r.status), detail: String(j.detail || "") };
  } catch { return { ok: false, message: "We could not reach the server. Check your internet connection and try again.", code: "no connection", detail: "" }; }
}
