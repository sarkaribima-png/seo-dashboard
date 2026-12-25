// The client report itself: the same sheet in the dashboard, behind a share link and on paper. Only draws what the database returned.
import { Report, change, cleanBrand, day, fixName, monthName, num, pos, safeUrl } from "@/lib/clientReport";
import { APP_NAME } from "@/lib/brand";
import s from "./report.module.css";

const path = (u: string) => { try { const x = new URL(u); return decodeURI(x.pathname + x.search) || "/"; } catch { return u; } };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const nice = (m: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(m, 1))); return Math.max(2, [1, 2, 5, 10].map(k => k * p).find(k => k >= m) || m); };

// One measure per chart (never two scales in one). A day without data leaves a gap in the line; it is not drawn as zero.
function Chart({ title, unit, rows, get, from, to, color }: { title: string; unit: string; rows: Report["daily"]; get: (r: Report["daily"][0]) => number; from: string; to: string; color: string }) {
  const W = 330, H = 150, L = 34, B = 20, T = 8, n = Math.max(1, daysBetween(from, to)), max = nice(Math.max(...rows.map(get), 1));
  const x = (d: string) => L + (daysBetween(from, d) / n) * (W - L - 6), y = (v: number) => T + (1 - v / max) * (H - T - B);
  const parts: Report["daily"][] = []; rows.forEach((r, i) => { if (i && daysBetween(rows[i - 1].date, r.date) === 1) parts[parts.length - 1].push(r); else parts.push([r]); });
  const top = rows.reduce((a, r) => (get(r) > get(a) ? r : a), rows[0]);
  return (<figure className={s.chart}><figcaption>{title}</figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}, ${day(from)} to ${day(to)}. Highest: ${num(get(top))} on ${day(top.date)}.`}>
      {[0, max / 2, max].map(v => <g key={v}><line x1={L} x2={W - 6} y1={y(v)} y2={y(v)} stroke="var(--line)" /><text x={L - 6} y={y(v) + 3.500} textAnchor="end">{num(v)}</text></g>)}
      <text x={L} y={H - 4}>{day(from)}</text><text x={W - 6} y={H - 4} textAnchor="end">{day(to)}</text>
      {parts.map((p, i) => p.length > 1 ? <polyline key={i} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={p.map(r => `${x(r.date)},${y(get(r))}`).join(" ")} /> : <circle key={i} cx={x(p[0].date)} cy={y(get(p[0]))} r="2.500" fill={color} />)}
      {rows.map(r => <g key={r.date} className={s.day}><rect className={s.hit} x={x(r.date) - (W - L) / n / 2} y={T} width={Math.max(4, (W - L) / n)} height={H - T - B} /><circle className={s.dot} cx={x(r.date)} cy={y(get(r))} r="4" fill={color} stroke="var(--card)" strokeWidth="2" /><title>{`${day(r.date)}: ${num(get(r))} ${unit}`}</title></g>)}
    </svg></figure>);
}
function Kpi({ k, v, now, before, kind }: { k: string; v: string; now?: number | null; before?: number | null; kind: "count" | "position" }) {
  const c = change(kind, now, before);
  return <div><p className={s.k}>{k}</p><p className={s.v}>{v}</p><p className={s.d}>{c.text ? <><span className={c.good == null ? "" : c.good ? s.good : s.low}>{c.text}</span>, before: {kind === "position" ? pos(before) : num(before)}</> : "No comparison"}</p></div>;
}
export default function ReportSheet({ r }: { r: Report }) {
  const b = cleanBrand(r.brand), cur = r.cur, before = r.comparable ? r.prev : null, month = monthName(r.month), last = monthName(r.prev_from), to = r.to || r.from;
  const c = change("count", cur?.clicks, before?.clicks), kinds = new Map<string, number>(); r.fixes.forEach(f => kinds.set(fixName(f.kind), (kinds.get(fixName(f.kind)) || 0) + 1));
  const n = r.next, nothingNext = !n.approved.length && !n.topics.length && !n.to_read && !n.fixes_waiting, span = daysBetween(r.from, to) + 1;
  return (<article className={s.sheet} style={{ ["--brand" as any]: b.color }}>
    <header className={s.head}><div className={s.from}>{b.logo_url && <img src={b.logo_url} alt={b.agency ? "" : "Logo"} referrerPolicy="no-referrer" />}<span>{b.agency || (b.logo_url ? "" : APP_NAME)}</span></div>{b.contact && <p className={s.contact}>{b.contact}</p>}</header>
    <h1>{r.site.domain}</h1><p className={s.sub}>Report for {month}{!r.whole && r.to ? `, up to ${day(r.to)}` : ""}</p>
    {cur ? <>
      <p className={s.sum}>People clicked through to this website from Google {num(cur.clicks)} {Number(cur.clicks) === 1 ? "time" : "times"}{c.text ? c.text === "no change" ? ", the same as the month before" : `, ${c.text} than the ${r.whole ? "month before" : "same days of the month before"}`.replace("up from 0 than the", "up from 0 in the") : ""}.</p>
      <div className={s.kpis}><Kpi k="Clicks from Google" v={num(cur.clicks)} now={cur.clicks} before={before?.clicks} kind="count" /><Kpi k="Times shown on Google" v={num(cur.impressions)} now={cur.impressions} before={before?.impressions} kind="count" /><Kpi k="Average position" v={pos(cur.position)} now={cur.position} before={before?.position} kind="position" /></div>
      <p className={s.note}>{before ? `Compared with ${r.whole ? last : `${day(r.prev_from)} to ${day(r.prev_to!)}`}. ` : `There is no full data for ${last}, so nothing is compared. `}Position 1 is the top; a lower number is better.{cur.days < span * 0.8 ? ` Google reported numbers for ${cur.days} of ${span} days.` : ""}</p>
      {r.daily.length > 1 && <><h2>Day by day</h2><div className={s.charts}><Chart title="Clicks" unit="clicks" rows={r.daily} get={d => Number(d.clicks)} from={r.from} to={to} color="var(--c1)" /><Chart title="Times shown" unit="times shown" rows={r.daily} get={d => Number(d.impressions)} from={r.from} to={to} color="var(--c2)" /></div></>}
      <h2>Most visited pages from Google</h2>
      {r.pages.length ? <table><thead><tr><th>Page</th><th className={s.r}>Clicks</th>{before && <th className={`${s.r} ${s.hideSm}`}>Before</th>}<th className={`${s.r} ${s.hideSm}`}>Shown</th><th className={s.r}>Position</th></tr></thead>
        <tbody>{r.pages.map(p => <tr key={p.page}><td>{path(p.page)}</td><td className={s.r}>{num(p.clicks)}</td>{before && <td className={`${s.r} ${s.hideSm}`}>{num(p.prev_clicks || 0)}</td>}<td className={`${s.r} ${s.hideSm}`}>{num(p.impressions)}</td><td className={s.r}>{pos(p.position)}</td></tr>)}</tbody></table> : <p>No page was shown on Google in this month.</p>}
    </> : <p className={s.sum}>There are no Google Search Console numbers for {month}.{r.first_day ? ` The numbers we have start on ${day(r.first_day)} ${r.first_day.slice(0, 4)}.` : " Search Console is not connected yet, or has not sent data."}</p>}
    <h2>Posts published</h2>
    {r.posts.length ? <ul className={s.rows}>{r.posts.map((p, i) => { const u = safeUrl(p.url); return <li key={i}><span>{u ? <a href={u} target="_blank" rel="noopener noreferrer">{p.title}</a> : p.title}{u && <small>{u}</small>}</span><time dateTime={p.date}>{day(p.date)}</time></li>; })}</ul> : <p>No new post was published in {month}.</p>}
    <h2>Improvements on existing pages</h2>
    {r.fixes.length ? <><ul className={s.rows}>{[...kinds].map(([k, x]) => <li key={k}><span>{k}</span><span className={s.r}>{x} {x === 1 ? "time" : "times"}</span></li>)}</ul></> : <p>No page changes were made in {month}.</p>}
    <h2>Next steps</h2>
    {nothingNext ? <p>Nothing is planned yet.</p> : <ul className={s.rows}>
      {n.approved.map((p, i) => <li key={"a" + i}><span>{p.title}<small>Approved, will be published</small></span>{p.date && <time dateTime={p.date}>{day(p.date)}</time>}</li>)}
      {n.topics.map((p, i) => <li key={"t" + i}><span>{p.title}<small>Topic chosen, to be written</small></span>{p.date && <time dateTime={p.date}>{day(p.date)}</time>}</li>)}
      {!!n.to_read && <li className="noprint"><span>{n.to_read} {n.to_read === 1 ? "draft" : "drafts"} to read and approve</span></li>}{!!n.fixes_waiting && <li className="noprint"><span>{n.fixes_waiting} suggested page {n.fixes_waiting === 1 ? "change" : "changes"} to decide</span></li>}</ul>}
    <footer className={s.end}><p>Clicks, times shown and position: Google Search Console, added up per page. The average position counts each page by how often it was shown. Next steps as of {day(r.as_of)}.{!b.agency && ` Made with ${APP_NAME}.`}</p></footer>
  </article>);
}
