// Browser side: one signed-in request to our own server. Never throws; `error` is always a sentence for the owner.
import { supabase } from "@/lib/supabase";
export type Answer = { ok: boolean; status: number; data: any; error: string };
export async function callApi(path: string, body?: any): Promise<Answer> {
  try {
    const { data } = await supabase.auth.getSession(), h: Record<string, string> = { Authorization: `Bearer ${data.session?.access_token || ""}` }; if (body) h["Content-Type"] = "application/json";
    const r = await fetch(path, { method: body ? "POST" : "GET", headers: h, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const j = await r.json().catch(() => null), late = r.status === 504;
    return { ok: r.ok && !!j, status: r.status, data: j || {}, error: r.ok && j ? "" : String(j?.error || (late ? "This took too long. Please try again in a minute." : `That did not work (code ${r.status}). Please try again in a minute.`)) };
  } catch { return { ok: false, status: 0, data: {}, error: "We could not reach the server. Check your internet connection and try again." }; }
}
