import { canCreateSites, adminClient, mayActOnSite, rateLimited, userFromRequest } from "@/lib/serverAuth";
import { PlatformError, cleanCms, cmsKeys, keysMissing, sendWebhookTest, webflowCollections, webflowFields, webflowSites } from "@/lib/cmscheck";
import { OutsideError } from "@/lib/outside";
import { SITE_ID, bodyOf, keyFor, no, say, str } from "@/lib/toolStore";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Helpers of the platform form: the lists to choose from in Webflow, and a test event for a webhook. Keys are used once and never stored or returned.
// With `site` a key that is saved for that website is used when the field was left empty.
export async function POST(req: Request) {
  const user = await userFromRequest(req); if (!user) return no("Please sign in again.", 401);
  if (rateLimited("plat:" + user.id, 40)) return no("Too many requests in a short time. Wait a few minutes and try again.", 429);
  const b = await bodyOf(req); if (!b) return no("Bad request.");
  const site = str(b.site, 64), admin = adminClient();
  if (site ? !SITE_ID.test(site) || site === "all" || !(await mayActOnSite(req, user.id, site)) : !(await canCreateSites(admin, user.id))) return no("You do not have access to add or change websites.", 403);
  const k = cmsKeys(b), saved = async (kind: "cms_key" | "cms_secret", address: string) => (site && admin ? (await keyFor(admin as any, site, kind, address)) || "" : "");
  try {
    if (b.action === "webhook_test") {
      const c = cleanCms({ platform: "webhook", url: b.url }); if (c.error !== undefined) return no(c.error);
      const secret = k.secret || (await saved("cms_secret", c.cms.url!)), miss = keysMissing("webhook", { key: "", secret });
      return miss ? no(miss) : say(await sendWebhookTest(c.cms.url!, secret, str(b.domain, 253)));
    }
    if (!["webflow_sites", "webflow_collections", "webflow_fields"].includes(b.action)) return no("Bad request.");
    const token = k.key || (await saved("cms_key", "api.webflow.com")); if (!token) return no("Paste the Webflow API token first.");
    if (b.action === "webflow_sites") return say({ sites: await webflowSites(token) });
    if (b.action === "webflow_collections") return say({ collections: await webflowCollections(token, str(b.webflow_site, 40)) });
    return say(await webflowFields(token, str(b.collection_id, 40), str(b.body_field, 100)));
  } catch (e) {
    if (e instanceof PlatformError) return no([e.message, e.fix].filter(Boolean).join(" "), 422);
    return no(e instanceof OutsideError ? e.message : "That did not work. Try again in a minute.", 502);
  }
}
