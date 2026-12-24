"use client";
import { setCurrentSite } from "@/lib/currentSite";
// Choosing a site anywhere also changes "the project I am working on" for every other page.
export default function SiteSelect({ sites, value, onChange }: { sites: any[]; value: string; onChange: (v: string) => void }) {
  return (<select className="siteselect" aria-label="Website" value={value} onChange={e => { const s = sites.find(x => x.id === e.target.value); setCurrentSite(e.target.value, s?.domain || ""); onChange(e.target.value); }}>{sites.map(s => <option key={s.id} value={s.id}>{s.domain}</option>)}</select>);
}
