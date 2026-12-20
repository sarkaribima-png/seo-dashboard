"use client";
import { useState } from "react";
import { runContent } from "@/lib/supabase";
import { plainRun } from "@/components/ui";

// One click for the owner: builds a fresh 4-week content plan from the uploaded competitor files. No GitHub screens.
export default function CreatePlanButton({ site, label = "Create my plan" }: { site: string; label?: string }) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [ok, setOk] = useState(true);
  async function go() {
    if (!site) return; setBusy(true); setMsg("");
    const r = await runContent("contentplan", site); setBusy(false); setOk(r.ok);
    setMsg(r.ok ? "Started. Your plan is being made and will be ready in about 2 to 5 minutes. You can leave this page. Then open Content plan or refresh this page." : (r.message ? plainRun(r.message) : "The plan could not be started. Please try again in a minute."));
  }
  return (<span style={{ display: "inline-block" }}><button className="primary" disabled={busy || !site} onClick={go}>{busy ? "Starting…" : label}</button>
    {msg && <span className={`small ${ok ? "up" : "down"}`} role="status" style={{ display: "block", marginTop: 8, maxWidth: 420 }}>{msg}</span>}</span>);
}
