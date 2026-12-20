"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase, configured } from "@/lib/supabase";
import { Notice } from "@/components/ui";

const plainLogin = (m: string) =>
  /invalid login|credentials/i.test(m) ? "That email or password is not right. Check both and try again." :
  /rate|too many/i.test(m) ? "Too many tries. Wait a minute, then try again." :
  /fetch|network|failed/i.test(m) ? "We could not reach the server. Check your internet connection and try again." :
  "We could not sign you in. Try again in a minute.";

export default function Login() {
  const router = useRouter(); const [email, setEmail] = useState(""); const [pw, setPw] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
    setBusy(false); if (error) setErr(plainLogin(error.message)); else router.replace("/");
  }
  return (<div className="login"><form className="panel stack" onSubmit={go}>
    <div><h1 style={{ marginBottom: 4 }}>SEO Agent</h1><p className="muted small" style={{ margin: 0 }}>Sign in to see today's post, your content plan and anything waiting for you.</p></div>
    {!configured && <Notice kind="bad">This page is not connected to your data yet. Please ask your web helper to finish the setup.</Notice>}
    <label className="small" style={{ display: "grid", gap: 4 }}>Email<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
    <label className="small" style={{ display: "grid", gap: 4 }}>Password<input type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} required /></label>
    {err && <Notice kind="bad">{err}</Notice>}
    <button className="pri" disabled={busy} style={{ width: "100%" }}>{busy ? "Signing in…" : "Sign in"}</button>
  </form></div>);
}
