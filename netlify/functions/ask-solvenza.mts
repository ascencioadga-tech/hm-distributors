// Solvenza inside Quality Control (live site).
// Only signed-in HM users may ask: the app sends its Supabase session token
// and this checks it before spending anything. Needs ANTHROPIC_API_KEY in the
// site's environment variables.
import { createClient } from "@supabase/supabase-js";
import { handleSolvenza } from "../qc/solvenza-qc";

const SUPABASE_URL = "https://ubdvcjrrbvyibrnvsswo.supabase.co";
const SUPABASE_KEY = "sb_publishable_8QQJe8SM62Tc-9TKFCqOGg_TCa72cvE";
const MAX_BODY = 5_800_000; // Netlify caps a request near 6 MB; photos are shrunk before sending

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export default async (req: Request): Promise<Response> => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return json({ text: "", items: [], error: "no_api_key" });

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "signed_out" }, 401);
  const { data, error } = await createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } }).auth.getUser(token);
  if (error || !data?.user) return json({ error: "signed_out" }, 401);

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ text: "", items: [], error: "too_big" }, 413);
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { return json({ error: "bad_json" }, 400); }
  return json(await handleSolvenza(body, apiKey));
};
