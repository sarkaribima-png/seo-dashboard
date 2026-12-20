"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { isMedical } from "@/lib/owner";

// Shown on medical sites when written posts are waiting for the doctor's read-through.
// Links to the existing Posts screen where "Mark as reviewed" and "Approve to publish" already live.
export default function ReviewBanner({ site }: { site: any }) {
  const [n, setN] = useState(0); const [unknown, setUnknown] = useState(false);
  useEffect(() => {
    let live = true;
    if (!site?.id || !isMedical(site)) { setN(0); setUnknown(false); return; }
    supabase.from("content_posts").select("id", { count: "exact" }).limit(1)
      .eq("site_id", site.id).eq("status", "draft").is("reviewed_at", null)
      .then(({ count, error }) => { if (live) { setUnknown(!!error); setN(error ? 0 : count || 0); } });
    return () => { live = false; };
  }, [site]);
  if (!site || !isMedical(site)) return null;
  const who = site.reviewer_name || "The doctor";
  if (unknown) return <p className="small" style={{ marginBottom: 14, color: "var(--warn)" }}>We could not check whether posts are waiting for {who}. Open Posts to review to make sure. Nothing is published without {who}'s review.</p>;
  if (!n) return <p className="muted small" style={{ marginBottom: 14 }}>Health posts are always read by {who} before they go live. Nothing is waiting for review right now.</p>;
  return (<div className="card" style={{ marginBottom: 14, borderColor: "var(--warn)" }}>
    <div className="row" style={{ marginBottom: 0 }}>
      <b style={{ color: "var(--warn)" }}>Review needed</b>
      <span>{n === 1 ? "1 post is" : `${n} posts are`} waiting for {who} to read. It cannot go live until it is reviewed.</span>
      <span className="sp" /><Link href="/posts"><button className="pri">Review now</button></Link></div></div>);
}
