"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import CreatePlanButton from "@/components/CreatePlanButton";
import SiteSelect from "@/components/SiteSelect";
import ReviewBanner from "@/components/ReviewBanner";
import StatusChip from "@/components/StatusChip";
import { supabase } from "@/lib/supabase";
import { PlanItem, confidenceLabel, isMedical, isoDay, itemDay, niceDate, plainError, typeLabel, whyParts } from "@/lib/owner";
import { approveItem, ownTopic, skipItem, swapTopic } from "@/lib/ownerActions";
import { pickSite } from "@/lib/currentSite";

const OPEN = ["suggested"];

export default function Today() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState(""); const [rows, setRows] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true); const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false); const [own, setOwn] = useState("");
  const cur = sites.find(s => s.id === site);

  useEffect(() => { supabase.from("sites").select("*").order("id").then(({ data }) => { const s = (data || []).filter((x: any) => x.active !== false); setSites(s); if (s.length) setSite(pickSite(s)); else setLoading(false); }); }, []);
  const load = useCallback(async () => {
    if (!site) return; setLoading(true); setErr("");
    const since = isoDay(new Date(Date.now() - 14 * 864e5));
    const r = await supabase.from("content_plan").select("*").eq("site_id", site).gte("week_start", since).order("publish_date", { ascending: true }).limit(200);
    if (r.error) setErr(plainError(r.error)); setRows((r.data || []) as PlanItem[]); setLoading(false);
  }, [site]);
  useEffect(() => { load(); }, [load]);

  const today = isoDay(new Date());
  const open = rows.filter(r => OPEN.includes(r.status));
  // Pick today's topic; otherwise the next one coming up; otherwise the most recent waiting one.
  const pick = open.find(r => itemDay(r) === today) || open.find(r => itemDay(r) > today) || open[open.length - 1];
  const others = open.filter(r => pick && r.id !== pick.id);
  const lastDone = rows.filter(r => !OPEN.includes(r.status) && itemDay(r) === today)[0];

  async function act(fn: () => Promise<{ ok: boolean; message: any }>) {
    setBusy(true); setMsg(""); const r = await fn(); setBusy(false);
    setMsg(r.ok ? r.message : plainError(r.message)); if (r.ok) { setChanging(false); setOwn(""); load(); }
  }
  const w = pick ? whyParts(pick.why) : { reason: "", benefit: "" }; const conf = pick ? confidenceLabel(pick.confidence) : "";

  return (<Shell>
    <div className="row"><h1 style={{ margin: 0 }}>Today's post</h1><span className="sp" />{sites.length > 1 && <SiteSelect sites={sites} value={site} onChange={s => { setSite(s); setChanging(false); setMsg(""); }} />}</div>
    <ReviewBanner site={cur} />
    {err && <div className="card" style={{ marginBottom: 14, borderColor: "var(--warn)" }}>{err}</div>}
    {loading && <p className="muted">Loading…</p>}
    {!loading && !err && !pick && <div className="card"><h2>Nothing to decide today</h2>
      <p className="muted small" style={{ margin: 0 }}>{lastDone ? "Today's topic is already handled." : "There are no new topic suggestions waiting for you."} <Link href="/plan">See the full plan</Link></p>
      {!lastDone && <p style={{ marginBottom: 0 }}>Upload your competitor files, then <CreatePlanButton site={site} /></p>}
      {lastDone && <p style={{ marginBottom: 0 }}><b>{lastDone.title}</b> <StatusChip status={lastDone.status} /></p>}</div>}
    {pick && <div className="card" style={{ maxWidth: 760 }}>
      <div className="row" style={{ marginBottom: 4 }}><span className="muted small">{itemDay(pick) === today ? "For today" : `Coming up, ${niceDate(itemDay(pick))}`}</span><span className="sp" /><StatusChip status={pick.status} /></div>
      <h1 style={{ fontSize: 24, marginBottom: 8 }}>{pick.title}</h1>
      <div className="small muted" style={{ marginBottom: 12 }}>{[typeLabel(pick.post_type), conf].filter(Boolean).join(" · ")}</div>
      <h2>Why this topic</h2>
      <p style={{ marginTop: 0 }}>{w.reason || "DATA NOT AVAILABLE"}</p>
      <h2>How it helps your website</h2>
      <p style={{ marginTop: 0 }}>{w.benefit || "It adds a new page that people can find when they search for this subject on Google."}</p>
      {isMedical(cur) && <p className="small" style={{ color: "var(--warn)" }}>{cur?.reviewer_name || "The doctor"} will read this post before it goes live.</p>}
      <div className="row" style={{ marginTop: 14, marginBottom: 0 }}>
        <button className="ok" disabled={busy} onClick={() => act(() => approveItem(pick))}>Approve</button>
        <button disabled={busy} onClick={() => setChanging(!changing)}>Change topic</button>
        <button disabled={busy} onClick={() => { if (confirm("Skip this topic? Nothing will be written for it.")) act(() => skipItem(pick)); }}>Skip</button>
        {msg && <span className="small muted">{msg}</span>}</div>
    </div>}
    {pick && changing && <div className="card" style={{ maxWidth: 760, marginTop: 14 }}>
      <h2>Pick a different topic</h2>
      {others.length === 0 && <p className="muted small">There are no other suggestions right now. You can type your own below.</p>}
      {others.slice(0, 6).map(o => (<div className="row" key={o.id} style={{ borderBottom: "1px solid var(--line)", paddingBottom: 8 }}>
        <div style={{ flex: 1, minWidth: 220 }}><b>{o.title}</b><div className="small muted">{whyParts(o.why).reason || "DATA NOT AVAILABLE"}</div></div>
        <button disabled={busy} onClick={() => act(() => swapTopic(pick, o))}>Use this one</button></div>))}
      <div className="row" style={{ marginBottom: 0 }}>
        <input style={{ flex: 1, minWidth: 220 }} placeholder="Or type your own topic" value={own} onChange={e => setOwn(e.target.value)} />
        <button disabled={busy || own.trim().length < 5} onClick={() => act(() => ownTopic(pick, own))}>Use my topic</button></div>
    </div>}
    {!loading && !sites.length && <p className="muted">No websites yet.</p>}
  </Shell>);
}
