"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase, configured } from "@/lib/supabase";
import { placeAfterLogin } from "@/lib/afterLogin";
import { SIGNUP_OPEN } from "@/lib/brand";
import { Notice } from "@/components/ui";
import { Split, publicCss as s } from "@/components/Public";

const plainLogin = (m: string) =>
  /not confirmed/i.test(m) ? "Please confirm your email address first. Open the link we sent you." :
  /invalid login|credentials/i.test(m) ? "That email or password is not right. Check both and try again." :
  /rate|too many/i.test(m) ? "Too many tries. Wait a minute, then try again." :
  /fetch|network|failed/i.test(m) ? "We could not reach the server. Check your internet connection and try again." :
  "We could not sign you in. Try again in a minute.";

export default function Login() {
  const router = useRouter(); const [email, setEmail] = useState(""); const [pw, setPw] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
    if (error) { setErr(plainLogin(error.message)); setBusy(false); } else router.replace(await placeAfterLogin());
  }
  return (<Split title="Welcome back" sub="Sign in to pick topics, read finished posts and approve them.">
    <form onSubmit={go}>
      {!configured && <Notice kind="bad">This page is not connected to your data yet. Please ask your web helper to finish the setup.</Notice>}
      <label>Email<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <label><span>Password</span><input type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} required /></label>
      {err && <Notice kind="bad">{err}</Notice>}
      <button className="pri" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
    <p className={s.foot}><Link href="/forgot-password">Forgot your password?</Link>{SIGNUP_OPEN && <Link href="/signup">Create an account</Link>}</p>
  </Split>);
}
