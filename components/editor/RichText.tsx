"use client";
import { useEffect, useRef, useState } from "react";
import { cleanHtml, pasteHtml } from "@/lib/editorDom";
import css from "./editor.module.css";

const cmd = (c: string, v?: string) => { try { return document.execCommand(c, false, v); } catch { return false; } };
// Where the cursor is, counted in characters, so that it survives when Undo puts another text on the page.
const caret = (root: HTMLElement) => { const s = window.getSelection(); if (!s?.rangeCount || !root.contains(s.anchorNode)) return -1; const r = document.createRange(); r.selectNodeContents(root); r.setEnd(s.anchorNode!, s.anchorOffset); return r.toString().length; };
function setCaret(root: HTMLElement, at: number) {
  const w = document.createTreeWalker(root, 4); let n = 0, last: Node | null = null; const r = document.createRange();
  while (w.nextNode()) { last = w.currentNode; const l = last.nodeValue!.length; if (n + l >= at) { r.setStart(last, Math.max(0, at - n)); break; } n += l; if (n >= at) { r.setStart(last, l); break; } }
  if (!last) return; r.collapse(true); const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r);
}
const goodLink = (v: string) => { const t = v.trim(); if (/^(https?:\/\/[^\s]+\.[^\s]+|\/[^\s]*|#[^\s]+|mailto:[^\s]+|tel:[^\s]+)$/i.test(t)) return t; return /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) ? `https://${t}` : ""; };

// The article as the reader sees it, with a few buttons. The text on the page is always the cleaned text (lib/editorDom.cleanHtml), also after typing and pasting.
export default function RichText({ html, onChange, undo, redo, canUndo, canRedo, rtl, lang }: { html: string; onChange: (html: string) => void; undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; rtl?: boolean; lang?: string }) {
  const box = useRef<HTMLDivElement>(null), last = useRef<string | null>(null), range = useRef<Range | null>(null);
  const [block, setBlock] = useState(""); const [inList, setInList] = useState(false); const [link, setLink] = useState<string | null>(null); const [linkErr, setLinkErr] = useState(""); const [onLink, setOnLink] = useState(false);
  useEffect(() => {
    const b = box.current; if (!b || html === last.current) return;
    const at = document.activeElement === b ? caret(b) : -1; b.innerHTML = cleanHtml(html).html; last.current = html; if (at >= 0) setCaret(b, at);
  }, [html]);
  const inside = () => { const s = window.getSelection(); return !!(s?.rangeCount && box.current?.contains(s.anchorNode)); };
  useEffect(() => {
    cmd("defaultParagraphSeparator", "p");
    const f = () => { if (!inside()) return; let b = ""; try { b = String(document.queryCommandValue("formatBlock") || "").toLowerCase(); setInList(document.queryCommandState("insertUnorderedList")); } catch { /* old browser: the buttons still work */ } setBlock(b); const n = window.getSelection()!.anchorNode; setOnLink(!!(n?.nodeType === 1 ? (n as Element) : n?.parentElement)?.closest("a")); };
    document.addEventListener("selectionchange", f); return () => document.removeEventListener("selectionchange", f);
  }, []);
  const emit = () => { const c = cleanHtml(box.current!.innerHTML).html; last.current = c; onChange(c); };
  const run = (c: string, v?: string) => {
    const b = box.current!; b.focus(); const s = window.getSelection(), at = s?.isCollapsed ? caret(b) : -1; cmd(c, v);
    if (at > 0 && caret(b) !== at) setCaret(b, at);                                                      // Chrome moves the cursor to the start of the line when it makes a list
    emit(); };
  const hold = (e: React.MouseEvent) => e.preventDefault();                                             // a click on a button must not take the selection away
  const tool = (label: string, name: string, c: string, v?: string, on?: boolean) => <button type="button" title={name} aria-label={name} aria-pressed={!!on} onMouseDown={hold} onClick={() => run(c, v)}>{label}</button>;
  const askLink = () => { if (!inside()) { setLinkErr("Mark the words in the article first, then press Link."); setLink(null); return; } const s = window.getSelection()!; range.current = s.getRangeAt(0).cloneRange(); const a = (s.anchorNode?.nodeType === 1 ? (s.anchorNode as Element) : s.anchorNode?.parentElement)?.closest("a"); if (s.isCollapsed && !a) { setLinkErr("Mark the words in the article first, then press Link."); return; } if (a) range.current.selectNodeContents(a); setLinkErr(""); setLink(a?.getAttribute("href") || ""); };
  const back = () => { box.current?.focus(); if (range.current) { const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(range.current); } };
  const putLink = (e: React.FormEvent) => { e.preventDefault(); const u = goodLink(link || ""); if (!u) { setLinkErr("This address does not look right. Use https://… or /page-on-this-website"); return; } back(); cmd("createLink", u); setLink(null); setLinkErr(""); emit(); };
  return (<div>
    <div className={css.tools} role="toolbar" aria-label="Text tools" aria-controls="article">
      {tool("Text", "Normal text", "formatBlock", "p", block === "p")}{tool("Heading", "Heading (H2)", "formatBlock", "h2", block === "h2")}{tool("Small heading", "Small heading (H3)", "formatBlock", "h3", block === "h3")}
      {tool("• List", "List with points", "insertUnorderedList", undefined, inList)}
      <button type="button" onMouseDown={hold} onClick={askLink} aria-expanded={link !== null}>Link</button>{onLink && <button type="button" onMouseDown={hold} onClick={() => { askLink(); back(); cmd("unlink"); setLink(null); emit(); }}>Remove link</button>}
      <button type="button" onMouseDown={hold} disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)">Undo</button><button type="button" onMouseDown={hold} disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Shift+Z)">Redo</button>
    </div>
    {link !== null && <form className={css.linkrow} onSubmit={putLink} onKeyDown={e => { if (e.key === "Escape") { setLink(null); setLinkErr(""); back(); } }}><label htmlFor="linkto" className="small">Link to</label><input id="linkto" autoFocus value={link} placeholder="/another-page" onChange={e => setLink(e.target.value)} aria-describedby="linkerr" /><button className="pri">Set link</button><button type="button" onClick={() => { setLink(null); setLinkErr(""); back(); }}>Cancel</button></form>}
    <p id="linkerr" role="status" className="small" style={{ margin: linkErr ? "6px 0" : 0, color: "var(--warn)" }}>{linkErr}</p>
    <div id="article" ref={box} className={css.rich} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Article text" dir={rtl ? "rtl" : undefined} lang={lang} spellCheck
      onInput={emit} onClick={e => { if ((e.target as HTMLElement).closest("a")) e.preventDefault(); }}
      onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && !e.altKey) { const k = e.key.toLowerCase(); if (k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); } else if (k === "y") { e.preventDefault(); redo(); } else if (k === "b" || k === "u") e.preventDefault(); } }}
      onPaste={e => { e.preventDefault(); const t = e.clipboardData.getData("text/plain"); if (!t.trim()) return; if (/\n/.test(t.trim())) cmd("insertHTML", pasteHtml(t)); else cmd("insertText", t); emit(); }}
      onDrop={e => e.preventDefault()} />
  </div>);
}
