// The frame of pages that need no sign-in. Works in server and browser pages.
import { ReactNode } from "react";
import Link from "next/link";
import { Mark } from "@/components/Shell";
import { APP_NAME, COMPANY, SIGNUP_OPEN, SUPPORT } from "@/lib/brand";
import s from "./public.module.css";

export function PublicPage({ children, bare }: { children: ReactNode; bare?: boolean }) {
  return (<div className={s.page}>
    <header className={s.bar}><div className={s.barIn}><Link href="/welcome" className={s.brand}><Mark />{APP_NAME}</Link>
      {!bare && <><Link className={s.link} href="/login">Sign in</Link>{SIGNUP_OPEN && <Link className={`${s.cta} ${s.hideSm}`} href="/signup">Create an account</Link>}</>}</div></header>
    {children}
  </div>);
}
export const Foot = () => (<footer className={s.end}><div className={s.endIn}><span>{COMPANY || APP_NAME}</span>
  <Link className={s.link} href="/privacy">Privacy</Link><Link className={s.link} href="/terms">Terms</Link>{SUPPORT && <a className={s.link} href={`mailto:${SUPPORT}`}>{SUPPORT}</a>}</div></footer>);

// One honest picture of the work: what a finished post looks like in search, and that it waits for a person.
export function Example({ title }: { title?: string }) {
  return (<figure className={s.ex}>{title && <h2>{title}</h2>}
    <div className={s.result}>
      <p className={s.addr}>lakesidebikes.example › blog › how-often-to-service-a-bike</p>
      <p className={s.title}>How often should you service your bike?</p>
      <p className={s.desc}>It depends on how you ride. Here is what wears out first, what you can check at home in five minutes, and when a mechanic should look at it.</p>
      <p className={s.state}><b className="marked">Waiting for your yes</b><span className="muted">Not on the website until you approve it.</span></p>
    </div>
    <figcaption>An example. The shop is made up.</figcaption></figure>);
}
/** Form at the left, the example at the right. Phones show the form only. */
export function Split({ title, sub, children }: { title: string; sub: ReactNode; children: ReactNode }) {
  return (<PublicPage bare><div className={s.split}><main className={s.formSide}><div className={s.form}><h1>{title}</h1><p className={s.sub}>{sub}</p>{children}</div></main>
    <aside className={s.aside}><Example title="It writes the post. You decide if it goes live." /></aside></div></PublicPage>);
}
export function Legal({ title, children }: { title: string; children: ReactNode }) {
  return (<PublicPage><main className={s.doc}><h1>{title}</h1><div className="notice warn" role="note"><div className="grow"><b>Draft for your lawyer.</b> This text is a starting point, not legal advice. Have it checked and completed before you rely on it. Words in [brackets] still have to be filled in.</div></div>{children}</main><Foot /></PublicPage>);
}
export { s as publicCss };
