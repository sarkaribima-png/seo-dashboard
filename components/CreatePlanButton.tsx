"use client";
import { useState } from "react";
import { Result, startPlan } from "@/lib/postActions";
import { Details } from "@/components/ui";

// One click for the owner: asks for fresh topics from the uploaded competitor files.
export default function CreatePlanButton({ site, label = "Create my plan" }: { site: string; label?: string }) {
  const [busy, setBusy] = useState(false); const [say, setSay] = useState<Result | null>(null);
  async function go() { if (!site) return; setBusy(true); setSay(null); setSay(await startPlan(site)); setBusy(false); }
  return (<span style={{ display: "inline-block" }}><button className="primary" disabled={busy || !site} onClick={go}>{busy ? "Starting…" : label}</button>
    {say && <span className={`small ${say.ok ? "up" : "down"}`} role="status" style={{ display: "block", marginTop: 8, maxWidth: 420 }}>{say.message}<Details raw={say.raw} /></span>}</span>);
}
