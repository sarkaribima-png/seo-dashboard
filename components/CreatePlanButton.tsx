"use client";
import { useState } from "react";
import { runContent } from "@/lib/supabase";

// One click for the owner: builds a fresh 4-week content plan from the uploaded competitor files. No GitHub screens.
export default function CreatePlanButton({ site, label = "Create my plan" }: { site: string; label?: string }) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState("");
  async function go() {
    if (!site) return; setBusy(true); setMsg("");
    const r = await runContent("contentplan", site); setBusy(false);
    setMsg(r.ok ? "Started. Your plan will appear here in about 2-5 minutes. Refresh this page then." : (r.message || "The plan could not be started. Please try again in a minute."));
  }
  return (<span><button className="primary" disabled={busy || !site} onClick={go}>{busy ? "Starting…" : label}</button>{msg && <span className="muted small" style={{ marginLeft: 10 }}>{msg}</span>}</span>);
}
