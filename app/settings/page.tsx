"use client";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import PostsPerWeekCard from "@/components/PostsPerWeekCard";
import { Empty, Next, Skeleton } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";

export default function Settings() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState(""); const [loading, setLoading] = useState(true);
  useEffect(() => { supabase.from("sites").select("id,domain,active").order("id").then(({ data }) => { const s = (data || []).filter((x: any) => x.active !== false); setSites(s); if (s.length) setSite(pickSite(s)); setLoading(false); }); }, []);
  return (<Shell>
    <div className="pagehead"><h1>Settings</h1><span className="sp" />{sites.length > 1 && <SiteSelect sites={sites} value={site} onChange={setSite} />}</div>
    <p className="lede">Choices that change how much work lands on you.{sites.find(s => s.id === site) ? <> These apply to <b style={{ color: "var(--ink)" }}>{sites.find(s => s.id === site)?.domain}</b>.</> : null}</p>
    {loading ? <Skeleton rows={1} h={180} /> : site ? <><PostsPerWeekCard siteId={site} /><Next>The change applies the next time your plan is made or updated. Topics already planned stay as they are.</Next></> : <Empty title="No websites yet" text="Ask your web helper to add your website. Settings will appear here." />}
  </Shell>);
}
