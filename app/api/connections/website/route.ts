import { runCheck, type Cfg, type CheckResult } from "@/lib/conncheck";
import { checkCms, cleanCms, cmsAddress, cmsKeys, cmsSecrets, type Cms } from "@/lib/cmscheck";
import { siteSecret } from "@/lib/outside";
import { bodyOf, dbFail, dropKeys, gate, keyFor, no, noteTest, saveKeys, say, str } from "@/lib/toolStore";
import type { Kind } from "@/lib/vault";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST { site, action: "test" | "save", ... } : the login of the website itself. "test" checks what is saved; "save" checks what was typed first and stores it only when it works.
export async function POST(req: Request) {
  const b = await bodyOf(req); const site = str(b?.site, 64), g = await gate(req, site, "connsite", 30); if (g.stop) return g.stop;
  if (b.action !== "test" && b.action !== "save") return no("Bad request.");
  const r = await g.admin.from("sites").select("*").eq("id", site).maybeSingle(); if (r.error) return dbFail(r.error); if (!r.data) return no("We could not find this website.", 404);
  const row: any = r.data, saving = b.action === "save", domain = String(row.domain || "");
  const status = (t: CheckResult) => (t.ok ? (t.verified === "full" ? true : null) : false);

  if (row.type === "cms") {
    const c = cleanCms(saving ? { ...b.cms, platform: row.cms?.platform || b.cms?.platform } : row.cms); if (c.error !== undefined) return no(c.error);
    const cms: Cms = c.cms, address = cmsAddress(cms, domain); let k = cmsKeys(b); const typed = !!(k.key || k.secret);
    if (!saving || !typed) {                                  // the saved key, and only for the address it was saved for
      const [key, secret] = await Promise.all([keyFor(g.admin, site, "cms_key", address), keyFor(g.admin, site, "cms_secret", address)]);
      if (!(cms.platform === "webhook" ? secret : key)) return no(saving ? "The address is new, or no key is saved for it. Enter the key again: a saved key is never sent to another address." : "Enter the key again and save. The saved key does not belong to this address.", 409, { need_key: true });
      k = { key: key || "", secret: secret || "" };
    }
    const t = await checkCms(cms, k, domain), kinds: Kind[] = ["cms_key", "cms_secret"];
    if (!saving) { await noteTest(g.admin, site, kinds, { ok: status(t), msg: t.summary, address }); return say(t); }
    if (!t.ok) return say({ ...t, error: t.summary }, 422);
    const list = cmsSecrets(cms.platform, k), gone = kinds.filter(x => !list.some(([y]) => y === x));
    if (typed) {                                              // first the keys go, then the address moves, then the new keys come: a stop half-way never pairs an old key with a new address
      const d = await dropKeys(g.admin, site, g.user.id, kinds); if (d) return dbFail(d);
    }
    const u = await g.admin.from("sites").update({ cms }).eq("id", site); if (u.error) return dbFail(u.error);
    if (typed) { const e = await saveKeys(g.admin, site, g.user.id, list, { ok: status(t), msg: t.summary, address }); if (e) return dbFail(e); }
    else await noteTest(g.admin, site, kinds.filter(x => !gone.includes(x)), { ok: status(t), msg: t.summary, address });
    return say({ ...t, saved: true });
  }

  const wp = row.type === "wordpress", base = String(row.wp_base || "https://" + domain);
  const kinds: Kind[] = wp ? ["wp_user", "wp_app_password"] : ["ftp_host", "ftp_user", "ftp_password"];
  const v: Record<string, string> = {};
  if (saving) for (const k of kinds) v[k] = k.endsWith("password") && typeof b[k] === "string" ? b[k].slice(0, 200) : str(b[k], 255);
  else {
    // the website address of a WordPress site can be edited in the browser: the login only goes to the site's own domain
    const bare = (h: string) => h.toLowerCase().replace(/^www\./, ""); let host = ""; try { host = new URL(base).hostname; } catch { /* refused below */ }
    if (wp && bare(host) !== bare(domain) && !(await keyFor(g.admin, site, "wp_app_password", base))) return no("The address of this website does not match its domain. Enter the login again and save.", 409, { need_key: true });
    for (const k of kinds) v[k] = (await siteSecret(site, k)) || "";
  }
  if (kinds.some(k => !v[k])) return no(saving ? "Fill in every field." : "No complete login is saved here yet. Enter it below and press “Check and save”.", saving ? 400 : 409, { need_key: true });
  if (wp) v.wp_app_password = v.wp_app_password.replace(/\s+/g, "");
  const proto = saving && ["ftp", "ftps", "sftp"].includes(b.ftp_protocol) ? b.ftp_protocol : row.ftp_protocol || "ftp", port = saving ? (Number.isInteger(b.ftp_port) && b.ftp_port > 0 && b.ftp_port < 65536 ? b.ftp_port : null) : row.ftp_port;
  const cfg: Cfg = { type: wp ? "wordpress" : "html", base, ftp_protocol: proto, ftp_port: port || undefined, ftp_root: row.ftp_root ?? undefined, blog_path: row.blog_path ?? undefined, ...v };
  const t = await runCheck(cfg), address = wp ? base : v.ftp_host;
  if (!saving) { await noteTest(g.admin, site, kinds, { ok: status(t), msg: t.summary, address }); return say(t); }
  if (!t.ok) return say({ ...t, error: t.summary }, 422);
  if (!wp) { const u = await g.admin.from("sites").update({ ftp_protocol: proto, ftp_port: port }).eq("id", site); if (u.error) return dbFail(u.error); }
  const e = await saveKeys(g.admin, site, g.user.id, kinds.map(k => [k, v[k]] as [Kind, string]), { ok: status(t), msg: t.summary, address });
  return e ? dbFail(e) : say({ ...t, saved: true });
}
