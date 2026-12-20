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
import { Empty, Next, Notice, Skeleton, useConfirm, useFlash } from "@/components/ui";
import GettingStarted from "@/components/GettingStarted";

const OPEN = ["suggested"];

export default function Today() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState(""); const [rows, setRows] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const { flash, show, clear } = useFlash(); const [confirm, dialog] = useConfirm();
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

  async function act(fn: () => Promise<{ ok: boolean; message: any }>, undo?: () => void) {
    setBusy(true); clear(); const r = await fn(); setBusy(false);
    if (r.ok) { show("ok", r.message, undo); setChanging(false); setOwn(""); load(); } else show("bad", plainError(r.message));
  }
  async function approve(it: PlanItem) {
    if (!(await confirm({ title: "Approve this topic?", yes: "Approve", body: <>The post <b>“{it.title}”</b> will be written next. {isMedical(cur) ? `${cur?.reviewer_name || "The doctor"} reads it before anything goes live.` : "You can read it before it goes live."} After you approve, you can stop it any time before it is published, on the Posts to review page.</> }))) return;
    act(() => approveItem(it));
  }
  async function skip(it: PlanItem) {
    if (!(await confirm({ title: "Skip this topic?", yes: "Skip topic", danger: true, body: <>Nothing will be written for <b>“{it.title}”</b>. You can undo this straight afterwards.</> }))) return;
    act(() => skipItem(it), async () => {
      const r = await supabase.from("content_plan").update({ status: "suggested", reason: null }).eq("id", it.id);
      if (r.error) show("bad", "We could not undo that. The topic is still skipped. Nothing else was changed."); else { show("ok", "Put back. The topic is waiting for your OK again."); load(); }
    });
  }
  const w = pick ? whyParts(pick.why) : { reason: "", benefit: "" }; const conf = pick ? confidenceLabel(pick.confidence) : "";

  return (<Shell>
    {dialog}
    <div className="pagehead"><h1>Today's post</h1><span className="sp" />{sites.length > 1 && <SiteSelect sites={sites} value={site} onChange={s => { setSite(s); setChanging(false); clear(); }} />}</div>
    <p className="lede">One topic at a time. Check it, then approve it, change it or skip it.</p>
    <ReviewBanner site={cur} />
    {flash && <Notice kind={flash.kind} action={flash.undo ? { label: "Undo", onClick: () => { const u = flash.undo!; clear(); u(); } } : undefined}>{flash.text}</Notice>}
    {err && <Notice kind="warn">{err}</Notice>}
    {loading && <Skeleton rows={1} h={300} />}
    {!loading && !err && !pick && (lastDone || rows.length > 0 ? <div className="panel"><h2>Nothing to decide today</h2>
      <p className="muted" style={{ marginTop: 0 }}>{lastDone ? "Today's topic is already handled." : "There are no new topic suggestions waiting for you."}</p>
      {lastDone && <p><b>{lastDone.title}</b> <StatusChip status={lastDone.status} /></p>}
      <div className="btnrow"><Link href="/plan"><button className="pri">See the full plan</button></Link><CreatePlanButton site={site} label="Update my plan" /></div>
      <Next>New topics appear here as soon as your plan has them.</Next></div>
      : <Empty title="Upload competitor files to get started" text="Your plan is built from the files you upload from your SEO tools. Once you have uploaded some, we suggest one topic at a time here.">
          <div className="btnrow" style={{ justifyContent: "center" }}><Link href="/upload"><button className="pri">Upload competitor files</button></Link></div>
          <Next>We read your files, then you create a plan, then the topics show up here for your OK.</Next></Empty>)}
    {pick && <div className="panel hero" style={{ maxWidth: 780 }}>
      <div className="row" style={{ marginBottom: 4 }}><span className="chip">{itemDay(pick) === today ? "For today" : `Coming up, ${niceDate(itemDay(pick))}`}</span><span className="sp" /><StatusChip status={pick.status} /></div>
      <h2 style={{ fontFamily: "var(--serif)", fontSize: 26, lineHeight: 1.25, margin: "8px 0" }}>{pick.title}</h2>
      <div className="small muted" style={{ marginBottom: 16 }}>{[typeLabel(pick.post_type), conf].filter(Boolean).join(", ")}</div>
      <dl className="facts" style={{ gridTemplateColumns: "1fr", gap: 2 }}>
        <dt>Why this topic</dt><dd style={{ marginBottom: 10 }}>{w.reason || "DATA NOT AVAILABLE"}</dd>
        <dt>How it helps your website</dt><dd>{w.benefit || "It adds a new page that people can find when they search for this subject on Google."}</dd></dl>
      {isMedical(cur) && <p className="small" style={{ color: "var(--warn)", marginBottom: 0 }}>{cur?.reviewer_name || "The doctor"} will read this post before it goes live.</p>}
      <div className="btnrow" style={{ marginTop: 18 }}>
        <button className="ok big" disabled={busy} onClick={() => approve(pick)}>{busy ? "Working…" : "Approve"}</button>
        <button disabled={busy} aria-expanded={changing} onClick={() => setChanging(!changing)}>Change topic</button>
        <button disabled={busy} onClick={() => skip(pick)}>Skip</button></div>
      <Next>If you approve: the post is written, then {isMedical(cur) ? (cur?.reviewer_name || "the doctor") + " reviews it" : "you read it"}, then it is published.</Next>
    </div>}
    {pick && changing && <div className="panel" style={{ maxWidth: 780, marginTop: 14 }}>
      <h2>Pick a different topic</h2>
      {others.length === 0 && <p className="muted small">There are no other suggestions right now. You can type your own below.</p>}
      {others.slice(0, 6).map(o => (<div className="row" key={o.id} style={{ borderBottom: "1px solid var(--line)", paddingBottom: 10 }}>
        <div style={{ flex: 1, minWidth: 220 }}><b>{o.title}</b><div className="small muted">{whyParts(o.why).reason || "DATA NOT AVAILABLE"}</div></div>
        <button disabled={busy} onClick={() => act(() => swapTopic(pick, o))}>Use this one</button></div>))}
      <div className="row" style={{ marginBottom: 0 }}>
        <input style={{ flex: 1, minWidth: 220 }} aria-label="Your own topic" placeholder="Or type your own topic" value={own} onChange={e => setOwn(e.target.value)} />
        <button disabled={busy || own.trim().length < 5} onClick={() => act(() => ownTopic(pick, own))}>Use my topic</button></div>
      <Next>The new topic takes the same day. It then waits here for your OK. Nothing is written until you approve it.</Next>
    </div>}
    {!loading && !sites.length && <Empty title="No websites yet" text="Ask your web helper to add your website, then come back." />}
  </Shell>);
}
