"use client";
import { getCurrentSite, Cur } from "@/lib/currentSite";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

// Three places for daily work. Everything else still exists, under "Advanced".
const ADVANCED: [string, [string, string][]][] = [
  ["Posts, in detail", [["/today", "One topic at a time"], ["/plan", "Topic calendar"], ["/posts", "All posts"], ["/upload", "Upload, in detail"], ["/content", "Content ideas"], ["/publisher", "Publisher"], ["/post-performance", "Post performance"], ["/brain", "Site Brain"]]],
  ["Websites", [["/?all=1", "All projects"], ["/sites", "Sites"], ["/team", "Team & access"], ["/system", "System check"]]],
  ["Search work", [["/weekly-actions", "Weekly actions"], ["/proposals", "Page changes"], ["/strategy", "Strategy"], ["/audits", "Audits"], ["/tech", "Tech"], ["/fixer", "Fixer"], ["/keywords", "Keywords"], ["/onpage", "Old pages"], ["/briefs", "Briefs"], ["/seo-brain", "SEO Brain"],
    ["/rank", "Rank a page"], ["/tracking", "Rank tracking"], ["/experiments", "Experiments"], ["/reports", "Reports"], ["/performance", "Performance"], ["/offpage", "Off-page"]]],
];
export default function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter(); const path = usePathname(); const menu = useRef<HTMLDetailsElement>(null);
  const [email, setEmail] = useState(""); const [ready, setReady] = useState(false); const [cur, setCur] = useState<Cur | null>(null);
  useEffect(() => { const f = () => setCur(getCurrentSite()); f(); window.addEventListener("sab-site", f); window.addEventListener("storage", f); return () => { window.removeEventListener("sab-site", f); window.removeEventListener("storage", f); }; }, []);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) router.replace("/login"); else { setEmail(data.session.user.email || ""); setReady(true); }
    });
  }, [router]);
  useEffect(() => {   // the menu closes like a menu: click elsewhere, Escape, or choosing a page
    const shut = () => { if (menu.current?.open) menu.current.open = false; };
    const click = (e: MouseEvent) => { if (menu.current && (!menu.current.contains(e.target as Node) || (e.target as HTMLElement).closest("a"))) shut(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && menu.current?.open) { shut(); menu.current.querySelector("summary")?.focus(); } };
    document.addEventListener("click", click); document.addEventListener("keydown", key); return () => { document.removeEventListener("click", click); document.removeEventListener("keydown", key); };
  }, []);
  if (!ready) return <div className="center muted" role="status"><span><span className="spin" aria-hidden="true" />Loading…</span></div>;
  const L = (href: string, t: string) => <Link key={href} href={href} className={path === href ? "on" : ""} aria-current={path === href ? "page" : undefined}>{t}</Link>;
  return (<>
    <nav className="nav" aria-label="Main"><b className="brand">SEO Agent</b>{L("/home", "My posts")}{L("/status", "Problems")}{L("/settings", "Settings")}
      <details className="more" ref={menu}><summary>Advanced</summary><div className="menu">{ADVANCED.map(([h, links]) => [<p key={h}>{h}</p>, ...links.map(([a, b]) => L(a, b))])}</div></details>
      <span className="sp" />{path !== "/home" && cur && cur.domain && <Link href="/home" className="muted small hide-sm" title="Go to My posts for this project">Project:&nbsp;<b>{cur.domain}</b></Link>}
      <span className="muted small hide-sm">{email}</span>
      <button onClick={async () => { await supabase.auth.signOut(); router.replace("/login"); }}>Sign out</button></nav>
    <main className="wrap">{children}</main></>);
}
