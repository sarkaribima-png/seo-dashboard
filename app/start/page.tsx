"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Shell from "@/components/Shell";
import { Notice, Skeleton } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { placeAfterLogin } from "@/lib/afterLogin";
import { APP_NAME, SIGNUP_OPEN, lacks41 } from "@/lib/brand";

const STEPS: [string, string][] = [
  ["Connect your website", "Enter its address and login. We test the connection before anything is saved."],
  ["Upload what you know about competitors", "Keyword and page lists you exported from your SEO tool. Topics are chosen from them."],
  ["Prepare posts", "Press one button. A few posts are planned and written for you."],
  ["Read and approve", "Nothing goes live until you have read a post and approved it."],
];
// First visit: opens the trial (once, decided by the server) and shows the way to the first website.
export default function Start() {
  const router = useRouter(); const [state, setState] = useState<"load" | "ready" | "no">("load"); const [why, setWhy] = useState(""); const [trial, setTrial] = useState("");
  useEffect(() => { (async () => {
    const { data } = await supabase.auth.getSession(); if (!data.session) return;      // Shell sends the person to the sign-in page
    if ((await placeAfterLogin()) === "/home") return router.replace("/home");
    const me = data.session.user.id; let acc = await supabase.rpc("my_account");
    if (acc.error && lacks41(acc.error)) return setState("ready");                      // before plans existed: the server decides when the website is added
    if (!acc.error && !acc.data && SIGNUP_OPEN) {
      const r = await fetch("/api/account", { method: "POST", headers: { Authorization: `Bearer ${data.session.access_token}` } }).catch(() => null); const j = await r?.json().catch(() => ({}));
      if (!r?.ok) { setWhy(j?.error || "We could not reach the server. Reload the page to try again."); return setState("no"); }
      acc = await supabase.rpc("my_account");
    }
    const may = await supabase.rpc("may_add_site", { p_user: me }), a: any = acc.data;
    if (may.error || !(may.data as any)?.ok) { setWhy((may.data as any)?.reason || "We could not read your account. Reload the page to try again."); return setState("no"); }
    if (a?.status === "trial" && a.trial_ends_at) setTrial(new Date(a.trial_ends_at).toLocaleDateString("en-GB", { day: "numeric", month: "long" }));
    setState("ready");
  })(); }, [router]);
  return (<Shell>
    <div className="pagehead"><h1>Welcome to {APP_NAME}</h1></div>
    <p className="lede">Four steps to your first post. {trial && <>Your trial runs until {trial}.</>}</p>
    {state === "load" ? <Skeleton rows={1} h={260} /> : <section className="panel" style={{ maxWidth: 720 }}>
      {state === "no" && <Notice kind="warn">{why}</Notice>}
      <ol className="steps">{STEPS.map(([t, d], i) => <li key={t} className={!i ? "now" : ""}><span className="dot" aria-hidden="true">{i + 1}</span><span><b>{t}</b><br /><span className="muted small">{d}</span></span></li>)}</ol>
      {state === "ready" && <div className="btnrow" style={{ marginTop: 18 }}><Link href="/sites/new"><button className="pri">Connect your website</button></Link></div>}
    </section>}
  </Shell>);
}
