"use client";
import { getCurrentSite, Cur } from "@/lib/currentSite";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "SEO Agent";
// A dark strip with a few areas; one area's pages fill the light panel beside it. Daily work is in the first areas, the rest is under "More".
type Area = { label: string; hint: string; icon: string; groups: [string, [string, string][]][] };
const AREAS: Area[] = [
  { label: "Posts", hint: "Prepare, read and approve", icon: "M4 20h4L19 9l-4-4L4 16v4M13.5 6.5l4 4", groups: [["", [["/home", "My posts"], ["/write", "Write & autoblog"], ["/chat", "Ask the assistant"]]]] },
  { label: "Results", hint: "What people see and click", icon: "M4 20h16M6 16v-5M11 16V6M16 16v-8", groups: [["", [["/site", "Google results"], ["/tracking", "Keyword positions"], ["/ai-visibility", "AI visibility"], ["/local", "Google Business"], ["/client-report", "Client report"]]]] },
  { label: "Website", hint: "Problems and fixes", icon: "M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0M3.6 9h16.8M3.6 15h16.8M12 3c-5 5.5-5 12.500 0 18M12 3c5 5.500 5 12.500 0 18", groups: [["", [["/agent", "SEO agent"], ["/status", "Problems"], ["/tech", "Website health"], ["/proposals", "Page changes"]]]] },
  { label: "Setup", hint: "Websites, logins and people", icon: "M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0a2 2 0 0 0-4 0M7 17a2 2 0 1 0 4 0a2 2 0 0 0-4 0", groups: [["", [["/settings", "Settings"], ["/sites", "Websites"], ["/connections", "Connections"], ["/team", "Team & access"], ["/billing", "Plan and usage"]]]] },
  { label: "More", hint: "For your web helper", icon: "M4 6h16M4 12h16M4 18h10", groups: [
    ["Posts, in detail", [["/today", "One topic at a time"], ["/plan", "Topic calendar"], ["/posts", "All posts"], ["/upload", "Upload, in detail"], ["/content", "Content ideas"], ["/publisher", "Publisher"], ["/post-performance", "Post performance"], ["/brain", "Site Brain"]]],
    ["Search work", [["/weekly-actions", "Weekly actions"], ["/strategy", "Strategy"], ["/audits", "Audits"], ["/keywords", "Keywords"], ["/onpage", "Old pages"], ["/briefs", "Briefs"], ["/seo-brain", "SEO Brain"], ["/rank", "Rank a page"], ["/experiments", "Experiments"], ["/fixer", "Fixes, in detail"], ["/performance", "Agent scorecard"], ["/reports", "Reports"], ["/offpage", "Off-page"]]],
    ["System", [["/?all=1", "All projects"], ["/system", "System check"], ["/admin", "Customers and plans"]]]] },
];
const linksOf = (a: Area) => a.groups.flatMap(g => g[1]);
const areaOf = (path: string) => Math.max(0, AREAS.findIndex(a => linksOf(a).some(([h]) => h !== "/" && (path === h || path.startsWith(h + "/")))));

export default function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter(); const path = usePathname() || "";
  const [email, setEmail] = useState(""); const [ready, setReady] = useState(false); const [cur, setCur] = useState<Cur | null>(null);
  const [opened, setOpened] = useState<{ i: number; from: string } | null>(null); const [drawer, setDrawer] = useState(false); const [admin, setAdmin] = useState(false);
  useEffect(() => { const f = () => setCur(getCurrentSite()); f(); window.addEventListener("sab-site", f); window.addEventListener("storage", f); return () => { window.removeEventListener("sab-site", f); window.removeEventListener("storage", f); }; }, []);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) router.replace("/login"); else { setEmail(data.session.user.email || ""); setReady(true); supabase.rpc("is_platform_admin").then(r => setAdmin(r.data === true)); }
    });
  }, [router]);
  useEffect(() => { setDrawer(false); }, [path]);
  useEffect(() => { if (!drawer) return; const k = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [drawer]);
  if (!ready) return <div className="center muted" role="status"><span><span className="spin" aria-hidden="true" />Loading…</span></div>;
  const home = areaOf(path), shown = opened && opened.from === path ? opened.i : home, area = AREAS[shown];      // arriving on a page always shows that page's area
  const on = (h: string) => path === h || (h !== "/" && path.startsWith(h + "/")); const here = AREAS.flatMap(linksOf).find(([h]) => on(h));
  return (<div className={`app${drawer ? " open" : ""}`}>
    <a className="skip" href="#main">Skip to the page</a>
    <aside className="side" id="side">
      <nav className="rail" aria-label="Areas">
        <Link href="/home" className="mark" aria-label={`${APP_NAME}: My posts`} title={APP_NAME}><Mark /></Link>
        {AREAS.map((a, i) => <button key={a.label} type="button" aria-pressed={i === shown} onClick={() => setOpened({ i, from: path })}><span className="ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={a.icon} /></svg></span>{a.label}</button>)}
      </nav>
      <div className="panelnav">
        <Link href="/home" className="proj" title="Go to My posts for this website"><span>{cur?.domain || APP_NAME}</span></Link>
        <nav aria-label="Pages"><p className="areaname"><b>{area.label}</b><span>{area.hint}</span></p>
          {area.groups.map(([h, links]) => <div key={h || area.label}>{h && <p className="grp">{h}</p>}{links.filter(([a]) => a !== "/admin" || admin).map(([a, b]) => <Link key={a} href={a} className={on(a) ? "on" : ""} aria-current={on(a) ? "page" : undefined} onClick={() => setDrawer(false)}>{b}</Link>)}</div>)}</nav>
        <div className="who"><span className="small" title={email}>{email}</span><button onClick={async () => { await supabase.auth.signOut(); router.replace("/login"); }}>Sign out</button></div>
      </div>
    </aside>
    <button className="shade" aria-label="Close the menu" tabIndex={drawer ? 0 : -1} onClick={() => setDrawer(false)} />
    <div className="inset">
      <header className="top noprint"><button className="burger" aria-label="Menu" aria-expanded={drawer} aria-controls="side" onClick={() => setDrawer(!drawer)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg></button>
        {cur?.domain && <><Link href="/home" className="muted">{cur.domain}</Link><span className="muted" aria-hidden="true">›</span></>}<span>{here ? here[1] : AREAS[home].label}</span></header>
      <main className="wrap" id="main">{children}</main>
    </div>
  </div>);
}
// Same family as the CiteStream mark (a highlighter stroke in brackets): here the stroke climbs, like a position in search.
export const Mark = ({ size = 28 }: { size?: number }) => <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true"><path d="M7 20.400 23.600 6.800 25.600 13.400 8.600 26.400z" fill="var(--marker)" /><path d="M11 4H5v24h6M21 4h6v24h-6" fill="none" stroke="currentColor" strokeWidth="3.200" /></svg>;
