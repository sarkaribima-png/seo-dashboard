"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { placeAfterLogin } from "@/lib/afterLogin";
import { Notice, Spinner } from "@/components/ui";
import { Split, publicCss as s } from "@/components/Public";

// The link from the email signs the person in (supabase-js reads it from the address); then a new password can be saved.
export default function Reset() {
  const router = useRouter(); const [who, setWho] = useState<string | null | undefined>(undefined); const [pw, setPw] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { supabase.auth.getSession().then(({ data }) => setWho(data.session?.user.email || null), () => setWho(null)); }, []);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setErr(""); if (pw.length < 8) return setErr("Please use at least 8 characters.");
    setBusy(true); const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) { setBusy(false); setErr(/different|same/i.test(error.message) ? "This is your old password. Please choose a new one." : /weak|password/i.test(error.message) ? "Please choose a stronger password." : "The password could not be saved. Ask for a new link and try again."); }
    else router.replace(await placeAfterLogin());
  }
  if (who === undefined) return <Split title="Choose a new password" sub="One moment."><Spinner label="Checking the link…" /></Split>;
  if (who === null) return <Split title="This link no longer works" sub="Links can be used once and only for a short time."><p className={s.foot}><Link href="/forgot-password">Send me a new link</Link><Link href="/login">Sign in</Link></p></Split>;
  return (<Split title="Choose a new password" sub={<>For {who}</>}><form onSubmit={go}>
    <label>New password, at least 8 characters<input type="password" autoComplete="new-password" minLength={8} value={pw} onChange={e => setPw(e.target.value)} required /></label>
    {err && <Notice kind="bad">{err}</Notice>}<button className="pri" disabled={busy}>{busy ? "Saving…" : "Save password"}</button></form></Split>);
}
