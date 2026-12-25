// SERVER ONLY. Every request to the owner's two other tools goes through here. CiteStream: reading only. Google Business tool: only the actions named below.
import { OutsideError, safeFetch } from "@/lib/outside";

export class ToolError extends Error { constructor(message: string, public status = 502, public code = "") { super(message); } }
const later = "Please try again in a minute.";
async function read(url: string, key: string, init: RequestInit): Promise<{ status: number; json: any }> {
  let r: Response; try { r = await safeFetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${key}`, Accept: "application/json" } }); }
  catch (e) { throw new ToolError(e instanceof OutsideError ? e.message : `The tool did not answer. ${later}`, 502, "UNREACHABLE"); }
  const t = await r.text().catch(() => "");
  if (t.length > 3_000_000) throw new ToolError("The answer was too large to show.");
  try { return { status: r.status, json: JSON.parse(t.split(key).join("***")) }; }      // a tool that repeats the key back must not leak it
  catch { return { status: r.status, json: null }; }
}

// ---------------------------------------------------------------- CiteStream (GET only)
export const CS_VIEWS: Record<string, string> = { analytics: "analytics", pages: "citations/urls", sites: "citations/domains", searches: "query-fanout", questions: "prompt-performance", opportunities: "opportunities" };
export async function citeStream(url: string, key: string, path: string): Promise<any> {
  const { status, json } = await read(`${url}/api/v1${path}`, key, { method: "GET" });
  if (status === 401) throw new ToolError("CiteStream refused the key. It may be revoked or expired. Make a new one there under Settings, API Keys, and save it on the Connections page.", 502, "KEY");
  if (status === 403) throw new ToolError("The CiteStream key is not allowed to read this. Make a key with the access “Read” that includes this brand.", 502, "SCOPE");
  if (status === 404) throw new ToolError("CiteStream does not know this address or brand. Check them on the Connections page.", 502, "NOT_FOUND");
  if (status === 402) throw new ToolError("The CiteStream account has no active plan, so it gives no data.", 502, "PLAN");
  if (status === 429) throw new ToolError(`CiteStream is busy. ${later}`, 502, "BUSY");
  if (status >= 400) throw new ToolError(`CiteStream could not answer (code ${status}). ${later}`);
  if (!json || typeof json !== "object") throw new ToolError("This address answered, but not like CiteStream. Enter the address you see when you are signed in there.", 502, "NOT_FOUND");
  return json;
}
export async function csBrands(url: string, key: string) {
  const out: { id: string; name: string; domains: string[] }[] = [];
  for (let page = 1; page <= 5; page++) {
    const j = await citeStream(url, key, `/brands?limit=100&page=${page}`), list = j.data || j.brands;
    if (!Array.isArray(list)) throw new ToolError("This address answered, but not like CiteStream.", 502, "NOT_FOUND");
    out.push(...list.map((x: any) => ({ id: String(x.id), name: String(x.name || x.id), domains: (Array.isArray(x.domains) ? x.domains : []).map(String) })));
    if (page >= Number(j.pagination?.totalPages || 1)) break;
  }
  return out;
}

// ---------------------------------------------------------------- Google Business tool
// None of these can put anything on Google: the writes make a draft, change a draft, or hand a draft in for approval by a person inside that tool.
// Not here, on purpose: approve, publish, delete, schedule, and applying a proposal.
export const GMB_ACTIONS: ReadonlySet<string> = new Set(["locations.list", "locations.stats", "locations.healthcheck", "reviews.list", "reviews.get", "reviewReplies.list", "workspaceSettings.get", "posts.list", "performance.summary",
  "geogrid.configs.list", "geogrid.runs.list", "ai.draftReply", "reviewReplies.createDraft", "reviewReplies.updateDraft", "reviewReplies.submit", "posts.createDraft", "posts.submit"]);
const NAME = "the Google Business tool", Cap = "The Google Business tool";
export async function gmb(url: string, key: string, action: string, input: any = {}): Promise<any> {
  if (!GMB_ACTIONS.has(action)) throw new ToolError("That action is not allowed from here.", 403, "NOT_ALLOWED");
  if (input && "approveNow" in input) throw new ToolError("That action is not allowed from here.", 403, "NOT_ALLOWED");
  const { status, json } = await read(`${url}/api/v1/actions/${action}`, key, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  if (status < 400) { if (json?.data && typeof json.data === "object") return json.data; throw new ToolError(`This address answered, but not like ${NAME}. Enter the address you see when you are signed in there.`, 502, "NOT_FOUND"); }
  const code = String(json?.error?.code || ""), msg = String(json?.error?.message || "");
  if (status === 401) throw new ToolError(`${Cap} refused the key. It may be revoked. Make a new token there under Settings, API tokens, and save it on the Connections page.`, 502, "KEY");
  if (status === 403) throw new ToolError(/read-only/i.test(msg) ? `The key of ${NAME} can only read, so it cannot write drafts. Make a new token there with the access “Read & write” and save it on the Connections page.`
    : `${Cap} does not allow this key to do that. The person who made the token needs the right role there, or the token needs more access.`, 502, "SCOPE");
  if (code === "NOT_FOUND" && /unknown action/i.test(msg)) throw new ToolError(`This key does not include this part of ${NAME}. Make a new token there and leave all tool groups ticked.`, 502, "SCOPE");
  if (status === 404) throw new ToolError(`${Cap} did not find that. It may have been removed, or the address is wrong.`, 502, "NOT_FOUND");
  if (status === 409) throw new ToolError(`${Cap} already has something open for this. Open it there and finish it first.`, 409, "CONFLICT");
  if (code === "NOT_CONFIGURED") throw new ToolError(`This part is not set up in ${NAME} yet.`, 502, "NOT_CONFIGURED");
  if (status === 429) throw new ToolError(`${Cap} is busy. ${later}`, 502, "BUSY");
  if (status === 400) throw new ToolError(`${Cap} did not accept the text or the settings. Shorten the text and try again.`, 502, "INPUT");
  throw new ToolError(`${Cap} could not answer (code ${status}). ${later}`);
}
export const gmbLocations = async (url: string, key: string) => ((await gmb(url, key, "locations.list", {})).locations || []).map((l: any) => ({ id: String(l.id), workspace: String(l.workspaceId || ""), name: String(l.title || l.name || l.id), address: String(l.addressSummary || ""), active: l.status !== "inactive" }));
