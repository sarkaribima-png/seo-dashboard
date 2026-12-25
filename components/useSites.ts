"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { pickSite } from "@/lib/currentSite";
// The websites of this person and the chosen one, the same way on every page that works on one website.
export default function useSites() {
  const [sites, setSites] = useState<any[] | null>(null); const [error, setError] = useState<any>(null); const [site, setSite] = useState("");
  useEffect(() => { supabase.from("sites").select("*").order("id").then(({ data, error }) => { const s = (data || []).filter((x: any) => x.active !== false); setError(error); setSites(s); if (s.length) setSite(pickSite(s)); }); }, []);
  return { sites, error, site, setSite, cur: (sites || []).find(s => s.id === site) };
}
