// "Which project am I working on?" One answer for the whole dashboard, remembered in this browser.
const KEY = "sab_current_site";
export type Cur = { id: string; domain: string };
export function getCurrentSite(): Cur | null {
  try { const v = JSON.parse(window.localStorage.getItem(KEY) || "null"); return v && v.id ? v : null; } catch { return null; }
}
export function setCurrentSite(id: string, domain = "") {
  try {
    const old = getCurrentSite();
    window.localStorage.setItem(KEY, JSON.stringify({ id, domain: domain || (old && old.id === id ? old.domain : "") }));
    window.dispatchEvent(new Event("sab-site"));
  } catch { /* private mode: the page still works, it just forgets */ }
}
// Use instead of "first site in the list": the project the person chose, else the first one.
export function pickSite(list: any[] | null | undefined): string {
  const l = (list || []).filter(Boolean); if (!l.length) return "";
  const cur = typeof window !== "undefined" ? getCurrentSite() : null;
  const s = (cur && l.find(x => x.id === cur.id)) || l[0];
  if (typeof window !== "undefined" && (!cur || cur.id !== s.id || !cur.domain)) setCurrentSite(s.id, s.domain || "");
  return s.id;
}
