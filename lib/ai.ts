// SERVER ONLY. One place for every model call of the dashboard. The key is read from the server's settings and never reaches the browser.
import { adminClient } from "@/lib/serverAuth";
import { checkAiToday } from "@/lib/plan";
export const FAST = process.env.SEO_MODEL || "claude-haiku-5-5", SMART = process.env.SEO_WRITER_MODEL || "claude-sonnet-5-5";
export const AI_OFF = "The writing assistant is not switched on for this dashboard yet. Ask your web helper to add the ANTHROPIC_API_KEY setting in Vercel.";
export const aiReady = () => !!process.env.ANTHROPIC_API_KEY;
export class AiError extends Error { constructor(message: string, public status = 502) { super(message); } }
const PRICES: Record<string, [number, number]> = { "claude-haiku-5-5": [1, 5], "claude-sonnet-5-5": [3, 15] };

export type AiCall = { system: string; messages: { role: "user" | "assistant"; content: any }[]; agent: string; site?: string; model?: string; maxTokens?: number; tools?: any[]; timeoutMs?: number };
/** Raw answer: { content: blocks[], stop_reason }. Throws AiError with a sentence the owner can read; never the provider's own text. */
export async function aiCall(c: AiCall): Promise<{ content: any[]; stop_reason: string }> {
  const key = process.env.ANTHROPIC_API_KEY; if (!key) throw new AiError(AI_OFF, 501);
  if (c.site) { const may = await checkAiToday(adminClient(), c.site); if (!may.ok) throw new AiError(may.reason, 429); }
  const model = c.model || FAST, t0 = Date.now(); let r: Response;
  try {
    r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", cache: "no-store", signal: AbortSignal.timeout(c.timeoutMs || 50_000),
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: c.maxTokens || 2000, system: c.system, messages: c.messages, ...(c.tools?.length ? { tools: c.tools } : {}) }) });
  } catch { throw new AiError("The writing assistant took too long to answer. Please try again, or try a shorter text."); }
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) throw new AiError("The key of the writing assistant was refused (code " + r.status + "). Ask your web helper to renew it.");
    if (/credit|billing/i.test(String(j?.error?.message || ""))) throw new AiError("The credit of the writing assistant is used up. Add credit in the Anthropic account and try again.");
    throw new AiError(r.status === 429 || r.status === 529 ? "The writing assistant is busy. Please try again in a minute." : `The writing assistant could not answer (code ${r.status}). Please try again.`);
  }
  try {
    const u = j.usage || {}, [a, b] = PRICES[model] || [3, 15];
    await adminClient()?.from("llm_usage").insert({ agent: c.agent, site_id: c.site || null, model, input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0, cost_usd: ((u.input_tokens || 0) * a + (u.output_tokens || 0) * b) / 1e6, seconds: (Date.now() - t0) / 1000, stop_reason: j.stop_reason });
  } catch { /* the cost log never blocks the work */ }
  return { content: j.content || [], stop_reason: j.stop_reason || "" };
}
export const textOf = (content: any[]) => content.filter(b => b.type === "text").map(b => b.text).join("");
export async function aiText(c: AiCall): Promise<string> { return textOf((await aiCall(c)).content).trim(); }
