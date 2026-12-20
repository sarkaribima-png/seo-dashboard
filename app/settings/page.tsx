"use client";
import { useEffect, useState } from "react";
import Shell from "@/components/Shell";
import SiteSelect from "@/components/SiteSelect";
import PostsPerWeekCard from "@/components/PostsPerWeekCard";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";

export default function Settings() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState("");
  useEffect(() => { supabase.from("sites").select("id,domain,active").order("id").then(({ data }) => { const s = (data || []).filter((x: any) => x.active !== false); setSites(s); if (s.length) setSite(pickSite(s)); }); }, []);
  return (<Shell>
    <div className="row"><h1 style={{ margin: 0 }}>Settings</h1><span className="sp" />{sites.length > 1 && <SiteSelect sites={sites} value={site} onChange={setSite} />}</div>
    {site ? <PostsPerWeekCard siteId={site} /> : <p className="muted">No websites yet.</p>}
  </Shell>);
}
