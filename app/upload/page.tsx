"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";
import Link from "next/link";
import { Empty, Next, Notice, Skeleton } from "@/components/ui";
import CreatePlanButton from "@/components/CreatePlanButton";
import { plainDb } from "@/lib/plainDb";

const TOOLS: Record<string, string> = { ahrefs: "Ahrefs", semrush: "Semrush", moz: "Moz", gsc: "Google Search Console", ubersuggest: "Ubersuggest", generic: "Other tool" };
const STATE: Record<string, string> = { done: "Imported", partial: "Imported, some rows skipped", failed: "Not imported", processing: "Working…" };
const FIELD: Record<string, string> = { url: "Page address", traffic: "Traffic", keywords_count: "Number of keywords", top_keyword: "Top keyword", top_kw_volume: "Top keyword volume", top_kw_position: "Top keyword position",
  page_type: "Page type", keyword: "Keyword", volume: "Search volume", difficulty: "Difficulty", position: "Position", cpc: "Cost per click", branded: "Brand keyword", informational: "Informational", commercial: "Commercial",
  transactional: "Transactional", intent: "Intent", serp_features: "Search result features" };
const MAX = 4 * 1024 * 1024;
const OKEXT = /\.(csv|tsv|txt|xlsx)$/i;
type Help = { id: string; name: string; who: string; pages: string; keywords: string; tip: string };
// Where to click in each tool. Menu names are as the tools label them today; tools rename things now and then.
const HELP: Help[] = [
  { id: "semrush", name: "Semrush", who: "A competitor's website",
    pages: "Left menu: SEO, then Competitive Research, then Organic Research. Type the competitor's website and click Search. Open the “Pages” tab. Click “Export” above the table and choose CSV.",
    keywords: "Same place (SEO, Competitive Research, Organic Research). Open the “Positions” tab. Click “Export” above the table and choose CSV.",
    tip: "Export the top 10,000 rows at most so the file stays under 4 MB." },
  { id: "ahrefs", name: "Ahrefs", who: "A competitor's website",
    pages: "Open “Site Explorer”, type the competitor's website and click Search. In the left menu under “Organic search” choose “Top pages”. Click “Export” at the top right of the table and choose CSV UTF-8.",
    keywords: "Open “Site Explorer”, type the competitor's website and click Search. In the left menu under “Organic search” choose “Organic keywords”. Click “Export” and choose CSV UTF-8.",
    tip: "Choose “Export 1,000 rows” or a limit that keeps the file under 4 MB." },
  { id: "moz", name: "Moz", who: "A competitor's website",
    pages: "Open “Link Explorer”, type the competitor's website, then choose “Top Pages” in the left menu. Click “Export CSV”. This report shows links, not traffic, so a Semrush or Ahrefs pages file gives a better plan.",
    keywords: "Open “Keyword Explorer”, type the competitor's website and choose “Ranking Keywords”. Click “Export CSV”.",
    tip: "If Moz asks for a file type, choose CSV." },
  { id: "gsc", name: "Google Search Console", who: "Your own website only",
    pages: "Open Search Console, choose your website, then “Performance” and “Search results”. Scroll to the table, open the “Pages” tab. Click “Export” at the top right and choose “Download CSV”.",
    keywords: "Same place (Performance, Search results). Open the “Queries” tab. Click “Export” at the top right and choose “Download CSV”.",
    tip: "This shows your own website, not a competitor's. Leave the competitor box empty or type your own address." },
  { id: "ubersuggest", name: "Ubersuggest", who: "A competitor's website",
    pages: "Open “Traffic Overview”, type the competitor's website and click Search. Open “Top SEO Pages” and click “Export to CSV”.",
    keywords: "Open “Keyword Ideas” or “Traffic Overview”, type the competitor's website, open the keywords list and click “Export to CSV”.",
    tip: "If your tool is not listed, any CSV or Excel export with a column of page addresses or keywords usually works." },
];

type Result = { name: string; ok: boolean; error?: string; status?: string; kind?: string; source_tool?: string; competitor?: string; rows_ok?: number; rows_bad?: number; duplicates?: number;
  reason?: string; mapping?: Record<string, string>; warnings?: string[]; rejected?: { line: number; reason: string; value: string }[]; columns_seen?: string[] };

export default function Upload() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState("");
  const [comp, setComp] = useState(""); const [kind, setKind] = useState("");
  const [busy, setBusy] = useState(false); const [drag, setDrag] = useState(false);
  const [results, setResults] = useState<Result[]>([]); const [prog, setProg] = useState({ i: 0, n: 0, name: "" }); const [tool, setTool] = useState("semrush"); const [what, setWhat] = useState<"pages" | "keywords">("pages"); const [loadingHist, setLoadingHist] = useState(true); const [history, setHistory] = useState<any[]>([]); const [note, setNote] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { supabase.from("sites").select("*").order("id").then(({ data }) => { setSites(data || []); if (data?.length) setSite(pickSite(data)); }); }, []);
  const load = useCallback(async () => {
    if (!site) return;
    const { data, error } = await supabase.from("competitor_uploads").select("*").eq("site_id", site).order("created_at", { ascending: false }).limit(20);
    if (error) setNote(plainDb(error).startsWith("This part is not ready") ? "Upload history is not ready yet. Please ask your web helper to finish the latest update." : "We could not load the upload history just now.");
    else setNote("");
    setHistory(data || []); setLoadingHist(false);
  }, [site]);
  useEffect(() => { load(); }, [load]);

  async function send(files: File[]) {
    if (!files.length) return;
    if (!site) { setNote("Choose a website first."); return; }
    setBusy(true); setResults([]); const out: Result[] = [];
    const { data: s } = await supabase.auth.getSession();
    let idx = 0;
    for (const f of files) {
      idx++; setProg({ i: idx, n: files.length, name: f.name });
      if (!OKEXT.test(f.name)) { out.push({ name: f.name, ok: false, error: `This file type is not supported (${(f.name.split(".").pop() || "unknown").toUpperCase()}). In your SEO tool, export the report again as CSV or Excel (.xlsx).` }); setResults([...out]); continue; }
      if (f.size > MAX) { out.push({ name: f.name, ok: false, error: `The file is too large (${(f.size / 1024 / 1024).toFixed(1)} MB). Keep it under 4 MB, for example the top 10,000 rows of the export.` }); setResults([...out]); continue; }
      const fd = new FormData(); fd.append("file", f); fd.append("site", site); fd.append("kind", kind); fd.append("competitor", comp);
      try {
        const r = await fetch("/api/upload", { method: "POST", headers: { Authorization: `Bearer ${s.session?.access_token}` }, body: fd });
        const j = await r.json().catch(() => ({}));
        out.push({ name: f.name, ...j, ok: !!j.ok, error: j.error || (r.ok ? undefined : "Something went wrong while uploading. Please try again.") });
      } catch { out.push({ name: f.name, ok: false, error: "We could not reach the server. Check your internet connection and try again." }); }
      setResults([...out]);
    }
    setBusy(false); setProg({ i: 0, n: 0, name: "" }); load();
  }
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => { const f = Array.from(e.target.files || []); e.target.value = ""; send(f); };
  const drop = (e: React.DragEvent) => { e.preventDefault(); setDrag(false); if (!busy) send(Array.from(e.dataTransfer.files)); };

  const H = HELP.find(h => h.id === tool)!;
  const okCount = results.filter(r => r.ok).length;
  const nice = (x: number) => x.toLocaleString();
  return (<Shell>
    <div className="pagehead"><h1>Upload competitor files</h1><span className="sp" /><SiteSelect sites={sites} value={site} onChange={setSite} /></div>
    <p className="lede">Your content plan is built from these files. Nothing is made up: if your file has no value for something, we leave it empty.</p>

    <section className="panel" style={{ marginBottom: 14 }} aria-labelledby="h-export">
      <h2 id="h-export">Step 1. Export the report from your SEO tool</h2>
      <div className="tabbar" role="tablist" aria-label="Which tool do you use" style={{ margin: "8px 0 12px" }}>{HELP.map(h => <button key={h.id} role="tab" aria-selected={tool === h.id} className={tool === h.id ? "on" : ""} onClick={() => setTool(h.id)}>{h.name}</button>)}</div>
      <div className="tabbar" role="tablist" aria-label="Which report" style={{ marginBottom: 10 }}>
        <button role="tab" aria-selected={what === "pages"} className={what === "pages" ? "on" : ""} onClick={() => setWhat("pages")}>Top pages</button>
        <button role="tab" aria-selected={what === "keywords"} className={what === "keywords" ? "on" : ""} onClick={() => setWhat("keywords")}>Top keywords</button></div>
      <p style={{ margin: "0 0 8px" }}>{what === "pages" ? H.pages : H.keywords}</p>
      <p className="small muted" style={{ margin: 0 }}><b>Whose data:</b> {H.who}. {H.tip}</p>
    </section>

    <section className="panel" style={{ marginBottom: 14 }} aria-labelledby="h-up">
      <h2 id="h-up">Step 2. Add the file</h2>
      <div className="fields">
        <label>Competitor website (optional if the file has page addresses)<input placeholder="example.com" value={comp} onChange={e => setComp(e.target.value)} /></label>
        <label>What is in the file?<select value={kind} onChange={e => setKind(e.target.value)}><option value="">We will work it out</option><option value="pages">Top pages</option><option value="keywords">Top keywords</option></select></label>
      </div>
      <div className={`dropzone${drag ? " over" : ""}${busy ? " busy" : ""}`} style={{ marginTop: 14 }} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={drop} onClick={() => !busy && input.current?.click()}
        role="button" tabIndex={0} aria-busy={busy} aria-label="Choose files to upload" onKeyDown={e => { if ((e.key === "Enter" || e.key === " ") && !busy) { e.preventDefault(); input.current?.click(); } }}>
        {busy ? <><span className="spin" aria-hidden="true" /><b>Reading file {prog.i} of {prog.n}: {prog.name}</b><div className="muted small">This usually takes under a minute. Please keep this page open.</div></>
          : drag ? <><b>Drop to upload</b><div className="muted small">Let go of the mouse button to start.</div></>
          : <><b>Drop files here, or tap to choose</b><div className="muted small">CSV, TSV or Excel (.xlsx), up to 4 MB each. You can add several files at once.</div>
            <div style={{ marginTop: 12 }}><span className="chip" style={{ background: "var(--acc)", color: "#fff", borderColor: "var(--acc)", minHeight: 40, padding: "0 18px", fontSize: 15 }}>Choose files</span></div></>}
        <input ref={input} type="file" multiple accept=".csv,.tsv,.txt,.xlsx" onChange={pick} style={{ display: "none" }} />
      </div>
      {note && <div style={{ marginTop: 12 }}><Notice kind="warn">{note}</Notice></div>}
      <Next>We read the file and show you below how many rows were used and skipped. Then you can create your content plan.</Next>
    </section>

    <div aria-live="polite">{results.map((r, i) => {
      const k = !r.ok ? "bad" : r.status === "partial" ? "warn" : "ok";
      return (<div className="panel" key={i} style={{ marginBottom: 12, borderLeft: `5px solid var(--${k})` }}>
      <div className="row" style={{ marginBottom: 8 }}><b style={{ wordBreak: "break-all" }}>{r.name}</b><span className="sp" /><span className={`pill ${k}`}>{r.ok ? STATE[r.status || "done"] : STATE.failed}</span></div>
      {!r.ok && <><p style={{ margin: "0 0 6px" }}><b>Why it was not imported:</b> {r.error}</p><p className="small muted" style={{ margin: 0 }}>Nothing from this file was saved. Fix the file or export it again, then add it again.</p></>}
      {r.ok && (<>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(96px,1fr))", gap: 10, marginBottom: 10 }}>
          <div><div style={{ fontSize: 28, fontWeight: 700, color: "var(--ok)" }}>{nice(r.rows_ok || 0)}</div><div className="small muted">{r.kind === "pages" ? "pages" : "keywords"} added</div></div>
          <div><div style={{ fontSize: 28, fontWeight: 700, color: r.rows_bad ? "var(--warn)" : "var(--mut)" }}>{nice(r.rows_bad || 0)}</div><div className="small muted">rows skipped</div></div>
          <div><div style={{ fontSize: 28, fontWeight: 700, color: "var(--mut)" }}>{nice(r.duplicates || 0)}</div><div className="small muted">repeats merged</div></div></div>
        <p style={{ margin: "0 0 6px" }}>For <b>{r.competitor || "your site"}</b>{r.source_tool ? <>. This looks like a {TOOLS[r.source_tool] || r.source_tool} export.</> : "."}{r.reason ? <> {r.reason}</> : null}</p></>)}
      {r.warnings?.map((w, k2) => <p className="small muted" style={{ margin: "4px 0" }} key={k2}>{w}</p>)}
      {!!r.rejected?.length && (<details style={{ marginTop: 8 }}><summary><b className="small">Why rows were skipped{(r.rows_bad || 0) > r.rejected.length ? ` (first ${r.rejected.length} of ${r.rows_bad})` : ""}</b></summary>
        <div className="tw"><table><thead><tr><th>Line in file</th><th>What we saw</th><th>Why it was skipped</th></tr></thead>
          <tbody>{r.rejected.map((x, k3) => <tr key={k3}><td>{x.line}</td><td className="small">{x.value || "–"}</td><td className="small">{x.reason}</td></tr>)}</tbody></table></div></details>)}
      {r.mapping && Object.keys(r.mapping).length > 0 && (<details style={{ marginTop: 8 }}><summary className="small">How we read your columns</summary>
        <table><tbody>{Object.entries(r.mapping).map(([f, h]) => <tr key={f}><td className="small">{FIELD[f] || f}</td><td className="small muted">from the column “{h}”</td></tr>)}</tbody></table></details>)}
      {!r.ok && !!r.columns_seen?.length && <p className="small muted">Columns we saw: {r.columns_seen.join(", ")}</p>}
    </div>); })}</div>
    {!busy && okCount > 0 && <div className="panel hero" style={{ marginBottom: 14, borderLeftColor: "var(--ok)" }}>
      <h2>{okCount === 1 ? "Your file is in." : `${okCount} files are in.`}</h2>
      <div className="btnrow"><CreatePlanButton site={site} label="Create my plan" /><Link href="/plan"><button>See the content plan</button></Link></div>
      <Next>Your plan is made from all the files you have uploaded. It is ready in about 2 to 5 minutes, then topics wait for your OK on Today's post.</Next></div>}

    <div className="panel"><h2>Recent uploads</h2>
      {loadingHist ? <Skeleton rows={2} h={40} /> : !history.length ? <Empty title="No files uploaded yet" text="Upload competitor files to get started. Use Step 1 above to find the right report in your SEO tool." />
      : <div className="stack">{history.map(h => { const k = h.status === "failed" ? "bad" : h.status === "partial" ? "warn" : "ok"; return (<div key={h.id} style={{ borderLeft: `4px solid var(--${k})`, paddingLeft: 12 }}>
          <div className="row" style={{ marginBottom: 2 }}><b className="small" style={{ wordBreak: "break-all", flex: 1, minWidth: 160 }}>{h.filename}</b><span className={`pill ${k}`}>{STATE[h.status] || h.status}</span></div>
          <div className="small muted">{new Date(h.created_at).toLocaleString()} · {h.kind === "pages" ? "Top pages" : "Top keywords"}, {TOOLS[h.source_tool] || "Other tool"} · {h.competitor_domain || "no competitor named"}</div>
          <div className="small">{(h.rows_ok || 0).toLocaleString()} added, {(h.rows_bad || 0).toLocaleString()} skipped{h.reason ? <span className="muted"> · {h.reason}</span> : null}</div></div>); })}</div>}</div>
  </Shell>);
}
