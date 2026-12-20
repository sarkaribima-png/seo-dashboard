import { NextResponse } from "next/server";
import { adminClient, canCreateSites, rateLimited, userFromRequest } from "@/lib/serverAuth";
import { runCheck, type Cfg } from "@/lib/conncheck";
import { encryptSecret, vaultConfigured, type Kind } from "@/lib/vault";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const slug = (d: string) => d.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").split(".")[0].replace(/[^a-z0-9]/g, "").slice(0, 20);
const clean = (v: any, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : "");

// POST: create the site, make the caller its owner, check the connection again on the server and save the logins encrypted.
// Logins are saved only if the check passes, unless the person explicitly chose "save anyway". Plaintext is never returned.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (rateLimited("create:" + user.id, 10)) return NextResponse.json({ error: "Too many attempts. Wait a few minutes." }, { status: 429 });
  const admin = adminClient();
  if (!admin) return NextResponse.json({ error: "The dashboard is not set up to add sites yet (server key missing). Ask your developer once; you will not need to again." }, { status: 501 });
  if (!vaultConfigured()) return NextResponse.json({ error: "Secure storage for passwords is not set up yet (SEO_VAULT_KEY). Ask your developer once; you will not need to again." }, { status: 501 });
  if (!(await canCreateSites(admin, user.id))) return NextResponse.json({ error: "You do not have permission to add sites." }, { status: 403 });
  let b: any; try { b = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }

  const type = b.type; if (!["wordpress", "html", "php"].includes(type)) return NextResponse.json({ error: "Choose the type of website." }, { status: 400 });
  const d = clean(b.domain, 253).toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return NextResponse.json({ error: "Enter the domain, for example drashishkhareplasticsurgeon.com" }, { status: 400 });
  const id = slug(d); if (!id) return NextResponse.json({ error: "Could not make an id from this domain." }, { status: 400 });
  const ex = await admin.from("sites").select("id").eq("id", id).maybeSingle();
  if (ex.data) return NextResponse.json({ error: `A site with id "${id}" already exists.` }, { status: 409 });

  const base = "https://" + d;
  const cfg: Cfg = { type, base, wp_user: clean(b.wp_user, 100), wp_app_password: clean(b.wp_app_password, 200), ftp_protocol: ["ftp", "ftps", "sftp"].includes(b.ftp_protocol) ? b.ftp_protocol : "ftp",
    ftp_host: clean(b.ftp_host, 255), ftp_user: clean(b.ftp_user, 100), ftp_password: clean(b.ftp_password, 200), ftp_port: Number.isInteger(b.ftp_port) ? b.ftp_port : undefined,
    ftp_root: clean(b.ftp_root, 100) || "public_html", blog_path: clean(b.blog_path, 100) || "blog", template_url: clean(b.template_url, 500) };
  const test = await runCheck(cfg);
  if (!test.ok && !b.save_anyway) return NextResponse.json({ error: test.summary, fix: test.fix, steps: test.steps, needs_override: true }, { status: 422 });

  const niche = b.niche === "general" ? "general" : "medical"; const reviewer = clean(b.reviewer, 100);
  const row: any = { id, domain: d, type: type === "wordpress" ? "wordpress" : "static", mode: "dry-run", daily_page_limit: 1, gsc_property: clean(b.gsc, 300) || base + "/", wp_base: base,
    secrets_prefix: id.toUpperCase(), niche, profile: niche, active: true, posts_per_day: [0, 1, 2, 3].includes(b.posts_per_day) ? b.posts_per_day : 1, autopilot: b.autopilot !== false };
  if (type !== "wordpress") Object.assign(row, { ftp_protocol: cfg.ftp_protocol, ftp_root: cfg.ftp_root, blog_path: cfg.blog_path, template_url: cfg.template_url || null, ftp_port: cfg.ftp_port ?? null,
    ...(type === "php" ? { post_ext: "php", template_mode: "rendered" } : {}) });
  if (niche === "medical") row.banned_terms = ["best plastic surgeon", "best doctor", "guaranteed results", "100% safe", "painless", "no risk", "permanent results"];
  if (reviewer) { row.reviewer_required = true; row.reviewer_name = reviewer; }

  const ins = await admin.from("sites").insert(row);
  if (ins.error) return NextResponse.json({ error: "Could not save the site." }, { status: 500 });
  const undo = async () => { await admin.from("sites").delete().eq("id", id); };
  const mem = await admin.from("site_members").insert({ user_id: user.id, site_id: id, role: "owner", created_by: user.id });
  if (mem.error) { await undo(); return NextResponse.json({ error: "Could not save the site." }, { status: 500 }); }

  const secrets: [Kind, string | undefined][] = type === "wordpress"
    ? [["wp_user", cfg.wp_user], ["wp_app_password", cfg.wp_app_password!.replace(/\s+/g, "")]]
    : [["ftp_host", cfg.ftp_host], ["ftp_user", cfg.ftp_user], ["ftp_password", cfg.ftp_password]];
  const now = new Date().toISOString();
  try {
    const rows = secrets.filter(([, v]) => v).map(([kind, v]) => ({ site_id: id, kind, ciphertext: encryptSecret(v!, id, kind), updated_by: user.id, updated_at: now,
      last_test_at: now, last_test_ok: test.ok && test.verified === "full" ? true : test.ok ? null : false, last_test_msg: test.summary }));
    const up = await admin.from("site_credentials").upsert(rows, { onConflict: "site_id,kind" });
    if (up.error) throw new Error("db");
    await admin.from("vault_audit").insert(rows.map(r => ({ site_id: id, kind: r.kind, action: "put", actor: user.id, ok: true })));
  } catch { await undo(); return NextResponse.json({ error: "Could not store the login safely, so nothing was saved. Try again." }, { status: 500 }); }

  return NextResponse.json({ ok: true, id, domain: d, connection: test.summary, tested: test.ok, verified: test.verified,
    next: ["Search Console: add seo-agent@seo-agent-512716.iam.gserviceaccount.com as a Restricted user on " + row.gsc_property + " (this needs your Google login)."] }, { headers: { "Cache-Control": "no-store" } });
}
