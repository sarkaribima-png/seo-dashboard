// One place that turns a database error into a sentence an owner can read. Never shows table names, codes or SQL.
// Use it for every message that comes from supabase-js: setMsg(plainDb(error)).
export function plainDb(e: any, fallback = "Something went wrong and nothing was changed. Please try again in a minute."): string {
  const m = String((e && (e.message || e.details || e.hint)) || e || "");
  if (!m) return fallback;
  if (/schema cache|could not find the table|relation .* does not exist|does not exist|PGRST20\d|42P01|42703|column .* of/i.test(m))
    return "This part is not ready yet. Please ask your web helper to finish the latest update.";
  if (/permission|policy|row-level|jwt|not authenticated|PGRST30\d|\b40[13]\b|42501/i.test(m)) return "You do not have permission to do that. Please sign in again or ask your web helper.";
  if (/duplicate|already exists|23505/i.test(m)) return "That already exists, so nothing new was added.";
  if (/failed to fetch|network|load failed|timeout|timed out/i.test(m)) return "We could not reach the server. Check your internet connection and try again.";
  return fallback;
}
// A post's `error` / `issues` text is written by the agent for the web helper. Show the owner a plain line and keep the technical text out of sight.
export function plainPostProblem(raw: any): string {
  const t = String(raw || "").trim(); if (!t) return "";
  if (/^featured image missing/i.test(t)) return "This post has no main picture yet. Add one in WordPress and it will go live at the next run.";
  return "This post could not be published. Open “Needs attention” to see why and try again.";
}
export function plainPostCheck(raw: any): string {
  return String(raw || "").replace(/^publisher gate\s+(\w+):\s*/i, (_m, g) => ({ reviewer: "Not reviewed yet: ", word_count: "Length check: ", readability: "Reading level: ", humanizer_lint: "Wording check: ", claims: "Wording check: ", content_present: "Missing content: ", approved: "Not approved: " } as any)[g] || "Quality check: ").replace(/^live check: /i, "Live page check: ");
}
