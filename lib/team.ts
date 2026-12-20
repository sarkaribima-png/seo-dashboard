// Pure helpers for the "Team & access" page and /api/team. No network, no secrets: safe to import from the browser and from the server.
export type Role = "owner" | "admin";
export const ROLES: Role[] = ["owner", "admin"];
export const ROLE_TEXT: Record<Role, string> = { owner: "Owner (manages the team)", admin: "Admin (works on the site)" };

export function normalizeEmail(v: unknown): string { return typeof v === "string" ? v.trim().toLowerCase() : ""; }
export function validEmail(e: string): boolean { return e.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && (e.match(/@/g) || []).length === 1; }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SITE = /^[A-Za-z0-9_-]{1,60}$/;

export type Action =
  | { action: "add"; site: string; email: string; role: Role }
  | { action: "set_role"; site: string; user_id: string; role: Role }
  | { action: "remove"; site: string; user_id: string }
  | { action: "cancel_invite"; site: string; invite_id: number }
  | { action: "set_can_review"; site: string; user_id: string; value: boolean };

// Turn whatever the browser sent into a checked Action, or a plain-English reason. The database re-checks everything: this only gives clear messages early.
export function parseAction(b: any): { ok: true; a: Action } | { ok: false; error: string } {
  if (!b || typeof b !== "object") return { ok: false, error: "Bad request." };
  const site = typeof b.site === "string" ? b.site : "";
  if (!SITE.test(site)) return { ok: false, error: "Choose a site first." };
  const role = b.role;
  switch (b.action) {
    case "add": {
      const email = normalizeEmail(b.email);
      if (!validEmail(email)) return { ok: false, error: "Enter a valid e-mail address." };
      if (!ROLES.includes(role)) return { ok: false, error: "Choose a role: owner or admin." };
      return { ok: true, a: { action: "add", site, email, role } };
    }
    case "set_role":
      if (!UUID.test(String(b.user_id))) return { ok: false, error: "Choose a person." };
      if (!ROLES.includes(role)) return { ok: false, error: "Choose a role: owner or admin." };
      return { ok: true, a: { action: "set_role", site, user_id: b.user_id, role } };
    case "remove":
      if (!UUID.test(String(b.user_id))) return { ok: false, error: "Choose a person." };
      return { ok: true, a: { action: "remove", site, user_id: b.user_id } };
    case "cancel_invite":
      if (!Number.isInteger(b.invite_id) || b.invite_id < 1) return { ok: false, error: "Choose an invitation." };
      return { ok: true, a: { action: "cancel_invite", site, invite_id: b.invite_id } };
    case "set_can_review":
      if (!UUID.test(String(b.user_id))) return { ok: false, error: "Choose a person." };
      if (typeof b.value !== "boolean") return { ok: false, error: "Bad request." };
      return { ok: true, a: { action: "set_can_review", site, user_id: b.user_id, value: b.value } };
    default: return { ok: false, error: "Bad request." };
  }
}

// Messages written by the database functions are already plain English. Anything else (a driver or network error) is replaced, so no technical text reaches the owner.
const KNOWN = [/^Only the (owner|dashboard administrator|site owner)/, /^A site needs at least one owner/, /^That person is not on this site/, /^Enter a valid e-mail/, /^Choose a role/,
  /^You do not have access to this site/, /^Please sign in again/, /^That site does not exist/, /^That invitation is no longer open/, /^The (doctor review|website connection)/];
export function plainError(msg: unknown): string {
  const m = typeof msg === "string" ? msg.trim() : "";
  return KNOWN.some(r => r.test(m)) ? m : "That did not work. Please try again, and ask your developer if it keeps happening.";
}

export function accessLabel(a: string): string {
  return ({ member_added: "Added to the site", member_removed: "Removed from the site", role_changed: "Role changed", invite_created: "Invitation sent", invite_cancelled: "Invitation cancelled",
    review_right_changed: "Review right changed", review_recorded: "Doctor review recorded", review_cleared: "Doctor review cleared", site_setting_changed: "Site setting changed",
    rollback_applied: "Access rules restored to the earlier state" } as Record<string, string>)[a] || "Access change";
}
export function auditLine(r: { action: string; actor_email?: string | null; target_email?: string | null; old_value?: string | null; new_value?: string | null; via?: string }): string {
  const who = r.actor_email || (r.via === "service" ? "The system" : "Someone");
  const bits = [accessLabel(r.action)];
  if (r.target_email) bits.push(r.target_email);
  if (r.old_value || r.new_value) bits.push([r.old_value, r.new_value].filter(Boolean).join(" → "));
  return `${who}: ${bits.join(" · ")}`;
}
