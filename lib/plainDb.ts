// One place that turns a database error into a sentence an owner can read. Never shows table names, codes or SQL.
// Use it for every message that comes from supabase-js: setMsg(plainDb(error)).
export const LATEST_SQL = "Run the latest database update first (schema_v40.sql).";
// Things that only exist after schema_v39.sql / schema_v40.sql. If one of them is missing, say exactly which update is needed.
export function needsLatestSql(e: any): boolean {
  const m = String((e && (e.message || e.details)) || e || "");
  return /approve_and_publish_post|save_post_edit|autoblog|report_brand|mcp_tokens|edited_at|remote_id|rewrite_post|doctor_confirmed|publish_on|prepare_count|\bfocus\b/i.test(m) && /schema cache|does not exist|could not find|42703|42883|PGRST20\d/i.test(m + " " + (e?.code || ""));
}
// The raw message, for the "Details for your web helper" box only. Anything that looks like a key, a login token or an e-mail address is blanked out.
export function rawDb(e: any): string {
  if (!e) return "";
  const t = typeof e === "string" ? e : [e.code && `code ${e.code}`, e.message, e.details, e.hint && `hint: ${e.hint}`].filter(Boolean).join(" | ") || String(e);
  return t.replace(/eyJ[\w-]+(\.[\w-]+)*/g, "[hidden]").replace(/\b(gh[pousr]_|github_pat_|sk-|sb_|sbp_)\w[\w-]*/g, "[hidden]").replace(/(bearer|apikey|password|token|secret)(["'\s:=]+)[^\s"',|]+/gi, "$1$2[hidden]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[e-mail]").replace(/\b[A-Za-z0-9_-]{40,}\b/g, "[hidden]").slice(0, 600);
}
export function plainDb(e: any, fallback = "Something went wrong and nothing was changed. Please try again in a minute."): string {
  const m = String((e && (e.message || e.details || e.hint)) || e || "");
  if (!m) return fallback;
  // Raised on purpose by our own database functions (code P0001): already plain English.
  if (e?.code === "P0001") return m;
  if (needsLatestSql(e)) return LATEST_SQL;
  if (/schema cache|could not find the table|relation .* does not exist|does not exist|PGRST20\d|42P01|42703|column .* of/i.test(m))
    return "This part is not ready yet. Please ask your web helper to finish the latest update.";
  if (/permission|policy|row-level|jwt|not authenticated|PGRST30\d|\b40[13]\b|42501/i.test(m)) return "You do not have permission to do that. Please sign in again or ask your web helper.";
  if (/duplicate|already exists|23505/i.test(m)) return "That already exists, so nothing new was added.";
  if (/failed to fetch|network|load failed|timeout|timed out/i.test(m)) return "We could not reach the server. Check your internet connection and try again.";
  return fallback;
}
// A post's `error` / `issues` text is written by the agent for the web helper. Show the owner a plain line and keep the technical text out of sight.
// While a post goes out or is written, the agent keeps "Publishing now, started ..." / "Writing now, started ..." in `error`. That is progress, not a problem.
export const isBusyNote = (raw: any) => /^(publishing|writing) now\b/i.test(String(raw || "").trim());
export function plainPostProblem(raw: any): string {
  const t = String(raw || "").trim(); if (!t || isBusyNote(t)) return "";
  if (/^featured image missing/i.test(t)) return "This post has no main picture yet. Add one in WordPress and it will go live at the next run.";
  return "This post could not be published. Open “Problems” to see why and try again.";
}
export function plainPostCheck(raw: any): string {
  return String(raw || "").replace(/^publisher gate\s+(\w+):\s*/i, (_m, g) => ({ reviewer: "Not approved by a person yet: ", word_count: "Length check: ", readability: "Reading level: ", humanizer_lint: "Wording check: ", claims: "Wording check: ", content_present: "Missing content: ", approved: "Not approved: " } as any)[g] || "Quality check: ").replace(/^live check: /i, "Live page check: ");
}
