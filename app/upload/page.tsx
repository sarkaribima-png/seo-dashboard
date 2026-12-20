"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";

const TOOLS: Record<string, string> = { ahrefs: "Ahrefs", semrush: "Semrush", moz: "Moz", gsc: "Google Search Console", ubersuggest: "Ubersuggest", generic: "Other tool" };
const STATE: Record<string, string> = { done: "Imported", partial: "Imported, some rows skipped", failed: "Not imported", processing: "Working…" };
const FIELD: Record<string, string> = { url: "Page address", traffic: "Traffic", keywords_count: "Number of keywords", top_keyword: "Top keyword", top_kw_volume: "Top keyword volume", top_kw_position: "Top keyword position",
  page_type: "Page type", keyword: "Keyword", volume: "Search volume", difficulty: "Difficulty", position: "Position", cpc: "Cost per click", branded: "Brand keyword", informational: "Informational", commercial: "Commercial",
  transactional: "Transactional", intent: "Intent", serp_features: "Search result features" };
const MAX = 4 * 1024 * 1024;

type Result = { name: string; ok: boolean; error?: string; status?: string; kind?: string; source_tool?: string; competitor?: string; rows_ok?: number; rows_bad?: number; duplicates?: number;
  reason?: string; mapping?: Record<string, string>; warnings?: string[]; rejected?: { line: number; reason: string; value: string }[]; columns_seen?: string[] };

export default function Upload() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState("");
  const [comp, setComp] = useState(""); const [kind, setKind] = useState("");
  const [busy, setBusy] = useState(false); const [drag, setDrag] = useState(false);
  const [results, setResults] = useState<Result[]>([]); const [history, setHistory] = useState<any[]>([]); const [note, setNote] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { supabase.from("sites").select("*").order("id").then(({ data }) => { setSites(data || []); if (data?.length) setSite(pickSite(data)); }); }, []);
  const load = useCallback(async () => {
    if (!site) return;
    const { data, error } = await supabase.from("competitor_uploads").select("*").eq("site_id", site).order("created_at", { ascending: false }).limit(20);
    if (error) setNote(/competitor_uploads|does not exist|schema cache/i.test(error.message) ? "Upload history is not ready yet. Ask your developer to run schema_v31.sql once." : "We could not load the upload history just now.");
    else setNote("");
    setHistory(data || []);
  }, [site]);
  useEffect(() => { load(); }, [load]);

  async function send(files: File[]) {
    if (!files.length) return;
    if (!site) { setNote("Choose a site first."); return; }
    setBusy(true); setResults([]); const out: Result[] = [];
    const { data: s } = await supabase.auth.getSession();
    for (const f of files) {
      if (f.size > MAX) { out.push({ name: f.name, ok: false, error: `The file is too large (${(f.size / 1024 / 1024).toFixed(1)} MB). Keep it under 4 MB, for example the top 10,000 rows of the export.` }); setResults([...out]); continue; }
      const fd = new FormData(); fd.append("file", f); fd.append("site", site); fd.append("kind", kind); fd.append("competitor", comp);
      try {
        const r = await fetch("/api/upload", { method: "POST", headers: { Authorization: `Bearer ${s.session?.access_token}` }, body: fd });
        const j = await r.json().catch(() => ({}));
        out.push({ name: f.name, ...j, ok: !!j.ok, error: j.error || (r.ok ? undefined : "Something went wrong while uploading. Please try again.") });
      } catch { out.push({ name: f.name, ok: false, error: "We could not reach the server. Check your internet connection and try again." }); }
      setResults([...out]);
    }
    setBusy(false); load();
  }
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => { const f = Array.from(e.target.files || []); e.target.value = ""; send(f); };
  const drop = (e: React.DragEvent) => { e.preventDefault(); setDrag(false); if (!busy) send(Array.from(e.dataTransfer.files)); };

  return (<Shell>
    <div className="row"><h1 style={{ margin: 0 }}>Upload competitor data</h1><span className="sp" /><SiteSelect sites={sites} value={site} onChange={setSite} /></div>
    <p className="muted small">Upload the “top pages” or “top keywords” export from Ahrefs, Semrush, Moz, Ubersuggest or Google Search Console (CSV or Excel). We work out the columns ourselves, clean the numbers, skip repeats and tell you about any row we could not use. Nothing is invented: a value missing from your file stays empty.</p>
    <div className="card">
      <div className="grid g2">
        <label className="small">Competitor website (optional if the file has page addresses)<input placeholder="example.com" value={comp} onChange={e => setComp(e.target.value)} /></label>
        <label className="small">What is in the file?<select value={kind} onChange={e => setKind(e.target.value)}><option value="">Detect automatically</option><option value="pages">Top pages</option><option value="keywords">Top keywords</option></select></label>
      </div>
      <div onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={drop} onClick={() => !busy && input.current?.click()}
        role="button" tabIndex={0} onKeyDown={e => { if ((e.key === "Enter" || e.key === " ") && !busy) input.current?.click(); }}
        style={{ marginTop: 12, padding: "34px 16px", textAlign: "center", border: `2px dashed ${drag ? "#2563eb" : "#9ca3af"}`, borderRadius: 10, background: drag ? "rgba(37,99,235,.08)" : "transparent", cursor: busy ? "wait" : "pointer" }}>
        <b>{busy ? "Reading your file…" : "Drop files here, or click to choose"}</b>
        <div className="muted small">.csv, .tsv or .xlsx, up to 4 MB each. You can drop several files at once.</div>
        <input ref={input} type="file" multiple accept=".csv,.tsv,.txt,.xlsx" onChange={pick} style={{ display: "none" }} />
      </div>
      {note && <p className="small">{note}</p>}
    </div>

    {results.map((r, i) => (<div className="card" key={i}>
      <div className="row"><b>{r.name}</b><span className="sp" />
        <span style={{ fontWeight: 600, color: r.ok ? (r.status === "partial" ? "#b45309" : "#15803d") : "#b91c1c" }}>{r.ok ? STATE[r.status || "done"] : STATE.failed}</span></div>
      {!r.ok && <p>{r.error}</p>}
      {r.ok && (<p>Added <b>{(r.rows_ok || 0).toLocaleString()}</b> {r.kind === "pages" ? "pages" : "keywords"} for <b>{r.competitor}</b>
        {r.source_tool ? <> (looks like a {TOOLS[r.source_tool] || r.source_tool} export)</> : null}.
        {!!r.rows_bad && <> <b>{r.rows_bad}</b> rows were skipped.</>}{!!r.duplicates && <> {r.duplicates} repeated rows were merged into one.</>}</p>)}
      {r.warnings?.map((w, k) => <p className="small muted" key={k}>{w}</p>)}
      {!!r.rejected?.length && (<><b className="small">Rows we skipped{(r.rows_bad || 0) > r.rejected.length ? ` (first ${r.rejected.length} of ${r.rows_bad})` : ""}</b>
        <div style={{ overflowX: "auto" }}><table><thead><tr><th>Line in file</th><th>What we saw</th><th>Why it was skipped</th></tr></thead>
          <tbody>{r.rejected.map((x, k) => <tr key={k}><td>{x.line}</td><td className="small">{x.value || "–"}</td><td className="small">{x.reason}</td></tr>)}</tbody></table></div></>)}
      {r.mapping && Object.keys(r.mapping).length > 0 && (<details style={{ marginTop: 8 }}><summary className="small">How we read your columns</summary>
        <table><tbody>{Object.entries(r.mapping).map(([f, h]) => <tr key={f}><td className="small">{FIELD[f] || f}</td><td className="small muted">← “{h}”</td></tr>)}</tbody></table></details>)}
      {!r.ok && !!r.columns_seen?.length && <p className="small muted">Columns we saw: {r.columns_seen.join(", ")}</p>}
    </div>))}

    <div className="card"><h2>Recent uploads</h2>
      <div style={{ overflowX: "auto" }}><table><thead><tr><th>When</th><th>File</th><th>Type</th><th>Competitor</th><th>Added</th><th>Skipped</th><th>Result</th></tr></thead>
        <tbody>{history.map(h => (<tr key={h.id} title={h.reason || ""}><td className="small">{new Date(h.created_at).toLocaleString()}</td><td className="small">{h.filename}</td>
          <td className="small">{h.kind === "pages" ? "Top pages" : "Top keywords"} · {TOOLS[h.source_tool] || "Other tool"}</td><td className="small">{h.competitor_domain || "–"}</td>
          <td>{h.rows_ok}</td><td>{h.rows_bad}</td><td className="small"><b>{STATE[h.status] || h.status}</b>{h.reason ? <div className="muted">{h.reason}</div> : null}</td></tr>))}
          {!history.length && <tr><td colSpan={7} className="muted">No uploads yet for this site.</td></tr>}</tbody></table></div></div>
  </Shell>);
}
