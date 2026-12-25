import { NextResponse } from "next/server";
import { adminClient, canCreateSites, isMember, rateLimited, userFromRequest } from "@/lib/serverAuth";
import { runCheck, type Cfg } from "@/lib/conncheck";
import { checkCms, cleanCms, cmsKeys } from "@/lib/cmscheck";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST { cfg, site_id? }  ->  { ok, summary, steps[], fix, verified }.  Credentials in the body are used for this one check and never stored or echoed.
// Only the plain-English result goes back. If site_id is given the caller must belong to that site; otherwise they must be allowed to add sites.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (rateLimited("tc:" + user.id)) return NextResponse.json({ error: "Too many checks in a short time. Wait a few minutes and try again." }, { status: 429 });
  let body: any; try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }
  const c = body?.cfg || {};
  if (!["wordpress", "html", "php", "cms"].includes(c.type)) return NextResponse.json({ error: "Choose the type of website." }, { status: 400 });
  const admin = adminClient();
  const allowed = body.site_id ? await isMember(admin, user.id, String(body.site_id)) : await canCreateSites(admin, user.id);
  if (!allowed) return NextResponse.json({ error: "You do not have access to add or change sites." }, { status: 403 });
  const str = (v: any, n = 300) => (typeof v === "string" ? v.slice(0, n) : undefined);
  if (c.type === "cms") {
    const d = String(str(c.domain, 253) || "").toLowerCase(); if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return NextResponse.json({ error: "Enter the domain, for example example.com" }, { status: 400 });
    const cms = cleanCms(c.cms); if (cms.error !== undefined) return NextResponse.json({ error: cms.error }, { status: 400 });
    return NextResponse.json(await checkCms(cms.cms, cmsKeys(c), d), { headers: { "Cache-Control": "no-store" } });
  }
  const cfg: Cfg = {
    type: c.type, base: str(c.base), wp_user: str(c.wp_user, 100), wp_app_password: str(c.wp_app_password, 200),
    ftp_protocol: ["ftp", "ftps", "sftp"].includes(c.ftp_protocol) ? c.ftp_protocol : "ftp", ftp_host: str(c.ftp_host, 255), ftp_user: str(c.ftp_user, 100),
    ftp_password: str(c.ftp_password, 200), ftp_port: Number.isInteger(c.ftp_port) && c.ftp_port > 0 && c.ftp_port < 65536 ? c.ftp_port : undefined,
    ftp_root: str(c.ftp_root, 100), blog_path: str(c.blog_path, 100), template_url: str(c.template_url, 500),
  };
  const r = await runCheck(cfg);
  return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
}
