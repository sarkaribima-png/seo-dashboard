"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";
import Link from "next/link";
import { Empty, Next, Notice, Skeleton } from "@/components/ui";
import FileUpload, { STATE, TOOLS } from "@/components/FileUpload";
import { plainDb } from "@/lib/plainDb";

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

export default function Upload() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState("");
  const [added, setAdded] = useState(0); const [upNote, setUpNote] = useState(""); const [tool, setTool] = useState("semrush"); const [what, setWhat] = useState<"pages" | "keywords">("pages"); const [loadingHist, setLoadingHist] = useState(true); const [history, setHistory] = useState<any[]>([]); const [note, setNote] = useState("");

  useEffect(() => { supabase.from("sites").select("*").order("id").then(({ data }) => { setSites(data || []); if (data?.length) setSite(pickSite(data)); }); }, []);
  const load = useCallback(async () => {
    if (!site) return;
    const { data, error } = await supabase.from("competitor_uploads").select("*").eq("site_id", site).order("created_at", { ascending: false }).limit(20);
    if (error) setNote(plainDb(error).startsWith("This part is not ready") ? "Upload history is not ready yet. Please ask your web helper to finish the latest update." : "We could not load the upload history just now.");
    else setNote("");
    setHistory(data || []); setLoadingHist(false);
  }, [site]);
  useEffect(() => { load(); }, [load]);

  const H = HELP.find(h => h.id === tool)!;
  return (<Shell>
    <div className="pagehead"><h1>Upload competitor files</h1><span className="sp" /><SiteSelect sites={sites} value={site} onChange={setSite} /></div>
    <p className="lede">Your topics are chosen from these files. Nothing is made up: if your file has no value for something, we leave it empty.</p>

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
      <FileUpload key={site} site={site} onNote={setUpNote} onDone={n => { setAdded(n); load(); }} />
      {(upNote || note) && <div style={{ marginTop: 12 }}><Notice kind="warn">{upNote || note}</Notice></div>}
      <Next>We read the file and show you below how many rows were used and skipped. Then press “Prepare my posts” on <Link href="/home">My posts</Link>.</Next>
      {added > 0 && <div style={{ marginTop: 12 }}><Notice kind="ok">{added === 1 ? "Your file is in." : `${added} files are in.`} <Link href="/home"><b>Go to My posts and prepare your posts</b></Link></Notice></div>}
    </section>

    <div className="panel"><h2>Recent uploads</h2>
      {loadingHist ? <Skeleton rows={2} h={40} /> : !history.length ? <Empty title="No files uploaded yet" text="Upload competitor files to get started. Use Step 1 above to find the right report in your SEO tool." />
      : <div className="stack">{history.map(h => { const k = h.status === "failed" ? "bad" : h.status === "partial" ? "warn" : "ok"; return (<div key={h.id} style={{ borderLeft: `4px solid var(--${k})`, paddingLeft: 12 }}>
          <div className="row" style={{ marginBottom: 2 }}><b className="small" style={{ wordBreak: "break-all", flex: 1, minWidth: 160 }}>{h.filename}</b><span className={`pill ${k}`}>{STATE[h.status] || h.status}</span></div>
          <div className="small muted">{new Date(h.created_at).toLocaleString()} · {h.kind === "pages" ? "Top pages" : "Top keywords"}, {TOOLS[h.source_tool] || "Other tool"} · {h.competitor_domain || "no competitor named"}</div>
          <div className="small">{(h.rows_ok || 0).toLocaleString()} added, {(h.rows_bad || 0).toLocaleString()} skipped{h.reason ? <span className="muted"> · {h.reason}</span> : null}</div></div>); })}</div>}</div>
  </Shell>);
}
