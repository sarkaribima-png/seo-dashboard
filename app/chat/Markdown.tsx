// Shows an assistant's answer: paragraphs, headings, lists, tables, bold, italic, code and https links. It builds React elements, so HTML in the text stays plain text. No pictures.
import { ReactNode } from "react";
const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\s][^*\n]*\*|\[[^\]\n]+\]\(https:\/\/[^\s()]+\))/g;
export function inline(t: string): ReactNode[] {
  return t.split(INLINE).map((p, i) => {
    if (i % 2 === 0) return p;
    if (p.startsWith("**")) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith("`")) return <code key={i}>{p.slice(1, -1)}</code>;
    if (p.startsWith("*")) return <em key={i}>{p.slice(1, -1)}</em>;
    const m = p.match(/^\[(.+)\]\((.+)\)$/)!; let host = ""; try { host = new URL(m[2]).hostname; } catch { return p; }
    return <a key={i} href={m[2]} target="_blank" rel="noopener noreferrer nofollow" title={m[2]}>{m[1]}{m[1].includes(host) ? "" : ` (${host})`}</a>;   // always shows where it leads
  });
}
const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
export default function Markdown({ text }: { text: string }) {
  const L = text.replace(/\r/g, "").split("\n"), out: ReactNode[] = []; let i = 0;
  const special = (l: string) => /^\s*([-*•]|\d{1,3}[.)])\s+|^#{1,6}\s|^\s*\|.*\|\s*$/.test(l);
  while (i < L.length) {
    const l = L[i], k = i; if (!l.trim() || /^\s*(-{3,}|\*{3,})\s*$/.test(l)) { i++; continue; }
    const h = l.match(/^#{1,6}\s+(.*)$/); if (h) { out.push(<h3 key={k}>{inline(h[1])}</h3>); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(L[i + 1] || "")) {
      const rows: string[][] = []; for (i += 2; i < L.length && /^\s*\|.*\|\s*$/.test(L[i]); i++) rows.push(cells(L[i]));
      out.push(<div className="tw" key={k}><table><thead><tr>{cells(l).map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead><tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody></table></div>); continue;
    }
    const li = l.match(/^\s*([-*•]|\d{1,3}[.)])\s+/);
    if (li) {
      const num = /\d/.test(li[1]), re = num ? /^\s*\d{1,3}[.)]\s+/ : /^\s*[-*•]\s+/, items: string[] = [], start = num ? parseInt(li[1], 10) : undefined;
      for (; i < L.length && re.test(L[i]); i++) items.push(L[i].replace(re, ""));
      const x = items.map((t, j) => <li key={j}>{inline(t)}</li>); out.push(num ? <ol key={k} start={start}>{x}</ol> : <ul key={k}>{x}</ul>); continue;
    }
    const para = [l]; for (i++; i < L.length && L[i].trim() && !special(L[i]); i++) para.push(L[i]);
    out.push(<p key={k}>{para.map((t, j) => <span key={j}>{j > 0 && <br />}{inline(t)}</span>)}</p>);
  }
  return <>{out}</>;
}
