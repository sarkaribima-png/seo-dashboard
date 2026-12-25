// SERVER ONLY. Talking to the owner's other tools (CiteStream, Google Business tool) and hosted platforms: the saved key, and a fetch that can never be pointed at a private address.
import { publicIp } from "@/lib/conncheck";
import { decryptSecret, type Kind } from "@/lib/vault";
import { adminClient } from "@/lib/serverAuth";
/** The saved key of a site, or null. SERVER ONLY: never return it to the browser. */
export async function siteSecret(site: string, kind: Kind): Promise<string | null> {
  const r = await adminClient()?.from("site_credentials").select("ciphertext").eq("site_id", site).eq("kind", kind).maybeSingle();
  if (!r?.data?.ciphertext) return null;
  try { return decryptSecret(r.data.ciphertext, site, kind); } catch { return null; }
}
export class OutsideError extends Error {}
/** https only, public addresses only, no redirects, 25 s. Throws OutsideError with a plain sentence. */
export async function safeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let u: URL; try { u = new URL(url); } catch { throw new OutsideError("That address does not look right."); }
  if (u.protocol !== "https:" || u.username || u.password) throw new OutsideError("The address must start with https://");
  const g = await publicIp(u.hostname); if (!g.ip) throw new OutsideError(g.why || "That address cannot be reached.");
  let r: Response;
  try { r = await fetch(u, { ...init, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(25_000) }); }
  catch { throw new OutsideError(`${u.hostname} did not answer. Check that it is online.`); }
  if (r.status >= 300 && r.status < 400) throw new OutsideError(`${u.hostname} sends visitors to another address. Use the final address.`);
  return r;
}
