import { supabase } from "@/lib/supabase";
/** Where a person lands after signing in: "My posts", or the short welcome while they have no website. An open team invitation becomes access first. */
export async function placeAfterLogin(): Promise<"/home" | "/start"> {
  await supabase.rpc("team_claim_invites").then(() => 0, () => 0);
  const r = await supabase.from("sites").select("id").limit(1);
  return !r.error && !(r.data || []).length ? "/start" : "/home";
}
