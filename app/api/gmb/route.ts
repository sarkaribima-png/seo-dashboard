import { LOCAL_DO, plainOf } from "@/lib/localTools";
import { isMedical } from "@/lib/owner";
import { bodyOf, dbFail, gate, keyFor, no, readTools, say, str, toolAddress } from "@/lib/toolStore";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST { site, do: <one of LOCAL_DO>, ... } -> { data }. Only these fixed jobs exist; the names of the tool's own actions are not accepted here.
export async function POST(req: Request) {
  const b = await bodyOf(req); const site = str(b?.site, 64), g = await gate(req, site, "gmb", 150); if (g.stop) return g.stop;
  const what = str(b.do, 40); if (!Object.prototype.hasOwnProperty.call(LOCAL_DO, what)) return no("That action is not allowed from here.", 403);
  const [t, s] = await Promise.all([readTools(g.admin, site), g.admin.from("sites").select("*").eq("id", site).maybeSingle()]); if (t.error || s.error) return dbFail(t.error || s.error); if (!s.data) return no("We could not find this website.", 404);
  const c = t.tools.gmb, url = toolAddress(c?.url); if (!c || !url || !c.location_id) return no("The Google Business tool is not connected for this website yet.", 409, { not_connected: true });
  const key = await keyFor(g.admin, site, "gmb_key", url); if (!key) return no("The key of the Google Business tool has to be entered again on the Connections page.", 409, { not_connected: true });
  try { return say({ data: await LOCAL_DO[what]({ url, key, location: c.location_id, site: s.data, medical: isMedical(s.data), admin: g.admin }, b) }); }
  catch (e) { const p = plainOf(e); return no(p.message, p.status, { code: p.code }); }
}
