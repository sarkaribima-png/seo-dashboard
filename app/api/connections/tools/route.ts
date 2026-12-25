import { ToolError, csBrands, gmbLocations } from "@/lib/toolCalls";
import { bodyOf, dbFail, dropKeys, gate, keyFor, no, noteTest, readTools, saveKeys, say, str, toolAddress, writeTool } from "@/lib/toolStore";
import type { Kind } from "@/lib/vault";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST { site, tool: "citestream" | "gmb", action: "list" | "save" | "test" | "disconnect", url?, key?, choice? }
// The key may be left out only while the address stays the same. It is never part of an answer.
export async function POST(req: Request) {
  const b = await bodyOf(req); const site = str(b?.site, 64), g = await gate(req, site, "conntool", 60); if (g.stop) return g.stop;
  const tool = b.tool as "citestream" | "gmb"; if (tool !== "citestream" && tool !== "gmb") return no("Bad request.");
  if (!["list", "save", "test", "disconnect"].includes(b.action)) return no("Bad request.");
  const cs = tool === "citestream", kind: Kind = cs ? "citestream_key" : "gmb_key", name = cs ? "CiteStream" : "the Google Business tool";
  if (b.action === "disconnect") {
    const e = (await dropKeys(g.admin, site, g.user.id, [kind])) || (await writeTool(g.admin, site, tool, null)); return e ? dbFail(e) : say({ ok: true, message: `Disconnected from ${name}. The key was deleted here. You can also revoke it in the tool itself.` });
  }
  const cur = await readTools(g.admin, site); if (cur.error) return dbFail(cur.error);
  const old: any = cur.tools[tool], url = toolAddress(b.action === "test" ? old?.url : b.url || old?.url);
  if (!url) return no(b.action === "test" ? `${cs ? "CiteStream" : "The Google Business tool"} is not connected yet.` : "Enter the address of the tool. It must start with https://");
  const typed = b.action === "test" ? "" : str(b.key, 2000).replace(/\s+/g, ""), key = typed || (await keyFor(g.admin, site, kind, url));
  if (!key) return no(old && old.url !== url ? "This is a new address, so enter the key again. A saved key is never sent to another address." : "Enter the key.", 409, { need_key: true });
  try {
    const list: any[] = cs ? await csBrands(url, key) : (await gmbLocations(url, key)).filter((l: any) => l.active), empty = cs ? "The key works, but it shows no brand. Add a brand in CiteStream, or make a key that includes it." : "The key works, but it shows no location. Import the location in the Google Business tool first.";
    if (b.action === "list") return list.length ? say({ ok: true, choices: list.map(x => ({ id: x.id, name: x.name, note: cs ? x.domains.join(", ") : x.address })) }) : no(empty, 422);
    const want = b.action === "test" ? (cs ? old.brand : old.location_id) : str(b.choice, 200), hit = list.find(x => x.id === want), ok = !!hit;
    if (b.action === "test") {
      const msg = ok ? "Connected." : cs ? "The key works, but the chosen brand is no longer there. Choose it again." : "The key works, but the chosen location is no longer there. Choose it again.";
      await noteTest(g.admin, site, [kind], { ok, msg, address: url }); return say({ ok, message: msg });
    }
    if (!hit) return no(cs ? "Choose the brand." : "Choose the location.");
    if (typed) { const d = await dropKeys(g.admin, site, g.user.id, [kind]); if (d) return dbFail(d); }          // never an old key next to a new address
    const e = (await writeTool(g.admin, site, tool, cs ? { url, brand: hit.id, name: hit.name } : { url, location_id: hit.id, name: hit.name }))
      || (typed ? await saveKeys(g.admin, site, g.user.id, [[kind, typed]], { ok: true, msg: "Connected.", address: url }) : null);
    if (e) return dbFail(e); if (!typed) await noteTest(g.admin, site, [kind], { ok: true, msg: "Connected.", address: url });
    return say({ ok: true, message: `Connected to ${name}: ${hit.name}.` });
  } catch (e) {
    const t = e instanceof ToolError ? e : new ToolError("That did not work. Try again in a minute.");
    if (b.action === "test") await noteTest(g.admin, site, [kind], { ok: false, msg: t.message.slice(0, 300), address: url });
    return no(t.message, t.status, { code: t.code });
  }
}
