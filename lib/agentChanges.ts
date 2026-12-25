// The website agent's list, worked out from two tables: `proposals` holds the decision (that row is what gets applied), `tech_fixes` holds risk, reason and the live check. No data calls here.
export type Change = { key: string; id: number; kind: string; url: string; status: string; safe: boolean; manual: boolean; diff: Line[]; why: string; warn: string; review: boolean; reviewedBy: string; live: "yes" | "wait" | "no" | ""; undo: boolean; at: string; reason: string };
export type Line = { name: string; before: string; after: string };

// one word list for every kind of change; a kind that is not here still shows, under a name made from its code
const KINDS: Record<string, [string, string]> = {
  title_meta: ["Title and description for Google", "This is the text people see in Google before they click."],
  alt_text: ["Picture descriptions", "Google and people who cannot see the picture read this text."],
  social_tags: ["Preview when a page is shared", "WhatsApp, Facebook and others show this title, text and picture."],
  headings_fix: ["Headings", "Clear headings tell Google and readers what each part is about."],
  schema_add: ["Facts for Google", "Hidden labels that tell Google what the page is. They repeat only what the page already says."],
  schema: ["Facts for Google", "Hidden labels that tell Google what the page is. They repeat only what the page already says."],
  schema_repair: ["Broken facts for Google", "Google cannot read these hidden labels until they are repaired."],
  link_fix: ["Broken links", "Visitors and Google reach a dead end here."],
  link_add: ["Links between your pages", "Links help people and Google find the page."],
  internal_link: ["Links between your pages", "Links help people and Google find the page."],
  redirect_add: ["Send an old address to the right page", "People who open the old address land on a page that works."],
  noindex_add: ["Hide a page from Google", "The page stays on your website but disappears from Google."],
  noindex_remove: ["Let Google show a page", "Right now this page is hidden from Google."],
  canonical_set: ["Main address of a page", "Tells Google which address counts when a page has several."],
  viewport_add: ["Phone display", "Without it the page can look tiny on phones."],
  mixed_https: ["Secure links", "Browsers warn about files loaded without https."],
  robots_sitemap_line: ["Page list for Google", "Shows Google where the list of your pages is."],
  robots_unblock: ["Unblock Google", "Right now Google may not read these parts."],
  content_add: ["New section on a page", "Answers something the page does not cover yet."],
  manual: ["To do by hand", ""] };
export const kindName = (k: string) => KINDS[k]?.[0] || (k ? k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " ") : "Change");
export const kindWhy = (k: string) => KINDS[k]?.[1] || "";
// These are always read one by one, whatever the row says.
const READ_FIRST = new Set(["headings_fix", "link_fix", "link_add", "internal_link", "redirect_add", "noindex_add", "noindex_remove", "robots_unblock", "content_add", "manual"]);

const NAMES: Record<string, string> = { title: "Title", meta: "Description", description: "Description", image: "Picture", url: "Address", type: "Type", "og:title": "Title when shared", "og:description": "Text when shared", "og:image": "Picture when shared", "og:url": "Address when shared", "og:type": "Type when shared", from: "From", to: "To", anchor: "Words of the link", heading: "Heading", html: "Text" };
const nameOf = (k: string) => NAMES[k] || k.replace(/_/g, " ");
const plainHtml = (h: string) => h.replace(/<\/(p|h[1-6]|li|tr)>/gi, "\n").replace(/<li[^>]*>/gi, "• ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
const read = (v: any): any => { if (typeof v !== "string") return v ?? ""; const t = v.trim(); if (!/^[[{]/.test(t)) return v; try { return JSON.parse(t); } catch { return v; } };
const isObj = (v: any) => !!v && typeof v === "object" && !Array.isArray(v);
function text(v: any): string {
  if (v == null || v === "") return ""; if (typeof v !== "object") return String(v).replace(/\\n/g, "\n");
  if (Array.isArray(v)) return v.map(text).filter(Boolean).join("\n");
  if ("src" in v) return `${String(v.src).split("/").pop()}: ${v.alt || "no description"}`;
  return Object.entries(v).filter(([, x]) => x != null && x !== "").map(([k, x]) => (isObj(x) || Array.isArray(x) ? `${nameOf(k)}:\n${text(x)}` : `${nameOf(k)}: ${x}`)).join("\n");
}
// Two kinds are pure code; the owner reads what the code says instead.
const tagText = (kind: string, v: any) => typeof v !== "string" ? v : kind === "canonical_set" ? v.match(/href\s*=\s*["']([^"']+)/i)?.[1] || v : kind === "viewport_add" && /device-width/.test(v) ? "The page fits the width of the phone" : v;
/** Before and after of any kind of change, only what really differs. */
export function diffOf(kind: string, before: any, after: any): Line[] {
  const b = tagText(kind, read(before)), a = tagText(kind, read(after));
  if (isObj(a) && !["schema", "schema_add", "schema_repair"].includes(kind) && (isObj(b) || b === "")) {
    const keys = Array.from(new Set([...Object.keys(b || {}), ...Object.keys(a)]));
    const l = keys.map(k => ({ name: nameOf(k), before: text((b || {})[k]), after: text(a[k]) })).filter(x => x.before !== x.after); if (l.length) return l;
  }
  return [{ name: "", before: text(b).trim(), after: text(a).trim() }];
}
function proposalDiff(kind: string, p: any, f: any): Line[] {
  const o = p.old || {}, n = p.new || {};
  if (p.kind === "title_meta") return diffOf(kind, { title: o.title, meta: o.meta }, { title: n.title, meta: n.meta });
  if (p.kind === "alt_text") return diffOf(kind, o.images || "", n.images || f?.after);
  if (p.kind === "schema") return diffOf("schema", "", n.json_ld);
  if (p.kind === "internal_link") return [{ name: "New link", before: "", after: `“${n.anchor || ""}” to ${n.url || ""}${n.placement ? `\n${n.placement}` : ""}` }];
  if (p.kind === "content_add") return [{ name: n.heading || "", before: "", after: plainHtml(String(n.html || "")) }];
  if ("after" in n || "before" in n) return diffOf(kind, n.before ?? o.before, n.after);
  return f ? diffOf(kind, f.before, f.after) : diffOf(kind, o, n);
}
const reasonOf = (p: any, f: any) => String(f?.rationale || p?.reason || "").split(/\s\|\s(?:Risk|Confidence|Evidence):/)[0].trim();

/** `open` = the problems that are still there ("url|code"), or null when not known: a step to do by hand disappears once its problem is gone. */
export function changes(proposals: any[], fixes: any[], site: any, open: Set<string> | null): Change[] {
  const byP = new Map<number, any[]>(); for (const f of fixes) if (f.proposal_id) byP.set(f.proposal_id, [...(byP.get(f.proposal_id) || []), f]);
  const out: Change[] = proposals.map(p => {
    const fs = byP.get(p.id) || [], f = fs[0], kind = String(f?.fix_type || p.new?.fix_type || p.kind || ""), risks = [...fs.map(x => x.risk), p.new?.risk].filter(Boolean);
    const gate = !!site?.reviewer_required && ["title_meta", "alt_text", "content_add"].includes(p.kind);      // the same gate as on Fixes and Page changes; the database checks it again
    const live = p.status !== "applied" || !fs.length ? "" : fs.every(x => x.status === "verified") ? "yes" : fs.some(x => x.status === "failed") ? "no" : "wait";
    return { key: "p" + p.id, id: p.id, kind, url: String(p.page || f?.url || ""), status: p.status, safe: risks.length > 0 && risks.every(r => r === "SAFE") && !READ_FIRST.has(kind), manual: false, diff: proposalDiff(kind, p, f), why: reasonOf(p, f),
      warn: String(p.new?.review || ""), review: gate && !p.reviewed_at, reviewedBy: String(p.reviewed_by || ""), live, undo: p.status === "applied" && !!p.backup_id, at: String(p.applied_at || p.decided_at || p.created_at || ""), reason: String(p.status === "failed" ? p.reason || f?.reason || "" : live === "no" ? f?.reason || "" : "") };
  });
  const seen = new Set<string>();
  for (const f of fixes) { const k = `${f.url}|${f.code}`; if (!f.manual || ["rejected", "verified"].includes(f.status) || seen.has(k) || (open && !open.has(k))) continue; seen.add(k);
    out.push({ key: "f" + f.id, id: f.id, kind: "manual", url: f.url, status: "manual", safe: false, manual: true, diff: [{ name: "", before: text(f.before), after: text(f.after) }], why: String(f.rationale || ""), warn: "", review: false, reviewedBy: "", live: "", undo: false, at: String(f.created_at || ""), reason: "" }); }
  return out;
}
/** What "Approve all safe ones" covers: safe, waiting, and nothing a named reviewer still has to check. */
export const safeOnes = (l: Change[]) => l.filter(c => c.status === "pending" && c.safe && !c.review && !c.manual);
export function byKind(l: Change[]): [string, Change[]][] { const m = new Map<string, Change[]>(); for (const c of l) { const k = kindName(c.kind); m.set(k, [...(m.get(k) || []), c]); } return Array.from(m.entries()); }

// ---- is it running, when was the last look
const MIN = 60_000, BUSY = 40 * MIN;
export type Started = { at: number; statusId: number } | null;
export function agentState(rows: any[], started: Started, foundAt: string | null, now = Date.now()) {
  const last = rows[0], working = (r: any) => !!r && r.state === "waiting" && (/RUNNING|SCANNING|APPLYING|CHECKING|PREPARING/.test(String(r.reason_code || "")) || /^run /.test(String(r.detail || ""))) && now - +new Date(r.created_at) < BUSY;
  const alive = working(last), answered = !!started && !!last && last.id > started.statusId && !alive, asked = !!started && !answered && !alive;
  const done = rows.find(r => !working(r) && r.state !== "skipped"), t = Math.max(done ? +new Date(done.created_at) : 0, foundAt ? +new Date(foundAt) : 0);
  return { running: alive || (asked && now - started!.at < 15 * MIN), late: asked && now - started!.at >= 15 * MIN, answered, lastScan: t || null, says: alive ? String(last.reason_plain || "") : "", failed: !alive && last?.state === "failed" ? last : null };
}
/** The daily run starts at 09:30 in India (04:00 UTC). */
export function nextRun(now = new Date()): Date { const d = new Date(now); d.setUTCHours(4, 0, 0, 0); if (d <= now) d.setUTCDate(d.getUTCDate() + 1); return d; }
