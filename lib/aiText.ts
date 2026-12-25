// What the writing assistant sends back is checked here before anybody sees it. Pure functions, tested in tests/aiText.test.ts.
import { claimsIn, plainText, unescapeHtml } from "@/lib/seoScore";

const OK = new Set(["p", "h2", "h3", "ul", "ol", "li", "a", "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td", "strong", "em"]);
const SAME: Record<string, string> = { b: "strong", i: "em", h1: "h2", h4: "h3", h5: "h3", h6: "h3" };
const BLOCK = new Set(["p", "h2", "h3", "ul", "ol", "table"]);
const text = (s: string) => s.replace(/&(?!(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,30});)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const hrefsOf = (html: string) => Array.from((html || "").matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)).map(m => unescapeHtml(m[1] ?? m[2] ?? "").trim());
const safeHref = (h: string) => /^(https?:\/\/|\/(?!\/)|#|mailto:|tel:)/i.test(h);

/** Builds new HTML from a short list of tags. No attribute survives except a link address that was already in the old text. Everything else becomes plain text. */
export function limitHtml(html: string, oldHrefs: string[]): string {
  const known = new Set(oldHrefs.filter(safeHref)), open: string[] = []; let out = "";
  const src = (html || "").replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/<(script|style|iframe|object|svg|math|template|noscript|textarea|select|title|xmp)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, "");
  const close = (t: string) => { const at = open.lastIndexOf(t); if (at < 0) return; while (open.length > at) { const x = open.pop()!; if (x !== "a-dropped") out += `</${x}>`; } };
  for (const m of src.matchAll(/<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi)) {
    if (!m[2]) { out += text(m[0]); continue; }
    const t = SAME[m[2].toLowerCase()] || m[2].toLowerCase(); if (!OK.has(t)) continue;
    if (m[1]) { const a = open.lastIndexOf("a"), d = open.lastIndexOf("a-dropped"); if (t === "a" && d > a) open.splice(d, 1); else close(t); continue; }
    if (BLOCK.has(t)) for (const x of ["p", "h2", "h3"]) close(x);          // a paragraph never holds another block
    if (t === "a") { const h = hrefsOf(m[0])[0] || ""; if (!known.has(h)) { open.push("a-dropped"); continue; } out += `<a href="${attr(h)}">`; open.push("a"); continue; }
    out += `<${t}>`; open.push(t);
  }
  while (open.length) { const x = open.pop()!; if (x !== "a-dropped") out += `</${x}>`; }
  return out.replace(/<(p|h2|h3|li|strong|em)>\s*<\/\1>/g, "").trim();
}

// Digits of the other scripts count too: ५०% is a new number just like 50%.
const ZERO = [0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xff10];
const latinDigits = (s: string) => s.replace(/\p{Nd}/gu, c => { const p = c.codePointAt(0)!, z = ZERO.find(z => p >= z && p < z + 10); return z ? String(p - z) : c; });
export const numbersIn = (s: string) => new Set((latinDigits(s).match(/\d+(?:[.,]\d+)*/g) || []).map(n => n.replace(/,/g, "")));
/** Numbers in `next` that are nowhere in `known`. Same idea as repair() in agent/seo_agent/content.py. */
export const newNumbers = (next: string, known: string) => { const k = numbersIn(known); return Array.from(numbersIn(next)).filter(n => !k.has(n)); };
const AMOUNT = /\b(half|twice|double|triple|hundreds?|thousands?|millions?|billions?|lakhs?|crores?|per ?cent|percentage|dozens?|majority|most people|studies|study|research|survey|statistics)\b/gi;
export const newAmounts = (next: string, known: string) => { const k = new Set((known.toLowerCase().match(AMOUNT) || [])); return Array.from(new Set((next.toLowerCase().match(AMOUNT) || []))).filter(w => !k.has(w)); };
const PLAIN = new Set("i i'm i'll i've i'd english monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december ok tv faq".split(" "));
/** Names inside sentences that were not in the old text. English only: other languages use capital letters differently or not at all. Headings are left out (they may use Capitals). */
export function newNames(html: string, known: string): string[] {
  const w = (s: string) => s.toLowerCase().replace(/’/g, "'").replace(/'s$/, ""), k = new Set((known.match(/[A-Za-z][A-Za-z'’-]*/g) || []).map(w)), out = new Set<string>();
  const t = plainText(html.replace(/<h[23]\b[^>]*>[\s\S]*?<\/h[23]>/gi, "\n").replace(/<\/(p|li|td|th)>/gi, "\n"));
  for (const s of t.split(/[.!?:]["”’)]*\s+|\n/)) (s.replace(/^[^A-Za-z]+/, "").match(/[A-Za-z][A-Za-z'’-]*/g) || []).forEach((x, i) => { if (i && /^[A-Z]/.test(x) && !k.has(w(x)) && !PLAIN.has(w(x))) out.add(x); });
  return Array.from(out);
}
/** Why this new version may not be used. Empty = fine. `known` = the old text plus what the owner typed himself. */
export function problems(nextHtml: string, known: string, o: { english: boolean; banned?: string[]; allowNames?: boolean }): string[] {
  const t = plainText(nextHtml), out: string[] = [], n = newNumbers(t, known); if (n.length) out.push(`it added numbers that are not in your text (${n.slice(0, 4).join(", ")})`);
  const low = known.toLowerCase(), c = claimsIn(t).filter(x => !claimsIn(known).includes(x)); if (c.length) out.push(`it added a promise (${c.slice(0, 3).join(", ")})`);
  const b = (o.banned || []).filter(x => x && t.toLowerCase().includes(x.toLowerCase()) && !low.includes(x.toLowerCase())); if (b.length) out.push(`it used words this website does not allow (${b.slice(0, 3).join(", ")})`);
  if (o.english) {
    const a = newAmounts(t, known); if (a.length) out.push(`it added amounts or studies that are not in your text (${a.slice(0, 3).join(", ")})`);
    const m = o.allowNames ? [] : newNames(nextHtml, known); if (m.length) out.push(`it added names that are not in your text (${m.slice(0, 3).join(", ")})`);
  }
  return out;
}
