// The live score in the text editor. Pure functions on text: no page, no network, so they are tested in tests/seoScore.test.ts.
// The "must fix" list and the reading level copy the rules of the agent (humanize.lint, content.grade, draft_gates), so a post that is fine here does not come back at publishing time.
export type Check = { id: string; label: string; state: "good" | "ok" | "bad"; detail: string; tip: string };
export type ScoreInput = { title: string; metaTitle: string; metaDescription: string; html: string; keyword: string; domain?: string; language?: string | null; banned?: string[]; medical?: boolean };
export const TITLE = [30, 60] as const, DESC = [110, 160] as const, MAX_GRADE = 5.5, MIN_WORDS = 300;
/** Characters the way a person counts them roughly, and the way the agent counts them exactly. */
export const chars = (s: string) => Array.from((s || "").trim()).length;

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };
export const unescapeHtml = (s: string) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (m, d, x, n) => { if (n) return NAMED[n.toLowerCase()] ?? m; const c = d ? +d : parseInt(x, 16); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m; }).replace(/\u00a0/g, " ");
export const plainText = (html: string) => unescapeHtml((html || "").replace(/<[^>]+>/g, " "));
export const wordCount = (html: string) => plainText(html).split(/\s+/).filter(Boolean).length;
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const blocks = (html: string, tag: string) => { const out: string[] = [], re = new RegExp(`<(${tag})\\b[^>]*>([\\s\\S]*?)</\\1\\s*>`, "gi"); let m; while ((m = re.exec(html || ""))) out.push(tidy(plainText(m[2]))); return out; };

export function syllables(w: string): number {
  w = w.toLowerCase().replace(/[^a-z]/g, ""); if (!w) return 0; if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, ""); return Math.max(1, (w.match(/[aeiouy]{1,2}/g) || []).length);
}
/** US school grade (Flesch-Kincaid). English only. */
export function grade(html: string): number {
  const t = plainText((html || "").replace(/<\/(h2|h3|p|li)>/gi, ".\n")), words: string[] = t.match(/[A-Za-z][A-Za-z'-]*/g) || [], sents = (t + " ").split(/[.!?]+\s/).filter(x => /[A-Za-z]/.test(x));
  if (!words.length || !sents.length) return 99;
  return Math.round((0.39 * words.length / sents.length + 11.8 * words.reduce((a, w) => a + syllables(w), 0) / words.length - 15.59) * 10) / 10;
}
/** Sentences of the running text (paragraphs and list items). "।" and "؟" end a sentence too. */
export const sentences = (html: string) => [...blocks(html, "p"), ...blocks(html, "li")].flatMap(b => b.split(/(?<=[.!?।؟…])\s+/)).map(s => s.trim()).filter(s => /\p{L}/u.test(s));

const norm = (s: string) => ` ${(s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()} `;
/** The exact words, or all of them in another order (a small word such as "in" may be missing). */
export function hasKeyword(text: string, keyword: string): boolean {
  const t = norm(text), k = norm(keyword); if (!k.trim()) return false; if (t.includes(k)) return true;
  const need = k.trim().split(" ").filter(w => !/^(a|an|and|the|in|on|of|for|to|with|is|are|how|what|vs)$/.test(w)); return need.length > 0 && need.every(w => t.includes(` ${w} `) || t.includes(` ${w}s `) || (w.length > 3 && w.endsWith("s") && t.includes(` ${w.slice(0, -1)} `)));
}
const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
export function links(html: string, domain = "") {
  const own = bare(domain.replace(/^https?:\/\//i, "").split("/")[0] || ""); const internal: string[] = [], external: string[] = [];
  for (const m of (html || "").matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const h = unescapeHtml(m[1] ?? m[2] ?? "").trim(); if (!h || /^(mailto:|tel:|#)/i.test(h)) continue;
    const host = h.match(/^(?:https?:)?\/\/([^/?#:]+)/i)?.[1]; (!host || bare(host) === own ? internal : external).push(h);
  }
  return { internal, external };
}
export function pictures(html: string) { return ((html || "").match(/<img\b[^>]*>/gi) || []).map(t => ({ alt: tidy(unescapeHtml(t.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i)?.slice(1).find(Boolean) || "")) })); }

// ---- what the publisher refuses (same lists as agent/seo_agent/humanize.py and draft_gates.py)
export const CLAIMS = /(?<![a-z])(guarantee[ds]?|100\s?%|risk[- ]free|zero risk|no risk|completely safe|totally safe|cure[sd]?|miracle|permanent(?:ly)? (?:results?|fix|solution|removal)|scar[- ]?less|painless|no pain|best (?:doctor|surgeon|clinic|hospital)|number one|#\s?1|top[- ](?:rated|ranked)|rank(?:s|ed|ing)? (?:#?1|first|top)|top 1|guaranteed? (?:results?|ranking))(?![a-z])/gi;
export const STOCK = ["additionally", "crucial", "delve", "pivotal", "testament", "tapestry", "showcase", "showcasing", "underscore", "underscores", "vibrant", "robust", "meticulous", "meticulously", "intricate", "intricacies", "enhance", "enhances", "foster", "fosters",
  "garner", "seamless", "seamlessly", "realm", "game-changer", "game changer", "stunning", "renowned", "world-class", "state-of-the-art", "breathtaking", "nestled", "in the heart of", "at its core", "dive into", "let's dive", "let's explore",
  "here's what you need to know", "i hope this helps", "great question", "in conclusion", "in today's world", "ever-evolving", "the future looks bright", "exciting times", "evolving landscape"];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const says = (low: string, w: string) => new RegExp(`(?<![a-z0-9])${esc(w.toLowerCase())}(?![a-z0-9])`).test(low);
export const claimsIn = (text: string) => Array.from(new Set((text.toLowerCase().match(CLAIMS) || []).map(x => x.trim())));
/** Plain sentences: each one stops the post at publishing time. Empty = nothing found. */
export function mustFix(i: ScoreInput): string[] {
  const t = plainText(i.html), low = t.toLowerCase(), all = `${i.title} ${i.metaTitle} ${i.metaDescription} ${low}`, out: string[] = [], n = wordCount(i.html), en = !i.language || /^(english|en)$/i.test(i.language);
  if (n < MIN_WORDS) out.push(`The article has ${n} words. It needs at least ${MIN_WORDS}.`);
  if (en && n && grade(i.html) > MAX_GRADE) out.push(`The writing is too hard to read (level ${grade(i.html)}, it should be ${MAX_GRADE} or lower). Split long sentences and use shorter words.`);
  if (/[—–]|\s--\s/.test(t)) out.push("Long dashes (— or –) are used. Replace them with a full stop, a comma or a colon.");
  if (/<(strong|b)[ >]/i.test(i.html)) out.push("Bold text is used inside the article. Remove the bold.");
  if (/<h1/i.test(i.html)) out.push("A main title is used inside the article. Use a heading instead: the page already shows the title.");
  const stock = STOCK.filter(w => new RegExp(`(?<![a-z])${esc(w)}(?![a-z])`).test(low)); if (stock.length) out.push(`These words sound machine-made: ${stock.slice(0, 4).join(", ")}. Use plain words.`);
  if (/\bnot (just|only|merely)\b[^.]{0,80}\bbut\b/.test(low)) out.push("“Not just this, but that” sounds machine-made. Say it directly.");
  if (/\b(book|schedule) (a |an |your )?(free )?(consultation|appointment)\b|\bcall us\b|\bcontact us\b|\bwhatsapp\b|\bget in touch\b/.test(low)) out.push("The article asks readers to call or book. The page already does that, so remove it from the text.");
  const c = claimsIn(all), b = (i.banned || []).filter(w => w && says(all.toLowerCase(), w)); if (c.length || b.length) out.push(`A promise or a word that is not allowed is used: ${[...c, ...b].slice(0, 4).join(", ")}. Reword it.`);
  const e = links(i.html, i.domain).external; if (i.domain && e.length) out.push(`There is a link to another website (${e[0].slice(0, 60)}). Remove the link.`);
  return out;
}

const range = (n: number, lo: number, hi: number, slack: number): Check["state"] => (n >= lo && n <= hi ? "good" : n && n >= lo - slack && n <= hi + slack ? "ok" : "bad");
export function seoScore(i: ScoreInput): { score: number; checks: Check[]; mustFix: string[] } {
  const c: Check[] = [], en = !i.language || /^(english|en)$/i.test(i.language), kw = tidy(i.keyword || ""), t = chars(i.metaTitle), d = chars(i.metaDescription);
  const add = (id: string, label: string, state: Check["state"], detail: string, tip: string) => c.push({ id, label, state, detail, tip });
  add("title", "Google title length", range(t, TITLE[0], TITLE[1], 8), `${t} characters`, t > TITLE[1] ? "Google cuts off long titles. Keep it to 60 characters or fewer." : "Use 30 to 60 characters, so the title says enough.");
  add("description", "Google description length", range(d, DESC[0], DESC[1], 20), `${d} characters`, d > DESC[1] ? "Google cuts off long descriptions. Keep it to 160 characters or fewer." : "Use 110 to 160 characters: what the reader learns, in one or two sentences.");
  const paras = blocks(i.html, "p").filter(Boolean), heads = [...blocks(i.html, "h2"), ...blocks(i.html, "h3")].filter(Boolean), h2 = blocks(i.html, "h2").filter(Boolean).length;
  if (kw) {
    const yes = (b: boolean) => (b ? "good" : "bad") as Check["state"], where = (b: boolean) => (b ? "found" : "not found");
    const a = hasKeyword(i.metaTitle, kw), p = hasKeyword(paras[0] || "", kw), early = p || hasKeyword(paras.slice(0, 3).join(" "), kw), h = heads.some(x => hasKeyword(x, kw));
    add("kw_title", "Main words in the Google title", yes(a), where(a), `Use “${kw}” in the title, close to the start.`);
    add("kw_intro", "Main words in the first paragraph", p ? "good" : early ? "ok" : "bad", p ? "found" : early ? "a little later" : "not found", `Say “${kw}” once in the first paragraph, in a normal sentence.`);
    add("kw_heading", "Main words in a heading", yes(h), where(h), `Use “${kw}” in one heading.`);
  }
  const n = wordCount(i.html); add("words", "Length of the article", n >= 600 ? "good" : n >= MIN_WORDS ? "ok" : "bad", `${n.toLocaleString("en-US")} words`, "Most subjects need 600 words or more to answer the reader's questions.");
  add("headings", "Headings", h2 >= 3 ? "good" : h2 ? "ok" : "bad", `${h2} ${h2 === 1 ? "section" : "sections"}`, "Use at least 3 headings, so a reader can find the part he needs.");
  const im = pictures(i.html), no = im.filter(x => !x.alt).length;
  add("images", "Pictures with a description", !im.length ? "ok" : no ? "bad" : "good", !im.length ? "no pictures" : no ? `${no} of ${im.length} without a description` : `${im.length} with a description`, im.length ? "Describe each picture in a few words. Google and blind readers use this text." : "One or two pictures make an article easier to read.");
  const l = links(i.html, i.domain).internal.length; add("links", "Links to your own pages", l ? "good" : "ok", `${l} ${l === 1 ? "link" : "links"}`, "Link one or two words to another useful page of this website.");
  if (en) {
    const s = sentences(i.html), long = s.filter(x => x.split(/\s+/).length > 20).length, share = s.length ? long / s.length : 0;
    add("sentences", "Long sentences", !s.length ? "bad" : share <= 0.15 ? "good" : share <= 0.3 ? "ok" : "bad", `${long} of ${s.length} have more than 20 words`, "Split long sentences in two. One idea per sentence.");
    const g = n ? grade(i.html) : 99; add("reading", "Easy to read", g <= MAX_GRADE ? "good" : g <= 8 ? "ok" : "bad", n ? `level ${g}` : "no text yet", `The goal is level ${MAX_GRADE} or lower. Use shorter sentences and everyday words.`);
  }
  return { score: Math.round(100 * c.reduce((a, x) => a + (x.state === "good" ? 1 : x.state === "ok" ? 0.5 : 0), 0) / c.length), checks: c, mustFix: mustFix(i) };
}
