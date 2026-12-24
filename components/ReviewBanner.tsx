"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { isMedical } from "@/lib/owner";

// Shown on health sites when written posts wait for the owner to read and approve them.
export default function ReviewBanner({ site }: { site: any }) {
  const [n, setN] = useState(0); const [unknown, setUnknown] = useState(false);
  useEffect(() => {
    let live = true;
    if (!site?.id || !isMedical(site)) { setN(0); setUnknown(false); return; }
    supabase.from("content_posts").select("id", { count: "exact" }).limit(1)
      .eq("site_id", site.id).eq("status", "draft")
      .then(({ count, error }) => { if (live) { setUnknown(!!error); setN(error ? 0 : count || 0); } });
    return () => { live = false; };
  }, [site]);
  if (!site || !isMedical(site)) return null;
  if (unknown) return <p className="small" style={{ marginBottom: 14, color: "var(--warn)" }}>We could not check whether posts are waiting. Open My posts to make sure. Nothing is published until you approve it.</p>;
  if (!n) return <p className="muted small" style={{ marginBottom: 14 }}>You read and approve every post before it goes live. Nothing is waiting for you right now.</p>;
  return (<div className="card" style={{ marginBottom: 14, borderColor: "var(--warn)" }}>
    <div className="row" style={{ marginBottom: 0 }}>
      <b style={{ color: "var(--warn)" }}>Ready to read</b>
      <span>{n === 1 ? "1 post is" : `${n} posts are`} waiting for you to read and approve.</span>
      <span className="sp" /><Link href="/home"><button className="pri">Read now</button></Link></div></div>);
}
