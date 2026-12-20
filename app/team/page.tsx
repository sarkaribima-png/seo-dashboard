"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { getCurrentSite, setCurrentSite } from "@/lib/currentSite";
import { ROLES, ROLE_TEXT, auditLine, type Role } from "@/lib/team";

async function call(method: "GET" | "POST", qs = "", body?: any) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch("/api/team" + qs, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, j };
}

export default function Team() {
  const [sites, setSites] = useState<any[]>([]); const [site, setSite] = useState(""); const [people, setPeople] = useState<any[]>([]); const [log, setLog] = useState<any[] | null>(null);
  const [me, setMe] = useState<any>(null); const [msg, setMsg] = useState(""); const [bad, setBad] = useState(false); const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState(""); const [role, setRole] = useState<Role>("admin"); const [loading, setLoading] = useState(true);

  const cur = sites.find(s => s.site_id === site);
  const canManage = !!cur?.can_manage; const isAdminUser = !!cur?.platform_admin;

  const loadSites = useCallback(async () => {
    const { ok, j } = await call("GET");
    setLoading(false);
    if (!ok) { setBad(true); setMsg(j.error || "Could not load your sites."); return; }
    setSites(j.sites || []); setMe(j.me);
    const saved = getCurrentSite()?.id; const first = (j.sites || []).find((s: any) => s.site_id === saved) || (j.sites || [])[0];
    setSite(first ? first.site_id : "");
  }, []);
  const loadSite = useCallback(async () => {
    if (!site) { setPeople([]); setLog(null); return; }
    const { ok, j } = await call("GET", "?site=" + encodeURIComponent(site));
    if (!ok) { setBad(true); setMsg(j.error || "Could not load this site."); setPeople([]); setLog(null); return; }
    setPeople(j.people || []); setLog(j.log || null);
  }, [site]);
  useEffect(() => { loadSites(); }, [loadSites]);
  useEffect(() => { loadSite(); }, [loadSite]);

  async function act(body: any, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true); setMsg(""); setBad(false);
    const { ok, j } = await call("POST", "", { ...body, site });
    setBusy(false); setBad(!ok); setMsg(ok ? j.message : j.error || "That did not work.");
    if (ok) { await loadSite(); if (body.action === "add") setEmail(""); }
  }

  const members = people.filter(p => p.kind === "member"); const invites = people.filter(p => p.kind === "invite");
  return (<Shell><h1>Team &amp; access</h1>
    {loading && <p className="muted">Loading…</p>}
    {!loading && !sites.length && <p className="muted">You are not on any site yet. Ask the owner of a site to add your e-mail address.</p>}
    {sites.length > 0 && <div className="row"><span className="muted small">Site</span>
      <select value={site} onChange={e => { setSite(e.target.value); const s = sites.find(x => x.site_id === e.target.value); setCurrentSite(e.target.value, s?.domain || ""); setMsg(""); }}>
        {sites.map(s => <option key={s.site_id} value={s.site_id}>{s.domain || s.site_id}</option>)}</select>
      {cur && <span className="badge">{isAdminUser && cur.role === "administrator" ? "Dashboard administrator" : "You are " + cur.role}</span>}</div>}
    {msg && <p className={bad ? "down" : "up"} role="status">{msg}</p>}

    {cur && <div className="card" style={{ marginBottom: 14 }}>
      <h2>People who can use this site</h2>
      {!canManage && <p className="muted small">Only the site owner can add or remove people. You can see who is on the site.</p>}
      <div className="tw"><table><thead><tr><th>E-mail</th><th>Role</th><th>Doctor review</th><th></th></tr></thead><tbody>
        {members.map(p => <tr key={p.user_id}>
          <td>{p.email}{p.is_you && <span className="muted small"> (you)</span>}</td>
          <td>{canManage ? <select value={p.role} disabled={busy} onChange={e => act({ action: "set_role", user_id: p.user_id, role: e.target.value }, p.is_you && e.target.value !== "owner" ? "Make yourself an admin? You will no longer be able to manage the team." : undefined)}>
            {ROLES.map(r => <option key={r} value={r}>{ROLE_TEXT[r]}</option>)}</select> : ROLE_TEXT[p.role as Role]}</td>
          <td className="small">{p.role === "owner" ? "Can record it" : p.can_review ? "Named reviewer" : <span className="muted">No</span>}
            {isAdminUser && p.role !== "owner" && <label style={{ marginLeft: 8 }}><input type="checkbox" checked={!!p.can_review} disabled={busy} onChange={e => act({ action: "set_can_review", user_id: p.user_id, value: e.target.checked })} /> may record</label>}</td>
          <td>{canManage && <button className="bad" disabled={busy} onClick={() => act({ action: "remove", user_id: p.user_id }, p.is_you ? "Remove yourself from this site?" : `Remove ${p.email}? They will no longer see this site.`)}>Remove</button>}</td></tr>)}
        {invites.map(p => <tr key={"i" + p.invite_id}><td>{p.email} <span className="badge b-pending">Invited</span></td><td>{ROLE_TEXT[p.role as Role]}</td><td className="muted small">Waiting for first sign-in</td>
          <td><button disabled={busy} onClick={() => act({ action: "cancel_invite", invite_id: p.invite_id })}>Cancel invitation</button></td></tr>)}
      </tbody></table></div>
      {canManage && <form className="row" style={{ marginTop: 14, marginBottom: 0 }} onSubmit={e => { e.preventDefault(); act({ action: "add", email, role }); }}>
        <input type="email" required placeholder="name@example.com" value={email} onChange={e => setEmail(e.target.value)} style={{ minWidth: 240 }} aria-label="E-mail address" />
        <select value={role} onChange={e => setRole(e.target.value as Role)} aria-label="Role">{ROLES.map(r => <option key={r} value={r}>{ROLE_TEXT[r]}</option>)}</select>
        <button className="pri" disabled={busy || !email.trim()}>Add person</button></form>}
      {canManage && <p className="muted small" style={{ marginBottom: 0 }}>If the person has not signed in before, they are invited and get access the first time they sign in with this e-mail address.</p>}
    </div>}

    {cur && <div className="card" style={{ marginBottom: 14 }}>
      <h2>What the roles can do</h2>
      <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
        <li><b>Owner</b>: sees and works on the site, adds and removes people, and is the person who records the doctor review.</li>
        <li><b>Admin</b>: sees and works on the site. Cannot manage people and cannot record the doctor review (unless the dashboard administrator named them).</li>
        <li>The doctor-review setting and the website connection details can only be changed by the dashboard administrator.</li></ul></div>}

    {cur && canManage && log && <div className="card"><h2>Recent access changes</h2>
      {!log.length ? <p className="muted small">Nothing yet.</p> : <div className="tw"><table><thead><tr><th>When</th><th>What happened</th></tr></thead><tbody>
        {log.map(r => <tr key={r.id}><td className="small muted" style={{ whiteSpace: "nowrap" }}>{new Date(r.at).toLocaleString()}</td><td className="small">{auditLine(r)}</td></tr>)}</tbody></table></div>}
      <p className="muted small" style={{ marginBottom: 0 }}>This list cannot be edited or deleted.</p></div>}
  </Shell>);
}
