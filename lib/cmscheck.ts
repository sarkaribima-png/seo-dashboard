// SERVER ONLY. Hosted platforms (sites.type = "cms"): tidy the settings, and check a key without changing anything on the platform. The publishing side is agent/seo_agent/cms.py.
import { createHmac } from "crypto";
import { OutsideError, safeFetch } from "@/lib/outside";
import { publicIp, scrub, type CheckResult, type Step } from "@/lib/conncheck";
import type { Kind } from "@/lib/vault";

export const PLATFORMS = ["shopify", "ghost", "webflow", "webhook"] as const;
export type Platform = (typeof PLATFORMS)[number];
export type Cms = { platform: Platform; shop?: string; blog?: string; author?: string; host?: string; collection_id?: string; body_field?: string; url?: string; url_pattern?: string };
export const SHOPIFY_VERSION = process.env.SHOPIFY_API_VERSION || "2026-10";      // same as cms.py
const WEBFLOW = "https://api.webflow.com/v2";
const s = (v: any, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const httpsUrl = (v: string) => { try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes("."); } catch { return false; } };

/** Only known fields come through; a key can never end up in sites.cms. */
export function cleanCms(b: any): { cms?: Cms; error?: string } {
  const p = b?.platform as Platform;
  if (p === "shopify") {
    let shop = s(b.shop).toLowerCase().replace(/^https?:\/\//, ""); shop = shop.match(/^admin\.shopify\.com\/store\/([a-z0-9-]+)/)?.[1] || shop.replace(/\/.*$/, "");
    if (/^[a-z0-9][a-z0-9-]*$/.test(shop)) shop += ".myshopify.com";
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) return { error: "Enter the Shopify address that ends in .myshopify.com. In Shopify you find it under Settings, Domains." };
    return { cms: { platform: p, shop, ...(s(b.blog) ? { blog: s(b.blog) } : {}), ...(s(b.author) ? { author: s(b.author, 100) } : {}) } };
  }
  if (p === "ghost") {
    const host = s(b.host).toLowerCase().replace(/^https?:\/\//, "").replace(/\/ghost(\/.*)?$/, "").replace(/[/#?]+$/, "");
    if (host && !/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[a-z0-9_-]+)*$/.test(host)) return { error: "The Ghost address should look like yourname.ghost.io or www.example.com." };
    return { cms: { platform: p, ...(host ? { host } : {}) } };
  }
  if (p === "webflow") {
    const id = s(b.collection_id), body = s(b.body_field, 100);
    if (!/^[0-9a-fA-F]{24}$/.test(id)) return { error: "Choose the Webflow collection where new posts belong." };
    return { cms: { platform: p, collection_id: id, ...(/^[A-Za-z0-9_-]+$/.test(body) ? { body_field: body } : {}) } };
  }
  if (p === "webhook") {
    const url = s(b.url, 1000), pat = s(b.url_pattern, 500);
    if (!httpsUrl(url)) return { error: "Enter the webhook address. It must start with https://" };
    if (pat && !(httpsUrl(pat.replace("{slug}", "x")) && pat.includes("{slug}"))) return { error: "The pattern of your post addresses must start with https:// and contain {slug}, for example https://www.example.com/blog/{slug}" };
    return { cms: { platform: p, url, ...(pat ? { url_pattern: pat } : {}) } };
  }
  return { error: "Choose the platform of the website." };
}
/** The address a saved key belongs to. */
export const cmsAddress = (c: Cms, domain: string) => c.platform === "shopify" ? c.shop! : c.platform === "ghost" ? c.host || domain : c.platform === "webflow" ? "api.webflow.com" : c.url!;
export const isShopToken = (v: string) => /^shp(at|ca|ua|pa)_/.test(v);      // a permanent Admin API token, same rule as cms.py; shpss_ is an app secret
export type Keys = { key: string; secret: string };
export const cmsKeys = (b: any): Keys => ({ key: s(b?.key, 2000).replace(/\s+/g, ""), secret: s(b?.secret, 2000).replace(/\s+/g, "") });
export function keysMissing(p: Platform, k: Keys): string {
  if (p === "shopify" && k.key.startsWith("shpss_")) return "That is the Client secret. It belongs in the second field; the first field is for the Client ID.";
  if (p === "shopify") return isShopToken(k.key) || (k.key && k.secret) ? "" : "Enter the Client ID and the Client secret, or a permanent Admin API token.";
  if (p === "ghost") return /^[0-9a-f]{24}:[0-9a-f]{64}$/i.test(k.key) ? "" : "Paste the whole Admin API key. It has two parts with a colon in the middle. The Content API key does not work here.";
  if (p === "webflow") return k.key ? "" : "Paste the Webflow API token.";
  return k.secret.length >= 16 ? "" : "The signing key needs at least 16 characters. Press “Make a new signing key”.";
}
export const cmsSecrets = (p: Platform, k: Keys): [Kind, string][] => ([["cms_key", p === "webhook" ? "" : k.key], ["cms_secret", p === "webhook" || (p === "shopify" && !isShopToken(k.key)) ? k.secret : ""]] as [Kind, string][]).filter(x => x[1]);

const bad = (summary: string, fix: string, steps: Step[] = []): CheckResult => ({ ok: false, summary, fix, steps, verified: "full" });
const good = (summary: string, steps: Step[], verified: "full" | "partial" = "full"): CheckResult => ({ ok: true, summary, fix: "", steps, verified });
async function call(url: string, init: RequestInit = {}): Promise<{ status: number; json: any }> {
  const r = await safeFetch(url, init); let json: any = null; try { json = JSON.parse((await r.text()).slice(0, 2_000_000)); } catch { /* not JSON */ }
  return { status: r.status, json };
}

// ---------------------------------------------------------------- Shopify
async function checkShopify(c: Cms, k: Keys): Promise<CheckResult> {
  const steps: Step[] = []; let token = k.key;
  if (!isShopToken(k.key)) {
    const r = await call(`https://${c.shop}/admin/oauth/access_token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "client_credentials", client_id: k.key, client_secret: k.secret }).toString() });
    const why = JSON.stringify(r.json || {});
    if (/shop_not_permitted/.test(why)) return bad("Shopify says this app and this shop belong to different organizations.", "Create the app in the Dev Dashboard of the same organization that owns the shop. The shop owner should do this signed in to his own account.");
    if (/app_not_installed/.test(why)) return bad("The app is not installed in this shop yet.", "In the Dev Dashboard open the app and press “Install app”, choose this shop, then test again.");
    if (/application_cannot_be_found/.test(why)) return bad("Shopify does not know this Client ID.", "Copy the Client ID from the app’s Settings page in the Dev Dashboard. It is not the number in the page address.");
    if (r.status === 404) return bad("There is no Shopify shop at this address.", "Check the .myshopify.com address under Settings, Domains in Shopify.");
    token = String(r.json?.access_token || "");
    if (r.status >= 400 || !token) return bad(`Shopify did not accept the Client ID and Client secret (code ${r.status}).`, "Copy both again from the app’s Settings page in the Dev Dashboard.");
    steps.push({ name: "Sign in", ok: true, detail: "Shopify accepted the Client ID and secret." });
  }
  const q = await call(`https://${c.shop}/admin/api/${SHOPIFY_VERSION}/graphql.json`, { method: "POST", headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token }, body: JSON.stringify({ query: "{ shop { name } currentAppInstallation { accessScopes { handle } } blogs(first: 50) { nodes { handle title } } }" }) });
  if (q.status === 401 || q.status === 403) return bad(`Shopify refused the key (code ${q.status}).`, "Copy the Admin API access token again, or use the Client ID and secret of an app instead.", steps);
  if (q.status === 404) return bad("There is no Shopify shop at this address.", "Check the .myshopify.com address under Settings, Domains in Shopify.", steps);
  const errs = JSON.stringify(q.json?.errors || "");
  if (/THROTTLED/.test(errs) || q.status === 429) return bad("Shopify is busy.", "Wait a minute and test again.", steps);
  const scopes: string[] = (q.json?.data?.currentAppInstallation?.accessScopes || []).map((x: any) => String(x?.handle)), blogs = q.json?.data?.blogs?.nodes;
  if (scopes.length && !scopes.includes("write_content") && !scopes.includes("write_online_store_pages")) return bad("The key works, but the app is not allowed to write blog posts.", "Give the app the scope write_content, release the new version, and accept the new permission in the shop.", [...steps, { name: "Permission", ok: false, detail: "write_content is missing." }]);
  if (!Array.isArray(blogs)) return bad("Shopify answered, but the blogs of this shop could not be read.", "Give the app the scopes read_content and write_content, release the new version, and accept the new permission in the shop.", steps);
  if (scopes.length) steps.push({ name: "Permission", ok: true, detail: "The app may write blog posts." });
  const want = (c.blog || "").toLowerCase(), hit = want ? blogs.find((b: any) => [String(b.handle).toLowerCase(), String(b.title).toLowerCase()].includes(want)) : blogs[0];
  if (!hit) return bad(want ? `There is no blog called “${c.blog}” in this shop.` : "This shop has no blog yet.", want ? `Use one of these names: ${blogs.slice(0, 8).map((b: any) => b.title).join(", ") || "none found"}.` : "In Shopify open Content, Blog posts, Manage blogs and add a blog.", [...steps, { name: "Blog", ok: false, detail: "Not found." }]);
  steps.push({ name: "Blog", ok: true, detail: `New posts go to the blog “${hit.title}”.` });
  return good("Connected to Shopify.", steps);
}

// ---------------------------------------------------------------- Ghost
export function ghostToken(key: string, now = Math.floor(Date.now() / 1000)) {
  const [kid, sec] = key.split(":"), b = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b({ alg: "HS256", typ: "JWT", kid }) + "." + b({ iat: now, exp: now + 300, aud: "/admin/" });
  return head + "." + createHmac("sha256", Buffer.from(sec, "hex")).update(head).digest("base64url");
}
async function checkGhost(c: Cms, k: Keys, domain: string): Promise<CheckResult> {
  const r = await call(`https://${c.host || domain}/ghost/api/admin/posts/?limit=1&fields=id`, { headers: { Authorization: "Ghost " + ghostToken(k.key), "Accept-Version": "v5.0" } });
  if (r.status === 401 || r.status === 403) return bad(`Ghost refused the key (code ${r.status}).`, "In Ghost open Settings, Integrations, your custom integration, and copy the Admin API key again (not the Content API key).");
  if (r.status === 404 || !Array.isArray(r.json?.posts)) return bad("This address answered, but not like a Ghost website.", "Enter the address where you sign in to Ghost, for example yourname.ghost.io.");
  return good("Connected to Ghost.", [{ name: "Sign in", ok: true, detail: "Ghost accepted the key and shows the posts." }]);
}

// ---------------------------------------------------------------- Webflow
export type WfField = { slug: string; name: string; type: string; required: boolean; use: string };
export class PlatformError extends Error { constructor(message: string, public fix = "") { super(message); } }
async function webflow(path: string, token: string, need: string) {
  const r = await call(WEBFLOW + path, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (r.status === 401) throw new PlatformError("Webflow refused the token (code 401).", "Make a new token under Site settings, Apps & integrations, API access, and paste it here.");
  if (r.status === 403) throw new PlatformError("The Webflow token is not allowed to do this (code 403).", `Make a new token and give it ${need}.`);
  if (r.status === 404) throw new PlatformError("Webflow does not find this for your token.", "Load the list again and choose the site and the collection.");
  if (r.status === 429) throw new PlatformError("Webflow is busy.", "Wait a minute and try again.");
  if (r.status >= 400 || !r.json) throw new PlatformError(`Webflow could not answer (code ${r.status}).`, "Try again in a minute.");
  return r.json;
}
export async function webflowSites(token: string) {
  return ((await webflow("/sites", token, "“Sites: read”")).sites || []).map((x: any) => ({ id: String(x.id), name: String(x.displayName || x.shortName || x.id), domains: (x.customDomains || []).map((d: any) => String(d?.url || "")).filter(Boolean) }));
}
export async function webflowCollections(token: string, site: string) {
  if (!/^[0-9a-fA-F]{24}$/.test(site)) throw new PlatformError("Choose a Webflow site first.");
  return ((await webflow(`/sites/${site}/collections`, token, "“CMS: read and write”")).collections || []).map((x: any) => ({ id: String(x.id), name: String(x.displayName || x.slug), slug: String(x.slug || "") }));
}
/** Which fields the agent fills. The rules are the ones of cms.py _webflow_post. */
export async function webflowFields(token: string, id: string, bodyField = ""): Promise<{ fields: WfField[]; body: string; rich: { slug: string; name: string }[]; missing: string[] }> {
  if (!/^[0-9a-fA-F]{24}$/.test(id)) throw new PlatformError("Choose a collection first.");
  const list: any[] = (await webflow(`/collections/${id}`, token, "“CMS: read and write”")).fields || [], rich = list.filter(f => f.type === "RichText"), pic = list.find(f => f.type === "Image")?.slug;
  const body = bodyField ? rich.find(f => f.slug === bodyField)?.slug || "" : rich[0]?.slug || "";
  const use = (f: any) => f.slug === "name" ? "Title" : f.slug === "slug" ? "Address of the post" : f.slug === body ? "The article" : f.type === "PlainText" && ["meta-title", "seo-title"].includes(f.slug) ? "Title for Google"
    : f.type === "PlainText" && ["meta-description", "seo-description", "post-summary", "summary", "excerpt"].includes(f.slug) ? "Description for Google" : f.slug === pic ? "Main picture" : "";
  const fields = list.map(f => ({ slug: String(f.slug), name: String(f.displayName || f.slug), type: String(f.type), required: !!f.isRequired, use: use(f) }));
  return { fields, body, rich: rich.map(f => ({ slug: String(f.slug), name: String(f.displayName || f.slug) })), missing: fields.filter(f => f.required && !f.use).map(f => f.name) };
}
async function checkWebflow(c: Cms, k: Keys): Promise<CheckResult> {
  const f = await webflowFields(k.key, c.collection_id!, c.body_field), steps: Step[] = [{ name: "Token", ok: true, detail: "Webflow accepted the token and shows the collection." }];
  if (!f.body) return bad("This collection has no rich text field for the article.", "In Webflow open the collection settings and add a field of the type Rich text, or choose another collection.", [...steps, { name: "Article field", ok: false, detail: "Missing." }]);
  if (f.missing.length) return bad(`Webflow asks for fields we do not fill: ${f.missing.slice(0, 5).join(", ")}.`, "In the collection settings in Webflow switch off “Required” for these fields, then test again.", [...steps, { name: "Required fields", ok: false, detail: f.missing.slice(0, 5).join(", ") }]);
  return good("Connected to Webflow.", [...steps, { name: "Article field", ok: true, detail: `The article goes into “${f.fields.find(x => x.slug === f.body)?.name}”.` }, { name: "Permission to write", ok: true, detail: "Not tested, because a test would create a post. The token needs “CMS: read and write”." }], "partial");
}

// ---------------------------------------------------------------- Webhook
export const webhookHeaders = (body: string, secret: string, ts = String(Math.floor(Date.now() / 1000))) =>
  ({ "Content-Type": "application/json", "X-SEO-Timestamp": ts, "X-SEO-Signature": "sha256=" + createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex") });
export async function sendWebhookTest(url: string, secret: string, domain: string): Promise<CheckResult> {
  const body = JSON.stringify({ event: "test", id: "test", title: "Test from your SEO dashboard", slug: "test", html: "<p>This is a test. Do not publish it.</p>", meta_title: "Test", meta_description: "This is a test.", images: [], published_at: null, domain });
  try {
    const r = await call(url, { method: "POST", headers: webhookHeaders(body, secret), body });
    if (r.status >= 400) return bad(`Your webhook answered with an error (code ${r.status}).`, "Check that the scenario or Zap is switched on and accepts POST requests with JSON.");
    return good("The test arrived.", [{ name: "Test", ok: true, detail: `Your webhook answered with code ${r.status}. Look for an event called “test” there.` }]);
  } catch (e) { return outside(e); }
}
async function checkWebhook(c: Cms): Promise<CheckResult> {
  const g = await publicIp(new URL(c.url!).hostname);
  if (!g.ip) return bad(g.why || "This address cannot be reached.", "Copy the webhook address again.");
  return good("The address is fine. Send a test to see that it arrives.", [{ name: "Address", ok: true, detail: "A public https address." }, { name: "Delivery", ok: true, detail: "Not tested here. Use “Send test”." }], "partial");
}

const outside = (e: any): CheckResult => {
  if (e instanceof PlatformError) return bad(e.message, e.fix);
  if (e instanceof OutsideError) return bad(e.message, /another address/.test(e.message) ? "Enter the final address (with or without www). For Ghost this is often yourname.ghost.io." : "Check the address and try again.");
  return bad("The check did not finish.", "Try again in a minute.");
};
/** Reads only. Nothing is created or changed on the platform, and no key is in the answer. */
export async function checkCms(c: Cms, k: Keys, domain: string): Promise<CheckResult> {
  const miss = keysMissing(c.platform, k); if (miss) return bad(miss, "");
  let r: CheckResult;
  try { r = c.platform === "shopify" ? await checkShopify(c, k) : c.platform === "ghost" ? await checkGhost(c, k, domain) : c.platform === "webflow" ? await checkWebflow(c, k) : await checkWebhook(c); }
  catch (e) { r = outside(e); }
  const sec = [k.key, k.secret];
  return { ...r, summary: scrub(r.summary, sec), fix: scrub(r.fix, sec), steps: r.steps.map(x => ({ ...x, detail: scrub(x.detail, sec) })) };
}
