"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { StartFacts, currentStep, startSteps } from "@/lib/selfcheck";

// "Getting started" checklist for the Today page. Every tick comes from real database state for the chosen website; nothing is stored in the browser.
// Connect website -> Upload data -> Create plan -> Approve first post -> First post live. Hidden once all five are done (unless alwaysShow).
// Reads with the signed-in person's own access, so it never shows another website's data. Any read that fails counts as "not done yet", never as an error screen.
const APPROVED = ["approved", "drafting", "in_review", "scheduled", "published"];
export default function GettingStarted({ site, alwaysShow = false, onLoaded }: { site: string; alwaysShow?: boolean; onLoaded?: (allDone: boolean) => void }) {
  const [f, setF] = useState<StartFacts | null>(null);
  const load = useCallback(async () => {
    if (!site) { setF(null); return; }
    const n = async (q: PromiseLike<{ count: number | null; error: any }>) => { try { const r = await q; return r.error ? 0 : r.count || 0; } catch { return 0; } };
    const [siteN, uploads, kw, plan, approved, ideas, published] = await Promise.all([
      n(supabase.from("sites").select("id", { count: "exact", head: true }).eq("id", site)),
      n(supabase.from("competitor_uploads").select("id", { count: "exact", head: true }).eq("site_id", site).in("status", ["done", "partial"])),
      n(supabase.from("competitor_keywords").select("site_id", { count: "exact", head: true }).eq("site_id", site)),
      n(supabase.from("content_plan").select("id", { count: "exact", head: true }).eq("site_id", site)),
      n(supabase.from("content_plan").select("id", { count: "exact", head: true }).eq("site_id", site).in("status", APPROVED)),
      n(supabase.from("content_ideas").select("id", { count: "exact", head: true }).eq("site_id", site).eq("status", "approved")),
      n(supabase.from("content_posts").select("id", { count: "exact", head: true }).eq("site_id", site).eq("status", "published")),
    ]);
    // Connection: are all the saved logins present and the last test not failed? (credential_status never returns the values.) Unknown -> do not block the step.
    let loginsOk: boolean | null = null;
    try {
      const r = await supabase.rpc("credential_status", { p_site: site });
      if (!r.error && Array.isArray(r.data)) loginsOk = r.data.length > 0 && r.data.every((c: any) => c.last_test_ok !== false);
    } catch { /* leave unknown */ }
    setF({ siteExists: siteN > 0, loginsOk, uploads: uploads + (kw > 0 ? 1 : 0), plan, approved: approved + ideas, published });
  }, [site]);
  useEffect(() => { load(); }, [load]);

  const steps = f ? startSteps(f) : null; const cur = steps ? currentStep(steps) : null;
  useEffect(() => { if (steps && onLoaded) onLoaded(cur === null); }, [cur]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!steps) return null;
  if (cur === null && !alwaysShow) return null;
  const done = steps.filter(s => s.done).length;
  return (<div className="card" style={{ marginBottom: 14 }} aria-label="Getting started">
    <div className="row" style={{ marginBottom: 6 }}><h2 style={{ margin: 0 }}>{cur === null ? "You are all set up" : "Getting started"}</h2><span className="sp" /><span className="muted small">{done} of {steps.length} done</span></div>
    <div style={{ height: 6, background: "var(--line)", borderRadius: 4, marginBottom: 12 }} role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}><div style={{ width: `${(done / steps.length) * 100}%`, height: 6, background: "var(--ok)", borderRadius: 4 }} /></div>
    {steps.map((s, i) => (<div key={s.key} className="row" style={{ marginBottom: 8, opacity: s.done || s.key === cur ? 1 : 0.6, alignItems: "flex-start" }}>
      <span aria-hidden style={{ width: 22, height: 22, borderRadius: 11, textAlign: "center", lineHeight: "22px", fontSize: 13, flex: "none", background: s.done ? "var(--ok)" : "transparent", color: s.done ? "#fff" : "var(--mut)", border: `1px solid ${s.done ? "var(--ok)" : "var(--line)"}` }}>{s.done ? "\u2713" : i + 1}</span>
      <div style={{ flex: 1 }}><b>{s.title}</b>{s.done && <span className="muted small"> · done</span>}{s.key === cur && <div className="small muted">{s.hint}</div>}</div>
      {s.key === cur && <Link href={s.href}><button className="pri">{s.cta}</button></Link>}
    </div>))}
  </div>);
}
