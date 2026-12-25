// SERVER ONLY (API routes). Same format as seo_agent/vault.py: "v1." + base64url(nonce12 || ciphertext || tag16), AAD = "<site>|<kind>".
// Never import this from a "use client" file; never return what decrypt() gives to the browser.
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
export const KINDS = ["wp_user", "wp_app_password", "ftp_host", "ftp_user", "ftp_password", "cms_key", "cms_secret", "citestream_key", "gmb_key"] as const;
export type Kind = (typeof KINDS)[number];
function key(): Buffer {
  const raw = (process.env.SEO_VAULT_KEY || "").trim();
  let k: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) k = Buffer.from(raw, "hex");
  else k = Buffer.from(raw.replace(/\+/g, "-").replace(/\//g, "_"), "base64url");
  if (!raw || k.length !== 32) throw new Error("vault key missing or invalid");
  return k;
}
export const vaultConfigured = () => { try { key(); return true; } catch { return false; } };
export function encryptSecret(plain: string, site: string, kind: Kind): string {
  if (!KINDS.includes(kind)) throw new Error("unknown kind");
  if (!plain || plain.length > 4096) throw new Error("bad value");
  const nonce = randomBytes(12); const c = createCipheriv("aes-256-gcm", key(), nonce);
  c.setAAD(Buffer.from(`${site}|${kind}`));
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return "v1." + Buffer.concat([nonce, ct, c.getAuthTag()]).toString("base64url");
}
export function decryptSecret(token: string, site: string, kind: Kind): string {
  if (!token.startsWith("v1.")) throw new Error("bad format");
  const raw = Buffer.from(token.slice(3), "base64url"); if (raw.length < 29) throw new Error("bad format");
  const d = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12)); d.setAAD(Buffer.from(`${site}|${kind}`));
  d.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString("utf8");
}
