// Competitor data import (server side). Same rules as seo_agent/ingest.py: keep the two in step.
// Reads CSV / TSV / XLSX from any SEO tool, maps columns by name, cleans numbers, validates every row,
// and returns plain-English problems. No outside libraries (zlib is Node built-in). Server only: do not import in a client component.
import { inflateRawSync } from "zlib";

export const MAX_BYTES = 25 * 1024 * 1024, MAX_ROWS = 50000, MAX_UNPACKED = 120 * 1024 * 1024, HEADER_SCAN = 25, FUZZY_MIN = 0.8;
export const MARKET = ["India", "IN"];   // the country the sites sell in (name, code). Rows a file marks as another country are left out.
export type Kind = "pages" | "keywords";
export type Row = Record<string, any>;
export class IngestError extends Error {}

const ALIASES: Record<Kind, Record<string, string[]>> = {
  pages: {
    url: ["url", "page url", "page", "pages", "top pages", "top page", "landing page", "address", "link", "target url", "ranking url", "current url", "page address"],
    traffic: ["current traffic", "traffic", "organic traffic", "est traffic", "estimated traffic", "est visits", "est monthly visits", "estimated monthly visits", "monthly visits", "visits", "clicks", "monthly traffic", "estimated organic traffic", "sessions"],
    keywords_count: ["current number of keywords", "number of keywords", "keywords", "organic keywords", "total keywords", "keywords count", "ranking keywords", "number of ranking keywords", "number of keywords ranking"],
    top_keyword: ["current top keyword", "top keyword", "main keyword", "primary keyword"],
    top_kw_volume: ["current top keyword volume", "top keyword volume", "top keyword search volume"],
    top_kw_position: ["current top keyword position", "top keyword position"],
    page_type: ["page type", "type"],
    country: ["current top keyword country", "top keyword country"],
  },
  keywords: {
    keyword: ["keyword", "query", "queries", "top queries", "top query", "search term", "search terms", "keyword phrase", "phrase", "term", "keywords"],
    volume: ["top location s volume", "volume", "search volume", "monthly volume", "monthly search volume", "avg monthly searches", "monthly searches", "searches", "sv"],
    difficulty: ["kd", "keyword difficulty", "difficulty", "seo difficulty", "sd", "kd percent", "organic difficulty", "difficulty score", "keyword difficulty percent"],
    position: ["current position", "position", "rank", "ranking", "average position", "avg position", "avg rank", "current rank", "pos", "current average position"],
    url: ["current url", "url", "ranking url", "page", "landing page", "page url", "top page"],
    traffic: ["top location s traffic", "current organic traffic", "traffic", "organic traffic", "clicks", "est traffic", "estimated traffic"],
    cpc: ["cpc", "cost per click"],
    branded: ["branded"], informational: ["informational"], commercial: ["commercial"], transactional: ["transactional"],
    intent: ["keyword intents", "keyword intent", "intent", "search intent", "intents"],
    serp_features: ["serp features", "serp features by keyword"],
    country: ["country", "country code", "top location code", "top location"],
    locations: ["current locations"],
  },
};
const REQUIRED: Record<Kind, string[]> = { pages: ["url"], keywords: ["keyword"] };
const STRONG_KEYWORD = new Set(["keyword", "query", "queries", "top queries", "top query", "search term", "search terms", "keyword phrase"]);
const PAGES_ONLY = new Set(["current top keyword", "top keyword", "number of keywords", "current number of keywords", "page type", "top pages", "top page"]);
const URL_HEADS = new Set(["url", "page url", "page", "pages", "landing page", "current url", "address", "ranking url", "target url"]);
const NEG_TOKENS = new Set(["top", "number", "count", "volume", "difficulty", "position", "rank", "intent", "intents", "traffic", "of", "cpc", "type", "branded", "current"]);
const LABEL: Record<string, string> = { url: "page web address (URL)", keyword: "keyword" };
const NULLS = new Set(["", "-", "–", "—", "n/a", "na", "n.a.", "#n/a", "null", "none", "nan", "--", "?", "not available", "unknown"]);

export interface Rejected { line: number; reason: string; value: string }
export interface IngestResult {
  kind: Kind; source_tool: string; competitor: string; mapping: Record<string, string>; columns_seen: string[];
  rows: Row[]; rejected: Rejected[]; duplicates: number; warnings: string[]; total_rows: number; header_line: number; other_country: number;
  status: "done" | "partial" | "failed"; reason: string;
}

const inter = (a: Set<string>, b: Set<string>) => [...a].filter(x => b.has(x));
const hasAny = (a: Set<string>, b: Set<string>) => inter(a, b).length > 0;

export function normHeader(h: any): string {
  let s = String(h ?? "").replace(/\u00a0/g, " ").replace(/\ufeff/g, "").toLowerCase();
  s = s.replace(/\(%\)/g, " percent ").replace(/%/g, " percent ").replace(/#/g, " number ");
  s = s.replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, " ");
  return s.trim();
}
export function similarity(a: string, b: string): number {
  if (a === b) return 1; if (!a || !b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0)));
    prev = cur;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

// ---------------------------------------------------------------- numbers
const SUFFIX: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };
const pyRound = (x: number) => { const f = Math.floor(x), d = x - f; return d < 0.5 ? f : d > 0.5 ? f + 1 : (f % 2 === 0 ? f : f + 1); };
export function parseNumber(v: any, euro = false): [number | null, string | null] {
  if (v === null || v === undefined) return [null, null];
  if (typeof v === "boolean") return [null, `'${v}' is not a number`];
  if (typeof v === "number") return Number.isFinite(v) ? [v, null] : [null, "not a number"];
  const raw = String(v).trim();
  let s = raw.replace(/\u00a0/g, "").replace(/ /g, "");
  if (NULLS.has(s.toLowerCase())) return [null, null];
  s = s.replace(/^[<>~≈≥≤]+/, "").replace(/[$€£₹¥]/g, "").replace(/%+$/, "");
  const m = s.match(/^([0-9][0-9.,]*[kmb]?)[-–—]([0-9][0-9.,]*[kmb]?)$/i);
  if (m) s = m[1];
  let mult = 1;
  if (s.length > 1 && SUFFIX[s[s.length - 1].toLowerCase()]) { mult = SUFFIX[s[s.length - 1].toLowerCase()]; s = s.slice(0, -1); }
  const neg = s.startsWith("-"); if (neg) s = s.slice(1);
  const bad: [null, string] = [null, `'${raw}' is not a number`];
  if (!/^([0-9][0-9.,]*|[.,][0-9]+)$/.test(s)) return bad;
  const cnt = (c: string) => s.split(c).length - 1;
  if (s.includes(",") && s.includes(".")) {
    const dec = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
    s = s.split(dec === "," ? "." : ",").join("").split(dec).join(".");
  } else if (s.includes(",")) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.split(",").join("") : cnt(",") === 1 ? s.replace(",", ".") : s.split(",").join("");
  } else if (euro && /^\d{1,3}\.\d{3}$/.test(s)) s = s.replace(".", "");
  else if (cnt(".") > 1) { if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.split(".").join(""); else return bad; }
  let n = parseFloat(s) * mult; if (!Number.isFinite(n)) return bad;
  if (neg) n = -n;
  n = Math.round(n * 1e4) / 1e4;
  return [n, null];
}
const truthy = (v: any) => ["true", "yes", "y", "1", "t"].includes(String(v ?? "").trim().toLowerCase());

// ---------------------------------------------------------------- reading files
// Repairs a UTF-16 export that was opened in a spreadsheet and re-saved as CSV (BOM -> U+FFFD bytes, line cut into quoted cells at every comma byte, NULs kept).
function unmangle(b: Buffer): string | null {
  if (b[0] !== 0x22 || b.subarray(0, 400).indexOf(0) < 0) return null;
  const rows = parseDelimited(b.toString("latin1"), ",");
  const out: string[] = [];
  rows.forEach((row, i) => {
    if (!row.length) return;
    let raw = Buffer.from(row.join(","), "latin1");
    if (i > 0 && raw[0] === 0) raw = raw.subarray(1);
    while (raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbf && raw[2] === 0xbd) raw = raw.subarray(3);
    if (raw.length % 2) raw = raw.subarray(0, raw.length - 1);
    out.push(raw.toString("utf16le"));
  });
  return out.length ? out.join("\n") : null;
}
function decode(d: Uint8Array): string {
  const b = Buffer.from(d.buffer, d.byteOffset, d.byteLength);
  const fixed = unmangle(b);
  if (fixed !== null) return fixed;
  if (b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString("utf16le");
  if (b[0] === 0xfe && b[1] === 0xff) { const sw = Buffer.from(b.subarray(2)); sw.swap16(); return sw.toString("utf16le"); }
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return b.subarray(3).toString("utf8");
  if (b.length > 4 && b[1] === 0 && b[3] === 0) return b.toString("utf16le");
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1252").decode(b); }
}
function parseDelimited(text: string, delim: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], f = "", st = 0;   // 0 start, 1 in field, 2 in quotes, 3 quote seen in quotes
  const endRow = () => { if (st === 0 && row.length === 0 && f === "") rows.push([]); else { row.push(f); rows.push(row); } row = []; f = ""; st = 0; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (st === 2) { if (c === '"') st = 3; else f += c; continue; }
    if (st === 3 && c === '"') { f += '"'; st = 2; continue; }
    if (c === "\r" || c === "\n") { if (c === "\r" && text[i + 1] === "\n") i++; endRow(); continue; }
    if (c === delim) { row.push(f); f = ""; st = 0; continue; }
    if (st === 0 && c === '"') { st = 2; continue; }
    f += c; st = 1;
  }
  if (st !== 0 || row.length || f !== "") { row.push(f); rows.push(row); }
  return rows;
}
function splitDelimited(text: string): [string[][], boolean] {
  text = text.split("\x00").join("").replace(/^\ufeff+/, "");
  let lines = text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/).slice(0, 30).filter(l => l.trim());
  if (lines.length && /^sep=.$/i.test(lines[0].trim())) { const i = text.indexOf("\n"); text = i >= 0 ? text.slice(i + 1) : ""; lines = lines.slice(1); }
  let best = ",", bn = 0;
  for (const d of [",", "\t", ";", "|"]) { const n = lines.reduce((a, l) => a + l.split(d).length - 1, 0); if (n > bn) { best = d; bn = n; } }
  return [parseDelimited(text, best), best === ";"];
}
function unzip(buf: Buffer): Map<string, () => Buffer> {
  const bad = () => new IngestError("This file looks damaged or is not a real Excel file. Open it in Excel and save it again as .xlsx or .csv.");
  let e = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw bad();
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const out = new Map<string, () => Buffer>(); let total = 0;
  for (let k = 0; k < n; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw bad();
    const method = buf.readUInt16LE(p + 10), csz = buf.readUInt32LE(p + 20), usz = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString("utf8"); total += usz; p += 46 + nl + xl + cl;
    out.set(name, () => {
      const ds = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28); const raw = buf.subarray(ds, ds + csz);
      if (method === 0) return raw; if (method === 8) return inflateRawSync(raw, { maxOutputLength: MAX_UNPACKED }); throw bad();
    });
  }
  if (total > MAX_UNPACKED) throw new IngestError("This Excel file is too large once opened. Export fewer rows (for example the top 10,000) and try again.");
  return out;
}
const unesc = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const tText = (x: string) => [...x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unesc(m[1])).join("");
function xlsxRows(data: Buffer): string[][] {
  let z: Map<string, () => Buffer>;
  try { z = unzip(data); } catch (e) { if (e instanceof IngestError) throw e; throw new IngestError("This file looks damaged or is not a real Excel file. Open it in Excel and save it again as .xlsx or .csv."); }
  if (!z.has("xl/workbook.xml")) throw new IngestError("This is not an Excel workbook. Save it again as .xlsx or .csv and upload that.");
  const strings = z.has("xl/sharedStrings.xml") ? [...z.get("xl/sharedStrings.xml")!().toString("utf8").matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m => tText(m[1])) : [];
  const sheets = [...z.keys()].filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => +a.match(/\d+/)![0] - +b.match(/\d+/)![0]);
  if (!sheets.length) throw new IngestError("The Excel file has no sheets with data.");
  const colIdx = (r: string) => { let n = 0; for (const ch of r.match(/^[A-Z]+/)![0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const filled = (rs: string[][]) => rs.filter(r => r.some(x => x.trim())).length;
  let best: string[][] = [];
  for (const sn of sheets) {
    const xml = z.get(sn)!().toString("utf8"), out: string[][] = [];
    for (const rm of xml.matchAll(/<row(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const cells = new Map<number, string>();
      for (const cm of (rm[1] || "").matchAll(/<c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1] || "", body = cm[2] || "", t = attrs.match(/\bt="([^"]*)"/)?.[1], ref = attrs.match(/\br="([^"]*)"/)?.[1];
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1]; let val: string;
        if (t === "inlineStr") val = tText(body);
        else if (v === undefined) val = "";
        else if (t === "s") val = strings[+v] ?? "";
        else if (t === "b") val = v === "1" ? "TRUE" : "FALSE";
        else if (t === undefined || t === "n") { const f = Number(v); val = Number.isFinite(f) ? (Number.isInteger(f) && Math.abs(f) < 1e15 ? String(f) : String(f)) : v; }
        else val = unesc(v);
        if (ref) cells.set(colIdx(ref), val);
      }
      if (cells.size) { const w = Math.max(...cells.keys()) + 1; out.push(Array.from({ length: w }, (_, i) => cells.get(i) ?? "")); } else out.push([]);
    }
    if (filled(out) > filled(best)) best = out;
    if (best.length > 1) break;
  }
  return best;
}
export function readTable(data: Uint8Array, filename = ""): [string[][], boolean] {
  if (!data || !data.length) throw new IngestError("The file is empty. Export the report again and make sure it downloads completely.");
  if (data.length > MAX_BYTES) throw new IngestError(`The file is too large (${Math.floor(data.length / 1024 / 1024)} MB). Keep it under ${MAX_BYTES / 1024 / 1024} MB, for example the top 10,000 rows.`);
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength), low = filename.toLowerCase();
  let rows: string[][], euro = false;
  const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((x, i) => buf[i] === x);
  const PK = buf[0] === 0x50 && buf[1] === 0x4b;
  if (OLE || (low.endsWith(".xls") && !PK)) throw new IngestError("This is an old Excel (.xls) file. Open it and use Save As .xlsx or .csv, then upload that.");
  if (PK || low.endsWith(".xlsx")) rows = xlsxRows(buf);
  else if (buf.subarray(0, 4).toString("latin1") === "%PDF" || /\.(pdf|docx|png|jpg|jpeg|zip)$/.test(low)) throw new IngestError("This kind of file cannot be read. Please upload the CSV or Excel export from your SEO tool.");
  else [rows, euro] = splitDelimited(decode(data));
  return [rows.map(r => r.map(c => String(c ?? "").trim())), euro];
}

// ---------------------------------------------------------------- columns
function findHeaderRow(rows: string[][]): number {
  const all = new Set<string>(); Object.values(ALIASES).forEach(k => Object.values(k).forEach(v => v.forEach(a => all.add(a))));
  let best = 0, score = -1; const first = Math.max(0, rows.findIndex(r => r.some(c => c)));
  rows.slice(0, HEADER_SCAN).forEach((r, i) => { const s = new Set(r.map(normHeader).filter(h => all.has(h))).size; if (s > score) { best = i; score = s; } });
  return score >= 2 ? best : first;
}
const kwish = (h: string) => { const t = new Set(h.split(" ")); return STRONG_KEYWORD.has(h) || (hasAny(t, new Set(["keyword", "query", "queries", "phrase", "term", "terms"])) && !hasAny(t, NEG_TOKENS)); };
function detectKind(heads: string[]): Kind | "" {
  const n = new Set(heads.map(normHeader)); const po = new Set(PAGES_ONLY); po.delete("top page");
  if (hasAny(n, po)) return "pages";
  if ([...n].some(kwish)) return "keywords";
  if (hasAny(n, URL_HEADS)) return "pages";
  if (n.has("keywords")) return "keywords";
  const kwm = new Set(["volume", "difficulty", "position", "cpc", "intent"].flatMap(f => ALIASES.keywords[f]));
  const pgm = new Set([...ALIASES.pages.traffic, ...ALIASES.pages.keywords_count]);
  if (hasAny(n, kwm)) return "keywords"; if (hasAny(n, pgm)) return "pages"; return "";
}
function mapColumns(heads: string[], kind: Kind): Record<string, number> {
  const normed = heads.map(normHeader), used = new Set<number>(), out: Record<string, number> = {}, spec = ALIASES[kind];
  for (const [f, als] of Object.entries(spec)) for (const a of als) { const idx = normed.findIndex((h, i) => h === a && !used.has(i)); if (idx >= 0) { out[f] = idx; used.add(idx); break; } }
  for (const [f, als] of Object.entries(spec)) {
    if (f in out) continue; let best = 0, bi = -1;
    normed.forEach((h, i) => { if (used.has(i) || h.length < 4) return; const s = Math.max(0, ...als.filter(a => a.length >= 4).map(a => similarity(h, a))); if (s > best) { best = s; bi = i; } });
    if (bi >= 0 && best >= FUZZY_MIN) { out[f] = bi; used.add(bi); }
  }
  for (const f of REQUIRED[kind]) {
    if (f in out) continue; const words = new Set(f === "keyword" ? ["keyword", "query", "term", "phrase"] : ["url", "link", "address", "page"]);
    for (let i = 0; i < normed.length; i++) { const t = new Set(normed[i].split(" ")); if (!used.has(i) && hasAny(t, words) && !hasAny(t, NEG_TOKENS)) { out[f] = i; used.add(i); break; } }
  }
  return out;
}
function detectTool(heads: string[]): string {
  const n = new Set(heads.map(normHeader)); const c = (xs: string[]) => xs.filter(x => n.has(x)).length;
  const sc: Record<string, number> = {
    ahrefs: c(["current top keyword", "kd", "current organic traffic", "current position", "current traffic", "number of keywords", "current number of keywords", "informational", "page type", "serp features", "current average position", "top location code", "current locations"]) + (n.has("current position") || n.has("current traffic") ? 2 : 0),
    semrush: c(["search volume", "keyword difficulty", "traffic percent", "traffic cost", "previous position", "position type", "keyword intents", "serp features by keyword", "number of results", "number of keywords", "competition", "trends", "timestamp"]),
    moz: c(["monthly volume", "organic ctr", "priority", "page authority", "domain authority", "linking domains", "difficulty", "spam score"]),
    gsc: c(["top queries", "top pages", "clicks", "impressions", "ctr", "queries", "page"]) - (hasAny(n, new Set(["volume", "search volume", "kd"])) ? 3 : 0),
    ubersuggest: c(["seo difficulty", "sd", "paid difficulty", "pd", "est visits", "est monthly visits", "backlinks", "domain score"]),
  };
  if (n.has("clicks") && n.has("impressions")) sc.gsc += 2;
  let tool = "generic", top = 0; for (const [k, v] of Object.entries(sc)) if (v > top) { tool = k; top = v; }   // first max wins, like Python
  return top >= 2 ? tool : "generic";
}

// ---------------------------------------------------------------- values
const TRACKING = /^(utm_|gclid$|fbclid$|msclkid$|mc_|_ga$)/i;
const HOST_OK = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
export function cleanDomain(s: string): string {
  s = (s || "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split("/")[0].split("?")[0].split("#")[0].split(":")[0];
  return s.replace(/^www\./, "");
}
// Export tools name the file after the site: "example.com-organic-keywords-...csv" (sometimes with an 8-character upload code in front).
const FILE_DOMAIN = new RegExp("^(?:[0-9a-f]{8}-)?(?:https?_+)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+" +
  "(?:com|net|org|info|biz|co|in|io|ai|app|me|clinic|health|care|hospital|doctor|surgery|dental|skin|hair|beauty|online|site|store|shop|uk|us|ae|au|ca|sg|my|de|fr|nz|za|pk|bd|lk|np))" +
  "[-_. ]+(?:organic|top|pages?|keywords?|positions?|subdomains?|best|content|site|overview|ranking|semrush|ahrefs)", "i");
export function domainFromFilename(name: string): string {
  const m = ((name || "").split(/[\\/]/).pop() || "").trim().match(FILE_DOMAIN);
  return m ? cleanDomain(m[1]) : "";
}
export function inMarket(country: string): boolean {   // an empty country counts as ours: the file simply does not say
  const c = (country || "").trim().toLowerCase(); return !c || MARKET.some(m => m.toLowerCase() === c);
}
export function normaliseUrl(raw: string, competitor = ""): [string | null, string | null] {
  let s = (raw || "").trim().replace(/^["'<> ]+|["'<> ]+$/g, "");
  const b = (m: string): [null, string] => [null, m], r60 = (raw || "").slice(0, 60);
  if (!s) return b("web address (URL) is empty");
  if (/\s/.test(s)) return b(`'${r60}' is not a web address (it has spaces)`);
  if (s.startsWith("//")) s = "https:" + s;
  else if (s.startsWith("/")) { if (!competitor) return b(`'${r60}' is only a path with no domain, and we do not know the competitor domain`); s = "https://" + competitor + s; }
  else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) { if (/^[^/]+\.[a-z]{2,}(\/|$|\?)/i.test(s)) s = "https://" + s; else return b(`'${r60}' is not a web address`); }
  const m = s.match(/^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#.*)?$/i);
  if (!m) return b(`'${r60}' is not a valid web address`);
  const scheme = m[1].toLowerCase(); if (scheme !== "http" && scheme !== "https") return b(`'${r60}' is not a web page address (only http/https)`);
  const auth = m[2].slice(m[2].lastIndexOf("@") + 1); const pm = auth.match(/^(.*?)(?::(\d*))?$/)!; const host = pm[1].toLowerCase();
  if (!HOST_OK.test(host)) return b(`'${r60}' does not have a valid domain`);
  if (s.length > 2000) return b("web address is longer than 2000 characters");
  let port = ""; if (pm[2]) { const pn = +pm[2]; if (pn > 65535) return b(`'${r60}' has an invalid port number`); if (pn && pn !== 80 && pn !== 443) port = ":" + pn; }
  const q = (m[4] || "").split("&").filter(x => x !== "").map(x => { const i = x.indexOf("="); return i < 0 ? [x, ""] : [x.slice(0, i), x.slice(i + 1)]; }).filter(([k]) => !TRACKING.test(dq(k))).map(([k, v]) => `${enc(dq(k))}=${enc(dq(v))}`).join("&");
  return [`${scheme}://${host}${port}${m[3] || "/"}${q ? "?" + q : ""}`, null];
}
const dq = (x: string) => { try { return decodeURIComponent(x.replace(/\+/g, " ")); } catch { return x; } };
const enc = (x: string) => encodeURIComponent(x).replace(/%20/g, "+").replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const urlKey = (u: string) => { const m = u.match(/^https?:\/\/([^/?#]*)([^?#]*)(?:\?(.*))?$/)!; return m[1].replace(/^www\./, "") + m[2].replace(/\/+$/, "") + (m[3] ? "?" + m[3] : ""); };
const normKw = (k: string) => (k || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
const QUESTION = /^(what|why|how|when|where|who|which|can|does|do|is|are|should|will)\b|\b(guide|symptoms?|causes?|signs?|meaning|vs|difference|tips|ideas|benefits|side effects|recovery|diet)\b/;
const COMMERCIAL = /\b(best|top|cost|price|prices|cheap|affordable|near me|review|reviews|compare|vs|doctor|clinic|hospital|treatment|surgeon|specialist|service|services|consultation)\b/;
const TRANSACT = /\b(buy|order|book|appointment|booking|discount|coupon|hire|quote)\b/;
const brandToken = (d: string) => { const t = cleanDomain(d).split(".")[0]; return t.length >= 4 ? t.replace(/[^a-z0-9]/g, "") : ""; };

class Bad extends Error {}
type Get = (r: string[], f: string) => string;
function num(r: string[], get: Get, f: string, label: string, lo: number | null = null, hi: number | null = null, ints = false, euro = false): number | null {
  const [v, err] = parseNumber(get(r, f), euro);
  if (err) throw new Bad(`${label}: ${err}`);
  if (v === null) return null;
  if (lo !== null && v < lo) throw new Bad(`${label} cannot be below ${lo} (found ${v})`);
  if (hi !== null && v > hi) throw new Bad(`${label} cannot be above ${hi} (found ${v})`);
  return ints ? pyRound(v) : v;
}
function pageRow(r: string[], get: Get, comp: string, tool: string, euro: boolean): Row {
  const [url, err] = normaliseUrl(get(r, "url"), comp); if (err) throw new Bad(err);
  const here = inMarket(get(r, "country"));   // the page is kept, but a top phrase from another country is not demand here
  return { url, traffic: num(r, get, "traffic", "Traffic", 0, null, false, euro), keywords_count: num(r, get, "keywords_count", "Number of keywords", 0, null, true, euro),
    top_keyword: here ? (get(r, "top_keyword") || "").trim() || null : null, top_kw_volume: here ? num(r, get, "top_kw_volume", "Top keyword volume", 0, null, true, euro) : null,
    top_kw_position: here ? num(r, get, "top_kw_position", "Top keyword position", 0, 1000, false, euro) : null, page_type: (get(r, "page_type") || "").trim() || null, source_tool: tool };
}
function kwRow(r: string[], get: Get, comp: string, tool: string, euro: boolean): Row {
  const k = normKw(get(r, "keyword"));
  if (!k) throw new Bad("keyword is empty");
  if (/^[=@]|^[+-][=(@]/.test(k)) throw new Bad(`'${[...k].slice(0, 40).join("")}' looks like a spreadsheet formula, not a keyword`);
  if ([...k].length > 200) throw new Bad("keyword is longer than 200 characters");
  if (!/[\p{L}\p{N}]/u.test(k)) throw new Bad(`'${[...k].slice(0, 40).join("")}' is not a keyword`);
  if (/^https?:\/\//.test(k)) throw new Bad("keyword column contains a web address; check the column choice");
  let url: string | null = null;
  if (get(r, "url").trim()) { const [u, e] = normaliseUrl(get(r, "url"), comp); url = e ? null : u; }
  const volume = num(r, get, "volume", "Volume", 0, null, true, euro);
  let position = num(r, get, "position", "Position", 0, 1000, false, euro);
  if (position !== null && position < 1 && position !== 0) throw new Bad(`Position must be 1 or higher (found ${position})`);
  if (position === 0) position = null;
  const locs = num(r, get, "locations", "Locations", 0, null, false, euro); let traffic = num(r, get, "traffic", "Traffic", 0, null, false, euro);
  if ((locs || 0) > 1) position = null;   // an average over several countries is not the position in ours
  if (locs === 0) traffic = null;         // lost phrase: ranks nowhere now, the traffic in the file is the old one
  const kd = num(r, get, "difficulty", "Difficulty", 0, 100, false, euro), cpc = num(r, get, "cpc", "CPC", 0, null, false, euro);
  let intents: Record<string, boolean> = { informational: QUESTION.test(k), commercial: COMMERCIAL.test(k), transactional: TRANSACT.test(k) };
  const txt = (get(r, "intent") || "").toLowerCase();
  if (txt) intents = { informational: txt.includes("informational"), commercial: txt.includes("commercial"), transactional: txt.includes("transactional") };
  for (const f of ["informational", "commercial", "transactional"]) if (get(r, f) !== "") intents[f] = truthy(get(r, f));
  if (!Object.values(intents).some(Boolean)) intents.informational = true;
  const br = get(r, "branded");
  return { keyword: k, volume, difficulty: kd, kd, cpc, position, traffic, url,
    branded: br !== "" ? truthy(br) : null, serp_features: (get(r, "serp_features") || "").trim() || null, ...intents, source_tool: tool };
}
function better(kind: Kind, n: Row, o: Row): boolean {
  if (kind === "keywords") {
    const a = n.position, b = o.position;
    if (a !== null && b !== null && a !== b) return a < b;
    if ((a === null) !== (b === null)) return b === null;
  }
  return (n.traffic || 0) > (o.traffic || 0);
}
function summarizeReason(rows: Row[], rej: Rejected[], dup: number, other: number): string {
  if (!rows.length) return "No usable rows. " + (rej.length ? rej[0].reason : "The file has a header but no data rows.");
  const parts: string[] = [];
  if (rej.length) {
    const c = new Map<string, number>(); rej.forEach(r => { const k = r.reason.replace(/'[^']*'/g, "'…'"); c.set(k, (c.get(k) || 0) + 1); });
    const top = [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    parts.push(`${rej.length} rows skipped: ` + top.map(([t, n]) => `${n} x ${t}`).join("; "));
  }
  if (dup) parts.push(`${dup} repeated rows merged`);
  if (other) parts.push(`${other} rows for other countries left out`);
  return parts.join(". ");
}

export function parseFile(data: Uint8Array, filename = "", kindIn?: string | null, competitorIn?: string | null): IngestResult {
  let kind = ((kindIn || "").trim().toLowerCase() || null) as Kind | null;
  if (kind !== null && kind !== "pages" && kind !== "keywords") throw new IngestError("Choose 'top pages' or 'top keywords' for this file.");
  const [rows, euro] = readTable(data, filename);
  if (!rows.some(r => r.some(c => c))) throw new IngestError("The file has no data. Export the report again and check it downloads completely.");
  const hi = findHeaderRow(rows), heads = rows[hi], seen = heads.filter(h => h);
  if (seen.length < 1) throw new IngestError("We could not find a header row (column names) near the top of this file. We saw: nothing. Export the report with its column names included.");
  const auto = detectKind(heads);
  if (kind === null) {
    const hh = heads.map(h => normHeader(h)).join(" ");
    if (!auto && hh.includes("date") && hh.includes("organic positions") && !hh.includes("url")) throw new IngestError("This is a 'positions history' report (counts of keywords over time). It has no pages or keywords, so it cannot be used for a content plan. In Semrush export 'Organic Research → Positions' (keywords) or 'Pages' (top pages) instead.");
    if (!auto) throw new IngestError("We could not tell if this is a top-pages or a top-keywords file. We saw: " + seen.join(", ") + ". Choose the type yourself, or include a 'Keyword' or 'URL' column.");
    kind = auto;
  } else if (auto && auto !== kind) {
    const nh = new Set(heads.map(normHeader));
    if ((auto === "keywords" && kind === "pages" && !hasAny(nh, URL_HEADS)) || (auto === "pages" && kind === "keywords" && ![...nh].some(kwish)))
      throw new IngestError(`You chose top ${kind}, but this file looks like top ${auto}. We saw: ` + seen.join(", ") + `. Choose 'top ${auto}' (or Auto) and try again.`);
  }
  const mp = mapColumns(heads, kind);
  for (const f of REQUIRED[kind]) if (!(f in mp))
    throw new IngestError(`Column for ${f} not found — we saw: ` + seen.join(", ") + `. Rename your ${LABEL[f]} column to '${f === "keyword" ? "Keyword" : "URL"}' or export again with it included.`);
  const res: IngestResult = { kind, source_tool: detectTool(heads), competitor: "", columns_seen: seen, header_line: hi + 1, mapping: Object.fromEntries(Object.entries(mp).map(([f, i]) => [f, heads[i]])),
    rows: [], rejected: [], duplicates: 0, warnings: [], total_rows: 0, other_country: 0, status: "failed", reason: "" };
  let comp = competitorIn ? cleanDomain(competitorIn) : "";
  if (comp && !HOST_OK.test(comp)) throw new IngestError(`'${competitorIn}' does not look like a domain. Type it like example.com.`);
  const body = rows.slice(hi + 1);
  if (!body.some(r => r.some(c => c))) throw new IngestError("The file has column names but no data rows. Export the report again and make sure it has results.");
  if (body.length > MAX_ROWS) throw new IngestError(`This file has ${body.length.toLocaleString("en-US")} rows; the limit is ${MAX_ROWS.toLocaleString("en-US")}. Export the top ${MAX_ROWS.toLocaleString("en-US")} rows instead.`);
  const fromName = comp ? "" : domainFromFilename(filename);
  const get: Get = (r, f) => (f in mp && mp[f] < r.length ? r[mp[f]] : "");
  const cooked: [number, Row][] = [];
  body.forEach((r, off) => {
    const line = hi + 2 + off;
    if (!r.some(c => c)) return;
    if (/^(total|grand total|totals|summary)\b/i.test((r[0] || "").trim())) return;
    res.total_rows++;
    if (kind === "keywords" && !inMarket(get(r, "country"))) { res.other_country++; return; }
    try { cooked.push([line, (kind === "pages" ? pageRow : kwRow)(r, get, comp || fromName, res.source_tool, euro)]); }
    catch (e) { if (!(e instanceof Bad)) throw e; res.rejected.push({ line, reason: e.message, value: (get(r, REQUIRED[kind!][0]) || "").slice(0, 80) }); }
  });
  if (res.other_country && !cooked.length && !res.rejected.length)
    throw new IngestError(`Every row in this file is for another country, not ${MARKET[0]}. Export the report for ${MARKET[0]} and upload that.`);
  if (!comp) {
    const hosts = new Map<string, number>(); cooked.forEach(([, r]) => { if (r.url) { const h = cleanDomain(r.url.replace(/^https?:\/\//, "").split(/[/?#]/)[0]); hosts.set(h, (hosts.get(h) || 0) + 1); } });
    if (hosts.size) {
      comp = [...hosts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      res.warnings.push(`You did not enter a competitor domain, so we used '${comp}' from the page addresses in the file.`);
      const other = [...hosts.entries()].filter(([h]) => h !== comp).reduce((a, [, n]) => a + n, 0);
      if (other) res.warnings.push(`${other} rows have addresses on other websites; they were saved under '${comp}'. Upload them separately if that is wrong.`);
    } else if (fromName) {
      comp = fromName; res.warnings.push(`You did not enter a competitor domain, so we used '${comp}' from the file name.`);
    } else if (kind === "keywords" || cooked.length) throw new IngestError("Tell us which competitor this file is about (for example example.com). The file has no page addresses we can learn it from.");
  }
  if (res.other_country) res.warnings.push(`${res.other_country} rows are for other countries. They were left out because this site works in ${MARKET[0]}.`);
  res.competitor = comp; const token = brandToken(comp), best = new Map<string, Row>();
  for (const [, row] of cooked) {
    row.competitor = row.competitor_domain = comp;
    if (kind === "keywords" && row.branded === null) row.branded = !!(token && normKw(row.keyword).replace(/[^a-z0-9]/g, "").includes(token));
    const key = kind === "keywords" ? row.keyword : urlKey(row.url), old = best.get(key);
    if (!old) { best.set(key, row); continue; }
    res.duplicates++; if (better(kind, row, old)) best.set(key, row);
  }
  res.rows = [...best.values()];
  if (kind === "pages" && !("traffic" in mp)) res.warnings.push("No traffic column found, so page traffic is left empty (DATA NOT AVAILABLE).");
  if (kind === "keywords") {
    if (!("volume" in mp)) res.warnings.push("No search volume column found, so volume is left empty (DATA NOT AVAILABLE).");
    if (!("position" in mp)) res.warnings.push("No position column found, so ranking position is left empty (DATA NOT AVAILABLE).");
  }
  if (!res.rows.length && !res.rejected.length) res.warnings.push("The file has column names but no data rows.");
  res.status = !res.rows.length ? "failed" : res.rejected.length ? "partial" : "done";
  res.reason = summarizeReason(res.rows, res.rejected, res.duplicates, res.other_country);
  return res;
}

// ---------------------------------------------------------------- database columns (both old and new names are written)
export const PAGE_COLS = ["url", "traffic", "keywords_count", "top_keyword", "top_kw_volume", "top_kw_position", "page_type", "competitor", "competitor_domain", "source_tool"];
export const KW_COLS = ["keyword", "volume", "difficulty", "kd", "cpc", "position", "traffic", "url", "branded", "informational", "commercial", "transactional", "serp_features", "competitor", "competitor_domain", "source_tool"];
// The columns this file really has. Two exports of one site often hold the same phrases with different columns; writing empty values for the
// missing ones would wipe the difficulty and page address that the other file brought. Same as save_columns / keep_known in ingest.py.
export function saveColumns(res: IngestResult): string[] {
  const always = ["competitor", "competitor_domain", "source_tool", "keyword", "branded", "informational", "commercial", "transactional", ...(res.kind === "pages" ? ["url"] : [])];
  return (res.kind === "pages" ? PAGE_COLS : KW_COLS).filter(c => !(c === "position" && "locations" in res.mapping)   // there it is an average over countries: never overwrite a real position with it
    && (always.includes(c) || (c === "kd" ? "difficulty" : c) in res.mapping));
}
// Fills columns this file does not have from the rows already stored for this site + competitor. Call it just before the upsert.
export function keepKnown(res: IngestResult, rows: Row[], stored: Row[]): Row[] {
  const has = new Set(saveColumns(res)), key = res.kind === "pages" ? "url" : "keyword", old = new Map(stored.map(r => [r[key], r]));
  return rows.map(r => Object.fromEntries(Object.entries(r).map(([c, v]) => [c, has.has(c) ? v : old.get(r[key])?.[c] ?? v])));
}
