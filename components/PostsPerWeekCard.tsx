"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { plainError } from "@/lib/owner";

// "How many posts per week" setting. Writes site_settings_owner.max_posts_per_week only.
export default function PostsPerWeekCard({ siteId }: { siteId: string }) {
  const [val, setVal] = useState<number>(3); const [saved, setSaved] = useState<number | null>(null);
  const [msg, setMsg] = useState(""); const [bad, setBad] = useState(false); const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!siteId) return; let live = true; setMsg(""); setSaved(null);
    supabase.from("site_settings_owner").select("max_posts_per_week").eq("site_id", siteId).maybeSingle().then(({ data, error }) => {
      if (!live) return;
      if (error) { setBad(true); setMsg(plainError(error)); return; }
      const v = data?.max_posts_per_week; if (typeof v === "number") { setVal(v); setSaved(v); }
    });
    return () => { live = false; };
  }, [siteId]);

  async function save() {
    setBusy(true); setMsg(""); setBad(false);
    const n = Math.max(1, Math.min(14, Math.round(val || 1))); setVal(n);
    const { error } = await supabase.from("site_settings_owner").upsert({ site_id: siteId, max_posts_per_week: n, updated_at: new Date().toISOString() }, { onConflict: "site_id" });
    setBusy(false);
    if (error) { setBad(true); setMsg(plainError(error)); return; }
    setSaved(n); setMsg(`Saved. Your plan will suggest up to ${n} ${n === 1 ? "post" : "posts"} each week.`);
  }

  return (<div className="panel" style={{ maxWidth: 560 }}>
    <h2>How many posts each week?</h2>
    <p className="muted small">This is the most posts your plan will suggest in one week. Fewer posts means less to read and approve. You can change this at any time.</p>
    <div className="row">
      <input type="number" inputMode="numeric" min={1} max={14} value={val} onChange={e => setVal(+e.target.value)} style={{ width: 90 }} aria-label="Posts per week" />
      <span>posts per week</span><span className="sp" />
      <button className="pri" onClick={save} disabled={busy || !siteId || val === saved}>{busy ? "Saving…" : "Save"}</button></div>
    {msg && <p className={`small ${bad ? "down" : "up"}`} role="status" style={{ margin: 0 }}>{msg}</p>}
  </div>);
}
