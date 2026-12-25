// Names from the server settings. Usable in server pages too (constants of components/Shell cannot be read there, because Shell runs in the browser).
export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "SEO Agent";
export const COMPANY = process.env.NEXT_PUBLIC_COMPANY_NAME || "";
export const SUPPORT = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "";
export const SIGNUP_OPEN = process.env.NEXT_PUBLIC_SIGNUP_OPEN === "1";
// ---- plans in words
export const NEEDS_41 = "Run the latest database update first (schema_v41.sql).";
export const lacks41 = (e: any) => /PGRST20\d|42P01|42883/.test(String(e?.code || "")) || /schema cache|does not exist/i.test(String(e?.message || ""));
export type Plan = { id: string; name: string; max_sites: number | null; posts_per_month: number | null; ai_actions_per_day: number | null; price_text: string | null; pay_link: string | null; public: boolean; sort: number };
export const limitText = (n: number | null | undefined, one: string, many: string) => (n == null ? `unlimited ${many}` : `${n} ${n === 1 ? one : many}`);
export const planLine = (p: Plan) => (p.max_sites == null && p.posts_per_month == null && p.ai_actions_per_day == null ? "No limits" : [limitText(p.max_sites, "website", "websites"), limitText(p.posts_per_month, "post", "posts") + " a month", limitText(p.ai_actions_per_day, "AI action", "AI actions") + " a day"].join(", "));
