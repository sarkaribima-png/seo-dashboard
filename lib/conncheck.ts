// SERVER ONLY. "Test connection" in plain English. Mirrors seo_agent/conn_check.py. Never returns a secret or a raw server message.
import dns from "dns/promises";
import net from "net";

export type Step = { name: string; ok: boolean; detail: string };
export type CheckResult = { ok: boolean; summary: string; steps: Step[]; fix: string; verified: "full" | "partial" };
export type Cfg = {
  type: "wordpress" | "html" | "php"; base?: string; wp_user?: string; wp_app_password?: string;
  ftp_protocol?: "ftp" | "ftps" | "sftp"; ftp_host?: string; ftp_user?: string; ftp_password?: string; ftp_port?: number;
  ftp_root?: string; blog_path?: string; template_url?: string;
};
const T = 15000;

function privateV4(ip: string) {
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}
export function isPrivateIp(ip: string): boolean {
  const v = ip.toLowerCase();
  if (net.isIPv4(v)) return privateV4(v);
  if (v.startsWith("::ffff:")) return net.isIPv4(v.slice(7)) ? privateV4(v.slice(7)) : true;
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff");
}
/** Resolve a host and refuse anything non-public (SSRF guard). Returns the first public IP, or a plain-English reason. */
export async function publicIp(host: string): Promise<{ ip?: string; why?: string }> {
  try {
    const list = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
    if (!list.length) return { why: `The address ${host} does not exist. Check the spelling.` };
    if (list.some(r => isPrivateIp(r.address))) return { why: `${host} points to a private network address, so it cannot be a public website or server.` };
    return { ip: list[0].address };
  } catch { return { why: `The address ${host} does not exist. Check the spelling.` }; }
}
export const scrub = (t: string, secrets: (string | undefined)[]) => {
  let s = String(t); for (const v of secrets) if (v && v.length >= 3) s = s.split(v).join("***");
  return s.replace(/\/\/[^/\s:@]+:[^/\s@]+@/g, "//***@").slice(0, 300);
};
const fail = (summary: string, fix: string, steps: Step[] = []): CheckResult => ({ ok: false, summary, steps, fix, verified: "full" });

async function get(url: string, headers: Record<string, string> = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), T);
  try { return await fetch(url, { headers: { "User-Agent": "SEO-Agent-Check", ...headers }, signal: ctl.signal, redirect: "manual" }); }
  finally { clearTimeout(t); }
}
// follow up to 3 redirects, re-checking every hop against the SSRF guard
async function safeGet(url: string, headers: Record<string, string> = {}) {
  let u = url;
  for (let i = 0; i < 4; i++) {
    const p = new URL(u); if (!/^https?:$/.test(p.protocol)) throw new Error("scheme");
    const g = await publicIp(p.hostname); if (!g.ip) throw Object.assign(new Error("private"), { why: g.why });
    const r = await get(u, p.origin === new URL(url).origin ? headers : {});
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { u = new URL(r.headers.get("location")!, u).toString(); continue; }
    return r;
  }
  throw new Error("redirects");
}
function normBase(b?: string) {
  let u = (b || "").trim(); if (!u) return null; if (!/^https?:\/\//i.test(u)) u = "https://" + u;
  try { const p = new URL(u); return p.hostname.includes(".") ? `${p.protocol}//${p.host}` : null; } catch { return null; }
}

export async function checkWordPress(c: Cfg): Promise<CheckResult> {
  const base = normBase(c.base); const sec = [c.wp_user, c.wp_app_password];
  if (!base) return fail("That website address does not look right.", "Type it like https://www.example.com");
  const steps: Step[] = [];
  try {
    const r = await safeGet(base + "/wp-json/");
    if (r.status >= 400) return fail("The website answered, but not like a WordPress site.", "Check it is a WordPress site and that its REST API is not switched off by a security plugin.", [{ name: "Website reachable", ok: false, detail: `Answer ${r.status}.` }]);
    steps.push({ name: "Website reachable", ok: true, detail: "The site answered." });
  } catch (e: any) {
    if (e?.why) return fail(e.why, "Check the domain name.");
    return fail("We could not open the website.", "Check the address, that the site is online, and that its https certificate is valid.", [{ name: "Website reachable", ok: false, detail: "No answer." }]);
  }
  if (!c.wp_user || !c.wp_app_password) return fail("Enter the WordPress user name and application password.", "In WordPress: Users, Profile, Application Passwords.", steps);
  const auth = "Basic " + Buffer.from(`${c.wp_user}:${c.wp_app_password!.replace(/\s+/g, "")}`).toString("base64");
  try {
    const r = await safeGet(base + "/wp-json/seo-agent/v1/ping", { Authorization: auth });
    if (r.status === 200) { steps.push({ name: "Plugin and login", ok: true, detail: "Logged in and the SEO Agent Bridge plugin is active." }); return { ok: true, summary: "Connected. The agent can work on this WordPress site.", steps, fix: "", verified: "full" }; }
    if (r.status === 401 || r.status === 403) return fail("WordPress did not accept that user name and application password.", "Create a new Application Password for that user (not the normal login password) and paste it here. The user must be an Administrator or Editor.", [...steps, { name: "Plugin and login", ok: false, detail: "Refused." }]);
    if (r.status === 404) return fail("The site is reachable, but the SEO Agent Bridge plugin is missing.", "Install and activate the SEO Agent Bridge plugin in WordPress (Plugins, Add New, Upload), then test again.", [...steps, { name: "Plugin and login", ok: false, detail: "Plugin not found." }]);
    return fail("The site gave an unexpected answer.", "Try again. If it keeps happening, ask your host whether a firewall blocks the check.", [...steps, { name: "Plugin and login", ok: false, detail: `Answer ${r.status}.` }]);
  } catch { return fail("The site opened but the login check did not finish.", "Try again in a minute.", steps); }
  finally { void sec; }
}

// ---- minimal plain-FTP login test (no dependency). FTPS/SFTP: only reachability here; the agent verifies login on its first run. ----
function ftpDialog(ip: string, port: number, user: string, pw: string, dirs: string[]): Promise<{ stage: string; code?: number; dirOk?: boolean[] }> {
  return new Promise(resolve => {
    const s = net.connect({ host: ip, port }); s.setTimeout(T); let buf = ""; let stage = "connect"; const dirOk: boolean[] = []; let di = 0;
    const done = (r: any) => { try { s.destroy(); } catch {} resolve(r); };
    const send = (l: string) => s.write(l + "\r\n");
    const onLine = (line: string) => {
      const code = parseInt(line.slice(0, 3), 10); if (line[3] === "-" || isNaN(code)) return;   // multi-line reply continues
      if (stage === "connect") { if (code !== 220) return done({ stage, code }); stage = "user"; send("USER " + user); }
      else if (stage === "user") { if (code === 331) { stage = "pass"; send("PASS " + pw); } else if (code === 230) { stage = "dirs"; next(); } else done({ stage, code }); }
      else if (stage === "pass") { if (code === 230) { stage = "dirs"; next(); } else done({ stage, code }); }
      else if (stage === "dirs") { dirOk.push(code === 250); di++; next(); }
    };
    const next = () => { if (di < dirs.length) send("CWD " + dirs[di]); else { send("QUIT"); done({ stage: "ok", dirOk }); } };
    s.on("data", d => { buf += d.toString("latin1"); let i; while ((i = buf.indexOf("\n")) >= 0) { onLine(buf.slice(0, i).replace(/\r$/, "")); buf = buf.slice(i + 1); } });
    s.on("timeout", () => done({ stage: "timeout" })); s.on("error", (e: any) => done({ stage: e?.code === "ECONNREFUSED" ? "refused" : "error" }));
  });
}
function tcpOpen(ip: string, port: number): Promise<boolean> {
  return new Promise(res => { const s = net.connect({ host: ip, port }); s.setTimeout(T); s.on("connect", () => { s.destroy(); res(true); }); s.on("timeout", () => { s.destroy(); res(false); }); s.on("error", () => res(false)); });
}
export async function checkFtp(c: Cfg): Promise<CheckResult> {
  const proto = c.ftp_protocol || "ftp"; const host = (c.ftp_host || "").trim();
  if (!host || !c.ftp_user || !c.ftp_password) return fail("Enter the server name, user name and password.", "These are in your hosting control panel under FTP accounts.");
  if (/[\r\n\0]/.test((c.ftp_user || "") + (c.ftp_password || "") + (c.ftp_root || "") + (c.blog_path || ""))) return fail("The user name, password or folder contains a character that is not allowed.", "Retype them; they must be on a single line.");
  if (/[\/\s]/.test(host)) return fail("The server name should be just a name like ftp.example.com.", "Remove http:// and any folder.");
  const g = await publicIp(host); if (!g.ip) return fail(g.why!, "Use the FTP server name from your host.");
  const port = c.ftp_port || (proto === "sftp" ? 22 : 21);
  if (proto !== "ftp") {
    const open = await tcpOpen(g.ip, port);
    if (!open) return fail("The server did not answer on that port.", proto === "sftp" ? "SFTP normally uses port 22. Check the port and that your host allows it." : "Check the port, or try the plain FTP option.", [{ name: "Server reachable", ok: false, detail: "No answer." }]);
    return { ok: true, verified: "partial", summary: "The server is reachable. The login itself will be checked the first time the agent works on this site.", fix: "", steps: [{ name: "Server reachable", ok: true, detail: "The server answered." }, { name: "Log in", ok: true, detail: "Not checked here (secure connections are checked by the agent)." }] };
  }
  const root = "/" + (c.ftp_root ?? "public_html").replace(/^\/+|\/+$/g, "");
  const blog = (root === "/" ? "" : root) + "/" + (c.blog_path || "blog").replace(/^\/+|\/+$/g, "");
  const r = await ftpDialog(g.ip, port, c.ftp_user!, c.ftp_password!, [root, blog]);
  if (r.stage === "ok") {
    const steps: Step[] = [{ name: "Log in", ok: true, detail: "Logged in." }];
    if (!r.dirOk![0]) return fail(`Logged in, but the website folder ${root} was not found.`, "Change the website folder (often public_html, www or htdocs). If the login already opens inside the website folder, leave it empty.", [...steps, { name: "Website folder", ok: false, detail: "Not found." }]);
    steps.push({ name: "Website folder", ok: true, detail: `Found the folder ${root}.` });
    steps.push({ name: "Blog folder", ok: true, detail: r.dirOk![1] ? `Found the blog folder ${blog}.` : "The blog folder does not exist yet. It will be created when the first post is published." });
    return { ok: true, summary: "Connected. The agent can reach the website files.", steps, fix: "", verified: "full" };
  }
  if (r.stage === "timeout") return fail("The server did not answer in time.", "Check the server name and port. Some hosts only allow FTP from certain addresses; ask them to allow this one.");
  if (r.stage === "refused") return fail("The server refused the connection.", "Check the port and the type (FTP, FTPS or SFTP). Many hosts need SFTP on port 22.");
  if (r.stage === "user" || r.stage === "pass") return fail("The server did not accept that user name and password.", "Check them in your hosting panel (FTP accounts). Passwords are case sensitive.");
  return fail("Could not connect to the server.", "Check the server name, type (FTP/FTPS/SFTP) and port.");
}

export async function checkTemplate(url?: string): Promise<Step | null> {
  if (!url || !url.trim()) return null;
  try {
    const r = await safeGet(url.trim());
    const t = r.status === 200 ? (await r.text()).slice(0, 5000).toLowerCase() : "";
    return r.status === 200 && t.includes("<html") ? { name: "Template page", ok: true, detail: "The template page opens." } : { name: "Template page", ok: false, detail: `The template page did not open normally (answer ${r.status}).` };
  } catch (e: any) { return { name: "Template page", ok: false, detail: e?.why || "The template page could not be opened." }; }
}

export async function runCheck(c: Cfg): Promise<CheckResult> {
  const r = c.type === "wordpress" ? await checkWordPress(c) : await checkFtp(c);
  if (c.type !== "wordpress") { const t = await checkTemplate(c.template_url); if (t) { r.steps.push(t); if (!t.ok) { r.ok = false; r.summary += " The template page needs attention."; r.fix = (r.fix + " Check the template page address.").trim(); } } }
  const sec = [c.wp_user, c.wp_app_password, c.ftp_user, c.ftp_password];
  r.summary = scrub(r.summary, sec); r.fix = scrub(r.fix, sec); r.steps = r.steps.map(s => ({ ...s, detail: scrub(s.detail, sec) }));
  return r;
}
