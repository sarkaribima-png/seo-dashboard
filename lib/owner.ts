// Plain-English helpers for the owner screens (Today, Plan, Settings).
export type PlanItem = {
  id: number; site_id: string; week_start: string | null; publish_date: string | null; title: string;
  primary_keyword: string | null; post_type: string | null; score: number | null; why: any; confidence: any;
  evidence: any; status: string; reason: string | null; idea_id: number | null; created_at: string;
};

export const STATUS: Record<string, { label: string; color: string }> = {
  suggested: { label: "Waiting for your OK", color: "var(--warn)" },
  approved: { label: "Approved, will be written soon", color: "var(--ok)" },
  changed: { label: "Topic changed", color: "var(--mut)" },
  skipped: { label: "Skipped", color: "var(--mut)" },
  drafting: { label: "Being written", color: "var(--acc)" },
  in_review: { label: "Waiting for doctor's review", color: "var(--warn)" },
  scheduled: { label: "Scheduled to go live", color: "var(--ok)" },
  published: { label: "Live on your site", color: "var(--ok)" },
  failed: { label: "Could not be finished", color: "var(--bad)" },
};

export const POST_TYPE: Record<string, string> = {
  blog: "Blog post", guide: "Guide", faq: "Questions and answers", comparison: "Comparison",
  service: "Service page", location: "Local page", howto: "How-to", listicle: "List post",
};
export const typeLabel = (t?: string | null) => (t ? POST_TYPE[t.toLowerCase()] || t.replace(/_/g, " ") : "");

const clean = (s: any) => String(s ?? "").trim();
// `why` may be text, a list, or an object. Never show raw JSON to the owner.
export function whyParts(why: any): { reason: string; benefit: string } {
  if (why == null || why === "") return { reason: "", benefit: "" };
  if (typeof why === "string") return { reason: clean(why), benefit: "" };
  if (Array.isArray(why)) return { reason: why.map(clean).filter(Boolean).join(" "), benefit: "" };
  if (typeof why === "object") {
    const pick = (...k: string[]) => { for (const x of k) if (why[x] != null && clean(typeof why[x] === "string" ? why[x] : Array.isArray(why[x]) ? why[x].join(" ") : "")) return clean(typeof why[x] === "string" ? why[x] : why[x].join(" ")); return ""; };
    return { reason: pick("reason", "why", "summary", "text", "plain"), benefit: pick("seo_benefit", "benefit", "seo", "expected") };
  }
  return { reason: "", benefit: "" };
}

export function confidenceLabel(c: any): string {
  if (c == null || c === "") return "";
  if (typeof c === "number") { const p = c <= 1 ? c * 100 : c; return p >= 70 ? "Strong match" : p >= 40 ? "Good match" : "Worth a try"; }
  const s = clean(c).toLowerCase();
  return s === "high" ? "Strong match" : s === "medium" || s === "med" ? "Good match" : s === "low" ? "Worth a try" : "";
}

export const isoDay = (d: Date) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 6e4); return z.toISOString().slice(0, 10); };
export const niceDate = (s?: string | null) => {
  if (!s) return "Date not set yet";
  const d = new Date(s + "T12:00:00"); return isNaN(d.getTime()) ? s : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
};
export const mondayOf = (d: Date) => { const x = new Date(d); const k = (x.getDay() + 6) % 7; x.setDate(x.getDate() - k); return x; };
export const itemDay = (r: PlanItem) => r.publish_date || r.week_start || "";

export const isMedical = (s: any) =>
  !!s && (s.reviewer_required === true || /medical|clinic|health/i.test(`${s.niche || ""} ${s.profile || ""}`));

// Plain message when a table is not set up yet or a call fails: no technical words for the owner.
export const plainError = (e: any) => {
  // Messages raised on purpose by our own database functions (code P0001, e.g. "This item is already skipped.") are already plain English.
  if (e?.code === "P0001" && e?.message) return String(e.message);
  const m = String(e?.message || e || "");
  if (/content_plan|site_settings_owner|does not exist|schema cache|not found/i.test(m)) return "This part is not ready yet. Please ask your SEO helper to finish the setup.";
  if (/permission|policy|jwt|not authenticated|401|403/i.test(m)) return "You do not have permission to do that. Please sign in again or ask your SEO helper.";
  return "Something went wrong and nothing was changed. Please try again in a minute.";
};
