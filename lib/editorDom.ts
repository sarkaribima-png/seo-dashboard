// BROWSER ONLY. The HTML of a post is not trusted (it comes from a writing model, a website or a paste), so it goes through cleanHtml before it is put on the page.
// DOMParser makes a document that runs nothing and loads nothing. Everything that is not on the lists below is left out. Tested in a real browser: tests/editorDom.test.py.
const TAGS = new Set("p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd a strong em b i u s sub sup small mark abbr code pre br hr blockquote q cite figure figcaption img picture source table caption colgroup col thead tbody tfoot tr th td div span section article aside header footer details summary time".split(" "));
const DROP = new Set("script style iframe object embed applet svg math template noscript textarea select option button input form link meta base title frame frameset canvas audio video portal dialog slot xmp plaintext noembed noframes".split(" "));
const ATTRS = new Set("class id title lang dir role alt width height loading decoding sizes colspan rowspan scope span start reversed datetime open align target rel".split(" "));
const STYLED = new Set("figure figcaption img table thead tbody tfoot tr th td col colgroup div".split(" "));
const MADE_BY_AGENT = /^\s*\/?wp:[\w\/-]+(?:\s+\{[^<>]*\})?\s*\/?\s*$/;                              // <!-- wp:image {...} --> of the WordPress editor
const okLink = (v: string) => { const s = v.replace(/[\u0000-\u0020\u007f-\u00a0]/g, ""); return /^(https?:|mailto:|tel:|\/|#|\?|\.)/i.test(s) || !/^[^/?#]*:/.test(s); };
const okPicture = (v: string) => { const s = v.replace(/[\u0000-\u0020\u007f-\u00a0]/g, ""); return /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(s) || (/^(https?:|\/|\.)/i.test(s) || !/^[^/?#]*:/.test(s)); };
const okStyle = (v: string) => /^[\w\s:;.,%#()\/-]+$/.test(v) && !/url|expression|position|behavior|binding|import|z-index|content/i.test(v);
const NAME: Record<string, string> = { script: "a script", iframe: "an embedded page", object: "an embedded object", embed: "an embedded object", form: "a form", input: "a form", button: "a button", select: "a form", textarea: "a form", svg: "a drawing (SVG)", style: "style code", video: "a video", audio: "a sound" };

/** Safe HTML plus the names of what was taken out, for a plain message. */
export function cleanHtml(html: string): { html: string; removed: string[] } {
  const src = new DOMParser().parseFromString(`<!doctype html><body>${html || ""}`, "text/html"), out = document.implementation.createHTMLDocument(""), removed = new Set<string>();
  const copy = (from: Node, to: Node, depth: number) => {
    for (const n of Array.from(from.childNodes)) {
      if (n.nodeType === 3) { to.appendChild(out.createTextNode(n.nodeValue || "")); continue; }
      if (n.nodeType === 8) { if (MADE_BY_AGENT.test(n.nodeValue || "")) to.appendChild(out.createComment(n.nodeValue || "")); continue; }
      if (n.nodeType !== 1) continue;
      const e = n as Element, t = e.localName;
      if (depth > 200 || e.namespaceURI !== "http://www.w3.org/1999/xhtml" || (DROP.has(t) && t !== "form")) { removed.add(NAME[t] || "code"); continue; }
      if (!TAGS.has(t)) { if (t === "form") removed.add(NAME.form); copy(e, to, depth + 1); continue; }                              // unknown wrapper: keep what is inside
      const x = out.createElement(t);
      for (const a of Array.from(e.attributes)) {
        const k = a.name.toLowerCase(), v = a.value;
        if (/^on/.test(k)) { removed.add("a script"); continue; }
        if (k === "href" && t === "a") { if (okLink(v)) x.setAttribute(k, v); else removed.add("an unsafe link"); }
        else if (k === "src" && (t === "img" || t === "source")) { if (okPicture(v)) x.setAttribute(k, v); else removed.add("an unsafe picture address"); }
        else if (k === "srcset" && (t === "img" || t === "source")) { if (/^data:/i.test(v.trim()) ? false : v.split(/,\s+/).every(p => okPicture(p.trim().split(/\s+/)[0]))) x.setAttribute(k, v); }
        else if (k === "style") { if (STYLED.has(t) && okStyle(v)) x.setAttribute(k, v); }
        else if (k === "type" && t === "ol") { if (/^[1aAiI]$/.test(v)) x.setAttribute(k, v); }
        else if (ATTRS.has(k) || /^aria-[a-z]+$/.test(k) || /^data-[a-z0-9-]+$/.test(k)) x.setAttribute(k, v);
      }
      copy(e, x, depth + 1);
      if (t === "span" && !x.attributes.length) { while (x.firstChild) to.appendChild(x.firstChild); continue; }                     // left behind by the browser's own editing
      if (/^(p|h[1-6]|li)$/.test(t) && !x.attributes.length && !x.textContent!.trim() && !x.querySelector("img")) continue;          // empty line
      to.appendChild(x);
    }
  };
  copy(src.body, out.body, 0); return { html: out.body.innerHTML.trim(), removed: Array.from(removed) };
}
/** Pasted text without any formatting: one paragraph for each line. */
export function pasteHtml(text: string): string {
  const d = document.createElement("div"); text.replace(/\r/g, "").split(/\n+/).map(l => l.trim()).filter(Boolean).forEach(l => { const p = document.createElement("p"); p.textContent = l; d.appendChild(p); }); return d.innerHTML;
}

// ---------- sections: the text from one H2 to the next
export type Section = { index: number; title: string; html: string; text: string };
const doc = (html: string) => new DOMParser().parseFromString(`<!doctype html><body>${html}`, "text/html");
const outer = (ns: Node[]) => ns.map(n => (n.nodeType === 1 ? (n as Element).outerHTML : n.nodeType === 8 ? `<!--${n.nodeValue}-->` : (() => { const s = n.ownerDocument!.createElement("s"); s.appendChild(n.cloneNode()); return s.innerHTML; })())).join("");
// Some posts sit inside one wrapper box: look inside it.
const rootOf = (d: Document): Element => { let r: Element = d.body; while (r.children.length === 1 && !Array.from(r.childNodes).some(n => n.nodeType === 3 && n.nodeValue!.trim()) && /^(div|section|article)$/.test(r.children[0].localName) && r.children[0].querySelector("h2")) r = r.children[0]; return r; };
function groups(d: Document): Node[][] { const g: Node[][] = [[]]; for (const n of Array.from(rootOf(d).childNodes)) { if ((n as Element).localName === "h2" && g[g.length - 1].some(x => x.textContent!.trim() || x.nodeType === 1)) g.push([]); g[g.length - 1].push(n); } return g; }
export function sectionsOf(html: string): Section[] {
  return groups(doc(html)).map((g, index) => { const h = g.find(n => (n as Element).localName === "h2"), text = g.map(n => (n.nodeType === 8 ? "" : n.textContent)).join(" ").replace(/\s+/g, " ").trim(); return { index, title: h?.textContent?.trim() || (index ? "Section without a heading" : "Beginning, before the first heading"), html: outer(g), text }; }).filter(s => s.text);
}
/** Puts new HTML in the place of one section. null when that section was changed in the meantime. */
export function replaceSection(html: string, index: number, old: string, next: string): string | null {
  const d = doc(html), g = groups(d)[index]; if (!g || outer(g) !== old) return null;
  const t = d.createElement("template"); t.innerHTML = next; const at = g[0]; at.parentNode!.insertBefore(t.content, at); g.forEach(n => n.parentNode!.removeChild(n)); return d.body.innerHTML;
}

// ---------- pictures, tables and boxes never go to the writing assistant: a marker stands in for them and the original comes back untouched
const SIMPLE = /^(p|h2|h3|ul|ol)$/;
export function hideFixed(section: string): { html: string; kept: string[] } {
  const d = doc(section), kept: string[] = [], els = Array.from(d.body.children), key = (e: Element) => `${e.className}|${e.id}`;
  const shared = (e: Element) => els.filter(x => x.localName === e.localName).every(x => x.className === e.className) && (!e.id || e.localName === "h2");
  for (const e of els) {
    if (SIMPLE.test(e.localName) && !e.querySelector("img,figure,table,div,blockquote") && (key(e) === "|" || shared(e))) continue;
    kept.push(e.outerHTML); const p = d.createElement("p"); p.textContent = `[[KEEP${kept.length}]]`; e.replaceWith(p);
  }
  return { html: d.body.innerHTML.replace(/<!--[\s\S]*?-->/g, ""), kept };
}
/** The checked answer of the assistant with the originals back in place, and with the classes the old section used. */
export function showFixed(next: string, kept: string[], old: string): string {
  const d = doc(next), o = doc(old), used = new Set<number>();
  for (const p of Array.from(d.body.querySelectorAll("p,li,td,h2,h3"))) {
    const m = p.textContent!.trim().match(/^\[\[KEEP(\d+)\]\]$/), i = m ? +m[1] - 1 : -1;
    if (m && p.parentNode === d.body && kept[i] && !used.has(i)) { used.add(i); const t = d.createElement("template"); t.innerHTML = kept[i]; p.replaceWith(t.content); }
  }
  const w = d.createTreeWalker(d.body, 4), ts: Text[] = []; while (w.nextNode()) ts.push(w.currentNode as Text); ts.forEach(t => { if (/\[\[KEEP\d+\]\]/.test(t.data)) t.data = t.data.replace(/\s*\[\[KEEP\d+\]\]/g, ""); });
  kept.forEach((k, i) => { if (used.has(i)) return; const t = d.createElement("template"); t.innerHTML = k; const first = d.body.querySelector(":scope > p"); if (first && i === 0) first.after(t.content); else d.body.appendChild(t.content); });
  const oldEls = Array.from(o.body.children), oldLinks = Array.from(o.querySelectorAll("a[href]"));
  for (const e of Array.from(d.body.children)) { if (!SIMPLE.test(e.localName) || e.attributes.length) continue; const s = oldEls.find(x => x.localName === e.localName && !x.querySelector("img")); if (s?.className && oldEls.filter(x => x.localName === e.localName && !x.querySelector("img")).every(x => x.className === s.className)) e.className = s.className; }
  const h = d.body.querySelector(":scope > h2"), oh = o.body.querySelector(":scope > h2"); if (h && oh) for (const a of Array.from(oh.attributes)) h.setAttribute(a.name, a.value);
  d.querySelectorAll("a[href]").forEach(a => { const m = oldLinks.find(x => x.getAttribute("href") === a.getAttribute("href")); if (m) for (const x of Array.from(m.attributes)) a.setAttribute(x.name, x.value); });
  Array.from(d.body.children).forEach(e => { if (/^(p|h3)$/.test(e.localName) && !e.textContent!.trim() && !e.querySelector("img")) e.remove(); });
  return cleanHtml(d.body.innerHTML).html;
}

// ---------- pictures
export const picturesOf = (html: string) => Array.from(doc(html).querySelectorAll("img")).map(i => ({ src: i.getAttribute("src") || "", alt: i.getAttribute("alt") || "" }));
export function setAlt(html: string, index: number, alt: string): string { const d = doc(html), i = d.querySelectorAll("img")[index]; if (!i) return html; i.setAttribute("alt", alt); return d.body.innerHTML; }
