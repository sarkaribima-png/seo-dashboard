import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { parseFile, keepKnown, IngestError, PAGE_COLS, KW_COLS, Row } from "@/lib/ingest";

export const runtime = "nodejs";
export const maxDuration = 60;
const LIMIT = 4 * 1024 * 1024;   // keeps us under typical serverless request limits (4.5 MB)
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

function plainDbError(msg: string) {
  if (/competitor_uploads|upload_id|competitor_domain|source_tool|difficulty|42P01|42703|does not exist|schema cache/i.test(msg))
    return "The upload area is not ready yet. Please ask your web helper to finish the latest update, then try again.";
  if (/row-level security|permission denied|42501|jwt/i.test(msg)) return "You are not allowed to add data for this site. Sign in again, or ask the site owner for access.";
  return "We could not save the data just now. Nothing was lost: try the same file again in a few minutes (repeated rows are merged, not doubled).";
}

export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace("Bearer ", "");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const auth = createClient(url, key);
  const { data: u, error: ue } = await auth.auth.getUser(token);
  if (ue || !u.user) return NextResponse.json({ ok: false, error: "Please sign in again." }, { status: 401 });
  const sb = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } } });   // acts as the signed-in user: row-level rules apply

  let form: FormData;
  try { form = await req.formData(); } catch { return NextResponse.json({ ok: false, error: "We did not receive a file. Choose a CSV or Excel file and try again." }, { status: 400 }); }
  const file = form.get("file"), site = String(form.get("site") || "").trim();
  const kindIn = String(form.get("kind") || "").trim(), compIn = String(form.get("competitor") || "").trim();
  if (!site) return NextResponse.json({ ok: false, error: "Choose a site first." }, { status: 400 });
  if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "We did not receive a file. Choose a CSV or Excel file and try again." }, { status: 400 });
  const filename = file.name.slice(0, 200);

  const fail = async (reason: string, status = 422, extra: Row = {}) => {
    let uploadId: number | null = null;
    try {
      const { data } = await sb.from("competitor_uploads").insert({ site_id: site, kind: extra.kind || (kindIn === "keywords" ? "keywords" : "pages"), filename, source_tool: extra.source_tool || "generic",
        competitor_domain: extra.competitor || null, rows_ok: 0, rows_bad: extra.rows_bad || 0, status: "failed", reason: reason.slice(0, 1000), details: extra.details || null }).select("id").single();
      uploadId = data?.id ?? null;
    } catch { /* the reason is still shown to the user below */ }
    return NextResponse.json({ ok: false, status: "failed", error: reason, upload_id: uploadId, rows_ok: 0, rows_bad: extra.rows_bad || 0, rejected: extra.rejected || [], columns_seen: extra.columns_seen || [] }, { status });
  };

  if (file.size > LIMIT) return fail(`The file is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Keep it under 4 MB, for example the top 10,000 rows of the export.`);
  let res;
  try { res = parseFile(new Uint8Array(await file.arrayBuffer()), filename, kindIn || null, compIn || null); }
  catch (e: any) { return fail(e instanceof IngestError ? e.message : "We could not read this file. Export it again from your SEO tool as CSV or Excel (.xlsx)."); }

  const details = { mapping: res.mapping, warnings: res.warnings, rejected: res.rejected.slice(0, 100), columns_seen: res.columns_seen };
  const summary = { ok: res.status !== "failed", status: res.status, kind: res.kind, source_tool: res.source_tool, competitor: res.competitor, rows_ok: res.rows.length, rows_bad: res.rejected.length,
    duplicates: res.duplicates, reason: res.reason, mapping: res.mapping, warnings: res.warnings, rejected: res.rejected.slice(0, 100), columns_seen: res.columns_seen };
  if (!res.rows.length) return fail(res.reason, 422, { kind: res.kind, source_tool: res.source_tool, competitor: res.competitor, rows_bad: res.rejected.length, details, rejected: res.rejected.slice(0, 100), columns_seen: res.columns_seen });

  const ins = await sb.from("competitor_uploads").insert({ site_id: site, kind: res.kind, filename, source_tool: res.source_tool, competitor_domain: res.competitor, rows_ok: 0,
    rows_bad: res.rejected.length, status: "processing", details }).select("id").single();
  if (ins.error || !ins.data) return NextResponse.json({ ok: false, status: "failed", error: plainDbError(ins.error?.message || "") }, { status: 500 });
  const upload_id = ins.data.id as number;

  const cols = res.kind === "pages" ? PAGE_COLS : KW_COLS, table = res.kind === "pages" ? "competitor_pages" : "competitor_keywords";
  const on = res.kind === "pages" ? "site_id,competitor,url" : "site_id,competitor,keyword";
  let rows: Row[] = res.rows.map(r => ({ site_id: site, upload_id, ...Object.fromEntries(cols.map(c => [c, r[c] ?? null])) }));
  // A second export of the same site often has fewer columns. Keep what an earlier file already brought (difficulty, page address) instead of writing empty values over it.
  const idCol = res.kind === "pages" ? "url" : "keyword", merged: Row[] = [];
  for (const comp of Array.from(new Set(rows.map(r => r.competitor)))) {
    const stored: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const got = await sb.from(table).select(cols.join(",")).eq("site_id", site).eq("competitor", comp).order(idCol).range(from, from + 999);
      if (got.error) {   // not knowing what is stored, we would wipe it: stop before anything is written
        const why = plainDbError(got.error.message); await sb.from("competitor_uploads").update({ status: "failed", reason: why }).eq("id", upload_id);
        return NextResponse.json({ ok: false, status: "failed", error: why, upload_id, rows_ok: 0, rows_bad: res.rejected.length }, { status: 500 });
      }
      stored.push(...(got.data as any as Row[])); if (got.data.length < 1000) break;
    }
    merged.push(...keepKnown(res, rows.filter(r => r.competitor === comp), stored));
  }
  rows = merged;
  let saved = 0;
  for (const c of chunks(rows, 400)) {
    const { error } = await sb.from(table).upsert(c, { onConflict: on });
    if (error) {
      const why = plainDbError(error.message) + (saved ? ` ${saved} rows were saved before the problem; uploading the same file again is safe.` : "");
      await sb.from("competitor_uploads").update({ status: "failed", reason: why, rows_ok: saved }).eq("id", upload_id);
      return NextResponse.json({ ok: false, status: "failed", error: why, upload_id, rows_ok: saved, rows_bad: res.rejected.length }, { status: 500 });
    }
    saved += c.length;
  }
  await sb.from("competitor_uploads").update({ rows_ok: saved, status: res.status, reason: res.reason || null }).eq("id", upload_id);
  return NextResponse.json({ ...summary, upload_id });
}
