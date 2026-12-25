"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import RichText from "@/components/editor/RichText";
import ScorePanel from "@/components/editor/ScorePanel";
import { AiHelp, Compare, Suggestion, askAssistant } from "@/components/editor/AiHelp";
import css from "@/components/editor/editor.module.css";
import { Empty, Notice, Skeleton, Spinner, useConfirm } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { setCurrentSite } from "@/lib/currentSite";
import { cleanHtml, picturesOf, setAlt } from "@/lib/editorDom";
import { DESC, TITLE, ScoreInput, chars, hasKeyword } from "@/lib/seoScore";
import { foreign, isRtl } from "@/lib/languages";
import { Post, Result, canEdit, needsChangesText, savePostEdit } from "@/lib/postActions";
import { LATEST_SQL, isBusyNote, plainDb, rawDb } from "@/lib/plainDb";

type Text = { title: string; meta_title: string; meta_description: string; html: string };
const same = (a: Text, b: Text) => a.title === b.title && a.meta_title === b.meta_title && a.meta_description === b.meta_description && a.html === b.html;
const stash = { key: (id: number) => `sab_edit_${id}`, get(id: number): { at: string; text: Text } | null { try { return JSON.parse(sessionStorage.getItem(this.key(id)) || "null"); } catch { return null; } }, set(id: number, at: string, text: Text) { try { sessionStorage.setItem(this.key(id), JSON.stringify({ at, text })); } catch { /* full or private: the warning on leaving still works */ } }, drop(id: number) { try { sessionStorage.removeItem(this.key(id)); } catch { /* same */ } } };

function Count({ n, lo, hi, id }: { n: number; lo: number; hi: number; id: string }) {
  const ok = n >= lo && n <= hi; return <span className={css.count} id={id}><b className={ok ? css.good : css.okay}>{n}</b> characters. {ok ? "Good length." : n > hi ? `${n - hi} too many: Google cuts it off after about ${hi}.` : `Aim for ${lo} to ${hi}.`}</span>;
}

function Editor() {
  const id = Number(useSearchParams().get("post")), router = useRouter();
  const [post, setPost] = useState<Post | null>(null); const [site, setSite] = useState<any>(null); const [err, setErr] = useState<{ text: string; raw?: string } | null>(null); const [loading, setLoading] = useState(true);
  const [text, setText] = useState<Text>({ title: "", meta_title: "", meta_description: "", html: "" }); const [base, setBase] = useState<Text | null>(null); const raw = useRef("");      // raw = the stored HTML, sent back unchanged when the article itself was not touched
  const [keyword, setKeyword] = useState(""); const [view, setView] = useState<"text" | "html">("text"); const [code, setCode] = useState(""); const [removed, setRemoved] = useState<string[]>([]);
  const [past, setPast] = useState<string[]>([]); const [future, setFuture] = useState<string[]>([]); const lastPush = useRef(0);
  const [busy, setBusy] = useState(false); const [say, setSay] = useState<Result | null>(null); const [sug, setSug] = useState<Suggestion | null>(null); const [kept, setKept] = useState<{ at: string; text: Text } | null>(null);
  const [ideas, setIdeas] = useState<{ titles: string[]; descriptions: string[] } | null>(null); const [metaBusy, setMetaBusy] = useState(false); const [metaErr, setMetaErr] = useState("");
  const [confirm, dialog] = useConfirm(); const top = useRef<HTMLDivElement>(null);
  const stamp = (p: Post) => String(p.edited_at || p.created_at || "");

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    if (!Number.isInteger(id) || id < 1) { setErr({ text: "No post was chosen. Open My posts and press Edit next to a post." }); setLoading(false); return; }
    const r = await supabase.from("content_posts").select("*").eq("id", id).maybeSingle();
    if (r.error || !r.data) { setErr({ text: r.error ? plainDb(r.error, "The post could not be opened. Please try again in a minute.") : "We could not find that post. It may belong to a website you have no access to.", raw: rawDb(r.error) }); setLoading(false); return; }
    const p = r.data as Post; if (!("edited_at" in p)) { setErr({ text: LATEST_SQL + " Until then posts cannot be edited here.", raw: "content_posts.edited_at is missing" }); setLoading(false); return; }
    const [s, i] = await Promise.all([supabase.from("sites").select("*").eq("id", p.site_id).maybeSingle(), p.idea_id ? supabase.from("content_ideas").select("primary_keyword").eq("id", p.idea_id).maybeSingle() : Promise.resolve({ data: null } as any)]);
    const c = cleanHtml(p.html || ""), t = { title: p.title || "", meta_title: p.meta_title || "", meta_description: p.meta_description || "", html: c.html };
    raw.current = p.html || ""; setPost(p); setSite(s.data); if (s.data) setCurrentSite(p.site_id, (s.data as any).domain || ""); setKeyword(String(i.data?.primary_keyword || "")); setText(t); setBase(t); setRemoved(c.removed); setPast([]); setFuture([]); setSug(null); setView("text"); setIdeas(null);
    const k = stash.get(p.id); if (k && !same(k.text, t)) setKept(k); else { setKept(null); stash.drop(p.id); }
    setLoading(false);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  // the HTML view has its own text until it is read back
  const now: Text = view === "html" ? { ...text, html: code } : text, dirty = !!base && !same(now, view === "html" && code === base.html ? { ...base, html: code } : base);
  const dirtyRef = useRef(false); dirtyRef.current = dirty;
  useEffect(() => { if (!post || kept || !base) return; if (!dirty) { stash.drop(post.id); return; } const t = setTimeout(() => stash.set(post.id, stamp(post), { ...now, html: view === "html" ? cleanHtml(code).html : text.html }), 600); return () => clearTimeout(t); }, [text, code, view, dirty, post, kept]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => { if (dirtyRef.current) { e.preventDefault(); e.returnValue = ""; } };
    const click = async (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element)?.closest?.("a[href]") as HTMLAnchorElement | null; if (!a || a.target === "_blank" || a.closest("[contenteditable],[role=region]") || a.origin !== location.origin) return;
      e.preventDefault(); e.stopPropagation(); const to = a.pathname + a.search + a.hash;
      if (await confirm({ title: "Leave without saving?", body: "Your changes to this post are not saved yet.", yes: "Leave without saving", no: "Stay here", danger: true })) { dirtyRef.current = false; stash.drop(id); router.push(to); }
    };
    window.addEventListener("beforeunload", leave); window.addEventListener("click", click, true); return () => { window.removeEventListener("beforeunload", leave); window.removeEventListener("click", click, true); };
  }, [confirm, router, id]);

  const setHtml = (html: string, step = false) => {      // one Undo step for every short burst of typing, and one for every bigger change
    if (html === text.html) return; const t = Date.now(); if (step || t - lastPush.current > 800 || !past.length) setPast(p => [...p.slice(-99), text.html]); lastPush.current = step ? 0 : t; setFuture([]); setText(x => ({ ...x, html }));
  };
  const undo = () => { if (!past.length) return; setFuture(f => [...f, text.html]); setText(x => ({ ...x, html: past[past.length - 1] })); setPast(p => p.slice(0, -1)); lastPush.current = 0; };
  const redo = () => { if (!future.length) return; setPast(p => [...p, text.html]); setText(x => ({ ...x, html: future[future.length - 1] })); setFuture(f => f.slice(0, -1)); lastPush.current = 0; };
  const show = (v: "text" | "html") => { if (v === view) return; if (v === "html") setCode(text.html); else { const c = cleanHtml(code); setRemoved(c.removed); setHtml(c.html, true); } setView(v); };

  const live = !!post && (!!post.publish_url || post.status === "published");
  async function save() {
    if (!post || !base) return; let html = text.html;
    if (view === "html") { const c = cleanHtml(code); html = c.html; if (c.removed.length) setRemoved(c.removed); }
    if (text.title.trim().length < 3) { setSay({ ok: false, kind: "bad", message: "The post needs a title." }); return; }
    if (post.status === "approved" && !(await confirm({ title: "Save and approve again?", body: `You have already approved this post. When you save, the approval is taken back${live ? ". The live page stays as it is until you approve the new text" : " and it does not go live until you approve the new text"}.`, yes: "Save the changes" }))) return;
    if (post.status === "published" && !(await confirm({ title: "Change a live post?", body: "The page on your website stays as it is for now. Your new text waits under My posts, and the page is updated only after you approve it. The old text is not kept here.", yes: "Save the changes" }))) return;
    setBusy(true); setSay(null);
    try {
      const chk = await supabase.from("content_posts").select("*").eq("id", post.id).maybeSingle(), c: any = chk.data;
      if (c && (stamp(c) !== stamp(post) || (c.html || "") !== raw.current) && !(await confirm({ title: "This post was changed in the meantime", body: "Somebody else, or you in another window, saved this post after you opened it. Saving now replaces that version.", yes: "Replace it with mine", danger: true }))) return;
      const send = html === base.html && !removed.length ? raw.current : html, r = await savePostEdit({ id: post.id, ...text, html: send });
      if (!r.ok) { setSay(r); return; }
      stash.drop(post.id); const n = await supabase.from("content_posts").select("*").eq("id", post.id).maybeSingle();
      raw.current = (n.data as any)?.html ?? send; const t = { ...text, title: text.title.trim(), meta_title: text.meta_title.trim(), meta_description: text.meta_description.trim(), html }; setText(t); setBase(t); if (view === "html") setCode(html); setKept(null); if (n.data) setPost(n.data as Post);
      setSay({ ...r, message: live ? "Saved. The live page has not changed yet. Approve the new text under My posts to update it." : r.message });
    } catch (e: any) { setSay({ ok: false, kind: "bad", message: "We could not reach the server, so nothing was saved. Your text is still here. Check your internet connection and try again.", raw: String(e?.message || e).slice(0, 300) }); }
    finally { setBusy(false); }
  }
  async function suggestMeta() {
    if (!post) return; setMetaBusy(true); setMetaErr(""); setIdeas(null);
    const { data, error } = await askAssistant({ site: post.site_id, mode: "meta", html: text.html, title: text.title, keyword, language: foreign(post.language) }); setMetaBusy(false); if (error) setMetaErr(error); else setIdeas(data);
  }
  const shown = view === "html" ? code : text.html, input = useMemo<ScoreInput>(() => ({ title: text.title, metaTitle: text.meta_title, metaDescription: text.meta_description, html: shown, keyword, domain: site?.domain, language: foreign(post?.language), banned: [...(site?.banned_terms || []), ...(site?.competitor_names || [])] }), [text.title, text.meta_title, text.meta_description, shown, keyword, site, post]);
  const pics = useMemo(() => (view === "text" && base ? picturesOf(text.html) : []), [text.html, view, base]);

  const head = <div className="pagehead"><h1>Edit post</h1><span className="sp" /><Link href="/home">Back to My posts</Link></div>;
  if (loading) return <>{head}<Skeleton rows={3} h={140} /></>;
  if (err || !post || !base) return <>{head}<Notice kind="bad" raw={err?.raw}>{err?.text}</Notice><Link href="/home"><button className="pri">Go to My posts</button></Link></>;
  if (!canEdit(post) || (post.status === "approved" && isBusyNote(post.error))) return <>{head}<Empty title={canEdit(post) ? "This post is going live right now" : "This post cannot be edited"} text={canEdit(post) ? "Try again in a few minutes." : "It was rejected or replaced by a new version. Put it back first under Advanced, All posts, Rejected."}><Link href="/home"><button className="pri">Go to My posts</button></Link></Empty></>;
  const lang = foreign(post.language), rtl = isRtl(lang), why = post.status === "needs_changes" ? needsChangesText(post) : "", d = chars(text.meta_description), t = chars(text.meta_title);
  const field = (k: "title" | "meta_title") => ({ id: k, value: text[k], dir: rtl ? "rtl" as const : undefined, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setText(x => ({ ...x, [k]: e.target.value })) });
  return (<>{dialog}{head}
    <p className="lede" ref={top}>{lang && <><span className="pill" style={{ background: "var(--bg)" }}>Written in {lang}</span> </>}Change the words, then save. Nothing goes live before you approve it under My posts.</p>
    {post.status === "approved" && <Notice kind="warn">You have approved this post. When you save a change, you have to approve it again{live ? ". The live page stays as it is until then." : "."}</Notice>}
    {live && post.status !== "approved" && <Notice kind="warn">{post.status === "published" ? "This post is live. " : "This is an update of a live post. "}The page on your website stays as it is until you save here and approve the new text. {post.publish_url && /^https?:\/\//.test(post.publish_url) && <a href={post.publish_url} target="_blank" rel="noreferrer">Open the live page</a>}</Notice>}
    {why && <Notice kind="warn"><b>Why it needs changes:</b> {why} Change it here and save, and you can approve it.</Notice>}
    {!!removed.length && <Notice kind="warn" action={{ label: "OK", onClick: () => setRemoved([]) }}>Something in this post is not allowed in the editor and was taken out: {removed.join(", ")}. {live ? "The live page is not changed." : ""} Look at the text before you save.</Notice>}
    {kept && <Notice kind="info">You have changes from earlier that were not saved.{kept.at !== stamp(post) && " The post was changed after that."}<div className="btnrow" style={{ marginTop: 8 }}><button onClick={() => { setPast([text.html]); setText({ ...kept.text, html: cleanHtml(kept.text.html).html }); setKept(null); }}>Put them back</button><button onClick={() => { stash.drop(post.id); setKept(null); }}>Throw them away</button></div></Notice>}
    {sug && <Compare s={sug} html={text.html} rtl={rtl} onKeep={() => { setSug(null); document.getElementById("part")?.focus(); }} onUse={h => { setHtml(cleanHtml(h).html, true); setSug(null); document.getElementById("article")?.focus(); }} />}
    <div className={css.grid}><div>
      <section className="panel" aria-labelledby="g-h" style={{ marginBottom: 18 }}><h2 id="g-h">Title and Google result</h2>
        <div className={css.field}><label htmlFor="title">Title on the page</label><input maxLength={300} {...field("title")} /></div>
        <div className={css.field}><label htmlFor="meta_title">Title on Google</label><input maxLength={300} aria-describedby="mt-c" {...field("meta_title")} /><Count id="mt-c" n={t} lo={TITLE[0]} hi={TITLE[1]} /></div>
        <div className={css.field}><label htmlFor="meta_description">Description on Google</label><textarea id="meta_description" rows={3} maxLength={600} dir={rtl ? "rtl" : undefined} aria-describedby="md-c" value={text.meta_description} onChange={e => setText(x => ({ ...x, meta_description: e.target.value.replace(/\n+/g, " ") }))} /><Count id="md-c" n={d} lo={DESC[0]} hi={DESC[1]} /></div>
        <div className={css.google} aria-label="How it can look on Google" role="group"><div className={css.u}>{site?.domain}</div><div className={css.t} dir={rtl ? "rtl" : undefined}>{text.meta_title || "No title yet"}</div><div className="small" dir={rtl ? "rtl" : undefined}>{text.meta_description || "No description yet"}</div></div>
        <button disabled={metaBusy} onClick={suggestMeta}>{metaBusy ? "Thinking…" : "Suggest 3 titles and descriptions"}</button>
        <div aria-live="polite">{metaBusy && <p style={{ margin: "10px 0 0" }}><Spinner label="Reading your article…" /></p>}{metaErr && <div style={{ marginTop: 10 }}><Notice kind="bad">{metaErr}</Notice></div>}
          {ideas && ([["titles", "Titles", "meta_title"], ["descriptions", "Descriptions", "meta_description"]] as const).map(([k, l, f]) => !!ideas[k].length && <div key={k} style={{ marginTop: 14 }}><h3 className="small" style={{ margin: 0 }}>{l} (press one to use it)</h3><ul className={css.pick}>{ideas[k].map(s => <li key={s}><button aria-pressed={text[f] === s} onClick={() => setText(x => ({ ...x, [f]: s }))}>{text[f] === s && "✓ "}{s} <span className="muted small">({chars(s)}{keyword && hasKeyword(s, keyword) ? ", has the main words" : ""})</span></button></li>)}</ul></div>)}</div>
      </section>
      <section aria-labelledby="a-h"><div className="sechead"><h2 id="a-h">Article</h2><span className="sp" /><div className="tabbar" role="group" aria-label="How to show the article"><button className={view === "text" ? "on" : ""} aria-pressed={view === "text"} onClick={() => show("text")}>Text</button><button className={view === "html" ? "on" : ""} aria-pressed={view === "html"} onClick={() => show("html")}>HTML</button></div></div>
        {view === "text" ? <RichText html={text.html} onChange={h => setHtml(h)} undo={undo} redo={redo} canUndo={!!past.length} canRedo={!!future.length} rtl={rtl} />
          : <><label htmlFor="code" className="small muted">For people who know HTML. Scripts, forms and embedded pages are taken out when you go back or save.</label><textarea id="code" className={css.html} spellCheck={false} value={code} onChange={e => setCode(e.target.value)} /></>}
      </section>
      {!!pics.length && <section className="panel" style={{ marginTop: 18 }}><details className="fold"><summary><h2>Pictures</h2> <span className="muted small">{pics.filter(p => !p.alt.trim()).length ? `${pics.filter(p => !p.alt.trim()).length} without a description` : `${pics.length}, all described`}</span></summary><p className="small muted" style={{ margin: 0 }}>Say in a few words what each picture shows.</p>
        <div className={css.alts}>{pics.map((p, n) => <div className={css.alt} key={n}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={p.src} alt="" referrerPolicy="no-referrer" /><div><label className="sr" htmlFor={`alt${n}`}>Description of picture {n + 1}</label><input id={`alt${n}`} style={{ width: "100%" }} maxLength={200} value={p.alt} placeholder="What does it show?" onChange={e => setHtml(cleanHtml(setAlt(text.html, n, e.target.value)).html)} /></div></div>)}</div></details></section>}
    </div>
    <aside className={css.side} aria-label="Checks and writing help"><ScorePanel input={input} keyword={keyword} setKeyword={setKeyword} />
      <AiHelp html={text.html} site={post.site_id} language={lang} disabled={view === "html" || !!sug} onSuggest={setSug} />{view === "html" && <p className="small muted" style={{ margin: 0 }}>Go back to “Text” to use the writing help.</p>}</aside></div>
    <div className={css.bar}><div className={css.grow}>{say ? <Notice kind={say.kind} raw={say.raw}>{say.message} {say.ok && !dirty && <Link href="/home">Go to My posts</Link>}</Notice> : <span className="muted" role="status">{dirty ? "You have changes that are not saved." : "No changes yet."}</span>}</div>
      <button className="pri big" disabled={busy || !dirty} onClick={save}>{busy ? "Saving…" : "Save"}</button></div>
  </>);
}
export default function EditorPage() { return <Shell><Suspense fallback={<Skeleton rows={3} h={140} />}><Editor /></Suspense></Shell>; }
