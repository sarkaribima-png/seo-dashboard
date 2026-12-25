import { dbFail, gate, no, readTools, say, shownMsg } from "@/lib/toolStore";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET ?site= : what is connected for one website. Says which keys are saved and how their last test went; never a key.
export async function GET(req: Request) {
  const site = new URL(req.url).searchParams.get("site") || "", g = await gate(req, site, "conn", 120); if (g.stop) return g.stop;
  const [s, c, t] = await Promise.all([g.admin.from("sites").select("id,domain,type,cms,wp_base,ftp_protocol,ftp_port,niche,profile").eq("id", site).maybeSingle(),
    g.admin.from("site_credentials").select("kind,updated_at,last_test_at,last_test_ok,last_test_msg").eq("site_id", site), readTools(g.admin, site)]);
  const e = s.error || c.error || t.error; if (e) return dbFail(e); if (!s.data) return no("We could not find this website.", 404);
  return say({ site: s.data, tools: t.tools, keys: (c.data || []).map((k: any) => ({ kind: k.kind, updated_at: k.updated_at, last_test_at: k.last_test_at, last_test_ok: k.last_test_ok, last_test_msg: shownMsg(k.last_test_msg) })) });
}
