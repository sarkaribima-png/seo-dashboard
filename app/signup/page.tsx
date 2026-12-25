"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase, configured } from "@/lib/supabase";
import { SIGNUP_OPEN, SUPPORT } from "@/lib/brand";
import { Notice } from "@/components/ui";
import { Split, publicCss as s } from "@/components/Public";

const plain = (m: string) =>
  /password/i.test(m) ? "Please choose a stronger password: at least 8 characters, not a common word." :
  /not allowed|disabled/i.test(m) ? "Sign-up is by invitation." :
  /rate|too many|seconds/i.test(m) ? "Too many tries. Wait a minute, then try again." :
  /email/i.test(m) ? "That email address does not look right. Check it and try again." :
  /fetch|network/i.test(m) ? "We could not reach the server. Check your internet connection and try again." : "We could not create the account. Try again in a minute.";

export default function Signup() {
  const router = useRouter(); const [email, setEmail] = useState(""); const [pw, setPw] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false);
  if (!SIGNUP_OPEN) return (<Split title="Sign-up is by invitation" sub="New accounts are opened by us, one by one.">
    <p>{SUPPORT ? <>Write to <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a> and tell us which website you want to work on.</> : "Ask the person who told you about this tool for an invitation."}</p>
    <p className={s.foot}><Link href="/login">Sign in</Link></p></Split>);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setErr(""); if (pw.length < 8) return setErr("Please use at least 8 characters for the password.");
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password: pw, options: { emailRedirectTo: window.location.origin + "/start" } });
    setBusy(false); if (error) setErr(plain(error.message)); else if (data.session) router.replace("/start"); else setSent(true);
  }
  if (sent) return (<Split title="Check your email" sub={<>We sent a link to <b>{email.trim()}</b>. Open it to confirm the address and start your trial.</>}>
    <p className="small muted">Nothing there after a few minutes? Look in the spam folder. If you already have an account with this address, no email is sent: sign in instead.</p>
    <p className={s.foot}><Link href="/login">Sign in</Link><button className="linkbtn" onClick={() => setSent(false)}>Use another address</button></p></Split>);
  return (<Split title="Create your account" sub="Free for 14 days, for one website. No card needed.">
    <form onSubmit={go}>
      {!configured && <Notice kind="bad">This page is not connected yet. Please try again later.</Notice>}
      <label>Email<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <label>Password, at least 8 characters<input type="password" autoComplete="new-password" minLength={8} value={pw} onChange={e => setPw(e.target.value)} required /></label>
      {err && <Notice kind="bad">{err}</Notice>}
      <button className="pri" disabled={busy}>{busy ? "Creating your account…" : "Create account"}</button>
      <p className="small muted" style={{ margin: 0 }}>By creating an account you accept the <Link href="/terms">terms</Link> and the <Link href="/privacy">privacy notice</Link>.</p>
    </form>
    <p className={s.foot}><Link href="/login">I already have an account</Link></p>
  </Split>);
}
