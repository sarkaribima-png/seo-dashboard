// The monthly client report: the shape that the database function client_report() returns, and small pure helpers. Safe for browser and server.
export type Totals = { clicks: number; impressions: number; position: number | null; days: number };
export type Report = {
  site: { id: string; domain: string }; brand: Brand; month: string; from: string; to: string | null; prev_from: string; prev_to: string | null; whole: boolean; first_day: string | null; last_day: string | null; as_of: string; comparable: boolean;
  cur: Totals | null; prev: Totals | null; daily: { date: string; clicks: number; impressions: number }[];
  pages: { page: string; clicks: number | null; impressions: number | null; position: number | null; prev_clicks: number | null }[];
  posts: { title: string; url: string | null; date: string }[]; fixes: { kind: string; page: string | null; date: string }[];
  next: { approved: { title: string; date: string | null }[]; topics: { title: string; date: string | null }[]; to_read?: number; fixes_waiting?: number };
};
export type Brand = { agency?: string; logo_url?: string; color?: string; contact?: string };
export const DEFAULT = "#005f8a";   // the same as --c1
export const okColor = (c: any) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
export const safeUrl = (u: any): string => { try { const x = new URL(String(u)); return x.protocol === "https:" || x.protocol === "http:" ? x.href : ""; } catch { return ""; } };
/** Brand details as saved -> safe to draw. The logo must be https; a colour too light for white paper is not used for lines and headings. */
export function cleanBrand(b: any): Required<Brand> {
  const s = (v: any, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : ""), logo = safeUrl(b?.logo_url);
  return { agency: s(b?.agency, 80), logo_url: logo.startsWith("https:") ? logo : "", color: okColor(b?.color) && contrast(b.color) >= 3 ? b.color.toLowerCase() : DEFAULT, contact: s(b?.contact, 200) };
}
/** Contrast of a colour against white paper (WCAG). */
export function contrast(hex: string): number {
  const l = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] + 0.05);
}
const at = (d: string) => new Date(d + "T12:00:00Z");
export const monthName = (d: string) => at(d.slice(0, 7) + "-01").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
export const day = (d: string) => at(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const num = (n: number | null | undefined) => (n == null ? "–" : Math.round(Number(n)).toLocaleString("en-IN"));
export const pos = (n: number | null | undefined) => (n == null ? "–" : Number(n).toFixed(1));
/** The last 13 months, newest first, as "2026-02". */
export function lastMonths(today: string, n = 13): string[] {
  const y = +today.slice(0, 4), m = +today.slice(5, 7) - 1; return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - i, 1)).toISOString().slice(0, 7));
}
/** "12% more" / "0.8 places better", or "" when the two months cannot be compared. */
export function change(kind: "count" | "position", now: number | null | undefined, before: number | null | undefined): { text: string; good: boolean | null } {
  if (now == null || before == null) return { text: "", good: null };
  if (kind === "position") { const d = Math.round((before - now) * 10) / 10; return d === 0 ? { text: "no change", good: null } : { text: `${Math.abs(d).toFixed(1)} ${Math.abs(d) === 1 ? "place" : "places"} ${d > 0 ? "better" : "lower"}`, good: d > 0 }; }
  if (!Number(before)) return { text: Number(now) ? "up from 0" : "no change", good: Number(now) ? true : null };
  const p = Math.round(((now - before) / before) * 100); return p === 0 ? { text: "no change", good: null } : { text: `${Math.abs(p)}% ${p > 0 ? "more" : "fewer"}`, good: p > 0 };
}
const FIX: Record<string, string> = { title_meta: "Google title and description improved", schema: "Page details for Google added", internal_link: "Link between pages added", content_add: "New section added", alt_text: "Picture descriptions added", tech_fix: "Technical problem fixed" };
export const fixName = (k: string) => FIX[k] || "Page improved";
