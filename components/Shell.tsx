"use client";
import { getCurrentSite, Cur } from "@/lib/currentSite";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
export default function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter(); const path = usePathname();
  const [email, setEmail] = useState(""); const [ready, setReady] = useState(false); const [cur, setCur] = useState<Cur | null>(null);
  useEffect(() => { const f = () => setCur(getCurrentSite()); f(); window.addEventListener("sab-site", f); window.addEventListener("storage", f); return () => { window.removeEventListener("sab-site", f); window.removeEventListener("storage", f); }; }, []);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) router.replace("/login"); else { setEmail(data.session.user.email || ""); setReady(true); }
    });
  }, [router]);
  if (!ready) return <div className="center muted" role="status"><span><span className="spin" aria-hidden="true" />Loading…</span></div>;
  const L = (href: string, t: string) => <Link href={href} className={path === href ? "on" : ""} aria-current={path === href ? "page" : undefined}>{t}</Link>;
  return (<>
    <nav className="nav" aria-label="Main"><b className="brand">SEO Agent</b>{L("/home", "Home")}{L("/today", "Today's post")}{L("/plan", "Content plan")}{L("/upload", "Upload data")}{L("/posts", "Posts to review")}{L("/status", "Needs attention")}{L("/settings", "Settings")}
      <details className="more"><summary>More tools</summary><div className="nav" style={{ position: "absolute", marginTop: 6, border: "1px solid var(--line)", borderRadius: 10, maxWidth: "min(520px, calc(100vw - 16px))" }}>{L("/?all=1", "All projects")}{L("/system", "System check")}{L("/team", "Team & access")}{L("/weekly-actions", "Weekly actions")}{L("/proposals", "Page changes")}{L("/strategy", "Strategy")}{L("/publisher", "Publisher")}{L("/audits", "Audits")}{L("/tech", "Tech")}{L("/fixer", "Fixer")}{L("/keywords", "Keywords")}{L("/onpage", "Old pages")}{L("/briefs", "Briefs")}{L("/brain", "Site Brain")}{L("/seo-brain", "SEO Brain")}{L("/content", "Content")}{L("/post-performance", "Post performance")}{L("/rank", "Rank a page")}{L("/tracking", "Rank tracking")}{L("/experiments", "Experiments")}{L("/reports", "Reports")}{L("/performance", "Performance")}{L("/offpage", "Off-page")}{L("/sites", "Sites")}</div></details><span className="sp" />{cur && cur.domain && <Link href="/" className="muted small" title="Change project">Project: <b>{cur.domain}</b> · change</Link>}
      <span className="muted small hide-sm">{email}</span>
      <button onClick={async () => { await supabase.auth.signOut(); router.replace("/login"); }}>Sign out</button></nav>
    <main className="wrap">{children}</main></>);
}
