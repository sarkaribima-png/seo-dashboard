"use client";
import { useEffect, useRef, useState } from "react";
import { Result, loadFocus, saveFocus } from "@/lib/postActions";
import { Notice } from "@/components/ui";

// site_settings_owner.focus: comma separated words the next topics must be about. Empty = everything.
export default function FocusWords({ site, onSaved }: { site: string; onSaved?: (focus: string) => void }) {
  const [text, setText] = useState(""); const typed = useRef(false); const [saved, setSaved] = useState(""); const [busy, setBusy] = useState(false); const [say, setSay] = useState<Result | null>(null);
  useEffect(() => { if (!site) return; let live = true; setSay(null); setText(""); setSaved(""); typed.current = false; loadFocus(site).then(r => { if (live) { if (!typed.current) setText(r.focus); setSaved(r.focus); setSay(r.problem || null); } }); return () => { live = false; }; }, [site]);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); const r = await saveFocus(site, text); setBusy(false); setSay(r);
    if (r.ok) { setText(r.focus || ""); setSaved(r.focus || ""); onSaved?.(r.focus || ""); }
  }
  return (<form onSubmit={save} style={{ marginBottom: 14 }}>
    <label htmlFor="focus"><b>Focus words</b> <span className="muted small">(optional)</span></label>
    <p className="small muted" id="focus-h" style={{ margin: "2px 0 8px" }}>Only suggest topics about these subjects, separated by commas. Leave empty for everything.</p>
    <div className="btnrow"><input id="focus" aria-describedby="focus-h" style={{ flex: "1 1 200px", minWidth: 0 }} placeholder="For example: breast, liposuction" value={text} onChange={e => { typed.current = true; setText(e.target.value); }} />
      <button disabled={busy || text.trim() === saved}>{busy ? "Saving…" : "Save focus"}</button></div>
    {say && <div style={{ marginTop: 10 }}><Notice kind={say.kind} raw={say.raw}>{say.message}</Notice></div>}
  </form>);
}
