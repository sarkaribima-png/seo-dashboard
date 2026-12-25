"use client";
import { useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { Notice } from "@/components/ui";
import { Split, publicCss as s } from "@/components/Public";

export default function Forgot() {
  const [email, setEmail] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin + "/reset-password" });
    setBusy(false);
    if (error) setErr(/rate|too many|seconds/i.test(error.message) ? "Too many tries. Wait a minute, then try again." : "The email could not be sent. Try again in a minute."); else setSent(true);
  }
  const back = <p className={s.foot}><Link href="/login">Back to sign in</Link></p>;
  if (sent) return <Split title="Check your email" sub={<>If there is an account for <b>{email.trim()}</b>, a link to choose a new password is on its way. Open it on this device.</>}>{back}</Split>;
  return (<Split title="Forgot your password?" sub="Enter your email and we send you a link to choose a new one.">
    <form onSubmit={go}><label>Email<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      {err && <Notice kind="bad">{err}</Notice>}<button className="pri" disabled={busy}>{busy ? "Sending…" : "Send the link"}</button></form>{back}</Split>);
}
