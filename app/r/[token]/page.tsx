import type { Metadata } from "next";
import { cache } from "react";
import ReportSheet from "@/components/ReportSheet";
import { openShare } from "@/lib/shares";
import { cleanBrand, monthName } from "@/lib/clientReport";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const open = cache(openShare);
// A shared report. No sign-in, no way from here into the dashboard, not for search engines, and the address is not passed on to other websites.
export async function generateMetadata({ params }: { params: { token: string } }): Promise<Metadata> {
  const r = await open(params.token);
  return { title: r ? `${cleanBrand(r.brand).agency || r.site.domain}: report for ${monthName(r.month)}` : "Report", description: "", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };
}
export default async function Shared({ params }: { params: { token: string } }) {
  const r = await open(params.token);
  if (!r) return (<main className="center" style={{ padding: 20 }}><div className="empty"><h1>This link does not work any more</h1><p>It has expired or was stopped. Ask the person who sent it for a new one.</p></div></main>);
  return <main style={{ maxWidth: 834, margin: "0 auto", padding: "20px" }}><ReportSheet r={r} /></main>;
}
