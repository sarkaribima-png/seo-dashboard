import { CS_VIEWS, ToolError, citeStream } from "@/lib/toolCalls";
import { dbFail, gate, keyFor, no, readTools, say, toolAddress } from "@/lib/toolStore";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET ?site=&view=&days= : reads one of the views in CS_VIEWS for the connected brand. There is no way to send anything to CiteStream from here, and the key stays on the server.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, site = q.get("site") || "", g = await gate(req, site, "cs", 120); if (g.stop) return g.stop;
  const view = q.get("view") || ""; if (!Object.prototype.hasOwnProperty.call(CS_VIEWS, view)) return no("That view does not exist.");
  const t = await readTools(g.admin, site); if (t.error) return dbFail(t.error);
  const c = t.tools.citestream, url = toolAddress(c?.url); if (!c || !url || !c.brand) return no("CiteStream is not connected for this website yet.", 409, { not_connected: true });
  const key = await keyFor(g.admin, site, "citestream_key", url); if (!key) return no("The CiteStream key has to be entered again on the Connections page.", 409, { not_connected: true });
  const days = [7, 30, 90].includes(Number(q.get("days"))) ? Number(q.get("days")) : 30, end = new Date(), start = new Date(+end - days * 864e5);
  const p = new URLSearchParams(view === "opportunities" ? {} : { start: start.toISOString(), end: end.toISOString() });
  if (["pages", "sites", "searches"].includes(view)) p.set("limit", "20");
  const qs = p.toString();
  try { return say({ data: await citeStream(url, key, `/brands/${encodeURIComponent(c.brand)}/${CS_VIEWS[view]}${qs ? "?" + qs : ""}`), days, brand: c.name || c.brand, tool: url }); }
  catch (e) {
    const x = e instanceof ToolError ? e : new ToolError("That did not work. Try again in a minute.");
    return no(view === "opportunities" && x.code === "UNREACHABLE" ? "CiteStream may still be working on the opportunities. That can take a minute or two. Press “Try again” then." : x.message, x.status, { code: x.code });
  }
}
