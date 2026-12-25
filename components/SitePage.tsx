"use client";
import Link from "next/link";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import { Empty, Notice, Skeleton } from "@/components/ui";
import { plainDb, rawDb } from "@/lib/plainDb";
import type useSites from "@/components/useSites";
// Head of a page about one website, with its "loading", "no website yet" and "could not be loaded" states.
export default function SitePage({ s, title, lede, children }: { s: ReturnType<typeof useSites>; title: string; lede: string; children: React.ReactNode }) {
  return (<Shell><div className="pagehead"><h1>{title}</h1><span className="sp" />{!!s.sites?.length && <SiteSelect sites={s.sites} value={s.site} onChange={s.setSite} />}</div><p className="lede">{lede}</p>
    {s.error ? <Notice kind="bad" raw={rawDb(s.error)}>{plainDb(s.error, "Your websites could not be loaded. Please refresh in a minute.")}</Notice> : !s.sites ? <Skeleton rows={2} h={130} />
      : !s.sites.length ? <Empty title="No website yet" text="Add your website first."><Link href="/sites/new"><button className="pri">Add a website</button></Link></Empty> : children}</Shell>);
}
export const NotConnected = ({ title, text }: { title: string; text: string }) => <Empty title={title} text={text}><Link href="/connections"><button className="pri">Go to Connections</button></Link></Empty>;
