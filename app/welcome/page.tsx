import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { Example, Foot, PublicPage, publicCss as s } from "@/components/Public";
import { APP_NAME, Plan, SIGNUP_OPEN, SUPPORT, planLine } from "@/lib/brand";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `${APP_NAME}: blog posts that wait for your yes`, description: "Plans topics from competitor data, writes the posts, and publishes only what you have read and approved." };

// Only what a visitor may read: the database shows public plans to people who are not signed in.
async function plans(): Promise<Plan[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; if (!url || !key) return [];
  try {
    const db = createClient(url, key, { auth: { persistSession: false }, global: { fetch: (u, o) => fetch(u, { ...o, cache: "no-store", signal: AbortSignal.timeout(4000) }) } });
    const r = await db.from("plans").select("*").eq("public", true).order("sort"); return (r.data as Plan[]) || [];
  } catch { return []; }
}
const WORK: [string, string, string][] = [
  ["You", "Connect a website and upload competitor lists", "The keyword and page exports from the SEO tool you already use."],
  [APP_NAME, "Plans topics and writes the posts", "It picks topics your competitors get visits for and you have no page on yet, then writes with the facts you gave it."],
  ["You", "Read, edit, approve", "Change the text, ask for a rewrite, or say no. A post without your approval stays a draft."],
  [APP_NAME, "Publishes on the day you chose and keeps count", "Clicks, impressions and position come from your own Google Search Console."],
];
const DOES: [string, string][] = [
  ["Writes in many languages", "Choose the language and the tone for each post or for the whole website."],
  ["Publishes where your site lives", "WordPress, plain HTML, Shopify, Ghost, Webflow, or your own system through a webhook."],
  ["Finds problems on your pages", "Missing titles, weak descriptions, pictures without text. You approve the page changes it suggests."],
  ["Reports you can hand to a client", "One report a month with your agency’s name and logo, as a PDF or a private link."],
  ["Works with your AI assistant", "Connect an assistant to ask about results and drafts. It cannot approve or publish."],
  ["Several websites, several people", "Give each colleague access to the websites they work on."],
];
export default async function Welcome() {
  const list = await plans(); const mail = SUPPORT ? `mailto:${SUPPORT}` : "";
  return (<PublicPage>
    <main>
      <div className={s.hero}><div className={s.heroIn}><div>
        <h1>Blog posts that wait for your yes</h1>
        <p className={s.say}>{APP_NAME} plans what your website should write about, writes it, and stops. You read each post. Only what you approve goes live.</p>
        <div className={s.ctas}>{SIGNUP_OPEN ? <Link className={s.cta} href="/signup">Create an account</Link> : mail ? <a className={s.cta} href={mail}>Ask for an invitation</a> : null}<Link className={SIGNUP_OPEN || mail ? s.cta2 : s.cta} href="/login">Sign in</Link></div>
      </div><Example /></div></div>
      <section className={s.sect}><h2>Who does what</h2><p>The writing is done for you. The decisions stay with you.</p>
        <ol className={s.ledger}>{WORK.map(([w, t, d]) => <li key={t}><span className={`${s.who} ${w === "You" ? s.you : ""}`}>{w}</span><div><h3>{t}</h3><p>{d}</p></div></li>)}</ol></section>
      <section className={s.sect}><h2>What else it does</h2><p>No tool can promise a position on Google. This one shows you what changed, with your own numbers.</p>
        <dl className={s.does}>{DOES.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></section>
      {list.length > 0 && <section className={s.sect} id="plans"><h2>Plans</h2><p>{SIGNUP_OPEN ? "Start with a 14-day trial for one website. Choose a plan when you are ready." : "Accounts are opened by invitation."}</p>
        <ul className={s.plans}>{list.map(p => <li key={p.id}><h3>{p.name}</h3><p className={s.lim}>{planLine(p)}</p><span className={s.price}>{p.price_text || (mail ? <a href={mail}>Contact us</a> : "Contact us")}</span></li>)}</ul></section>}
    </main><Foot />
  </PublicPage>);
}
