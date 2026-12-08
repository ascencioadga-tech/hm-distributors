// HM workspace demo — the live API (René, Bert, the warehouse, growers).
// Same handlers as local `next dev` (lib/incoming/handlers.ts). Every call
// carries the Supabase session of an HM account; the server decides who it is
// from that account (never from the request), then runs the handler.
// Env: SUPABASE_SERVICE_ROLE_KEY, WS_STORE=supabase, ANTHROPIC_API_KEY,
//      RESEND_API_KEY + INCOMING_SEND_EMAILS=1 + INCOMING_FROM + INCOMING_APP_URL.
type Context = { waitUntil?: (p: Promise<unknown>) => void };
import { createClient } from "@supabase/supabase-js";
import { emailHandler, fileHandler, incomingHandler, solvenzaHandler, uploadHandler } from "../incoming/handlers";
import { flush } from "../incoming/store";
import { GROWERS } from "../incoming/types";

const SUPABASE_URL = process.env.SUPABASE_URL || "https://ubdvcjrrbvyibrnvsswo.supabase.co";
const PUBLIC_KEY = "sb_publishable_8QQJe8SM62Tc-9TKFCqOGg_TCa72cvE"; // public by design (same as login.html)
const DOMAIN = "users.hmdistributors.com";

type Who = { role: "rene" | "bert" | "warehouse" | "grower"; growerId?: string; name: string };
/** HM accounts allowed in the workspace demo, by sign-in email. */
function accountFor(email: string): Who | null {
  const e = email.toLowerCase();
  const staff: Record<string, Who> = {
    [`rene@${DOMAIN}`]: { role: "rene", name: "René" },
    [`bertsales@${DOMAIN}`]: { role: "bert", name: "Bert" },
    [`warehouse@${DOMAIN}`]: { role: "warehouse", name: "Warehouse" },
  };
  if (staff[e]) return staff[e];
  const g = GROWERS.find((x) => `${x.username}@${DOMAIN}` === e);
  return g ? { role: "grower", growerId: g.id, name: g.name } : null;
}

const json = (status: number, body: unknown) => Response.json(body, { status });

export default async (req: Request, context: Context) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "Please sign in again." });
  for (const k of ["SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY"]) if (!process.env[k]) return json(500, { error: `The server is missing ${k}.` });
  // checking the session needs only the public key
  const anon = createClient(SUPABASE_URL, PUBLIC_KEY, { auth: { persistSession: false } });
  const { data, error } = await anon.auth.getUser(token);
  if (error || !data.user?.email) return json(401, { error: "Please sign in again." });
  const who = accountFor(data.user.email);
  if (!who) return json(403, { error: "This account isn't set up for the workspace." });

  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  let res: Response;
  if (path.endsWith("/api/incoming/upload")) {
    if (who.role !== "grower") return json(403, { error: "Uploads come from a grower's account." });
    const form = await req.formData();
    const g = GROWERS.find((x) => x.id === who.growerId)!;
    form.set("growerId", g.id); form.set("grower", g.name); form.set("from", g.emails[0] ?? g.name);
    res = await uploadHandler(new Request(req.url, { method: "POST", body: form }));
  } else if (path.endsWith("/api/incoming/email")) {
    // the grower portal's "send by email" stand-in; real email arrives through ws-inbound
    if (who.role !== "grower") return json(403, { error: "Only growers send manifests." });
    const form = await req.formData();
    const g = GROWERS.find((x) => x.id === who.growerId)!;
    form.set("from", `${g.name} <${g.emails[0] ?? ""}>`); form.set("grower", g.name);
    res = await emailHandler(new Request(req.url, { method: "POST", body: form }));
  } else {
    const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (b.action === "whoami") return json(200, who);
    // who is asking comes from the account, whatever the page sent
    b.role = who.role;
    if (who.role === "grower") b.growerId = who.growerId; else delete b.growerId;
    const fwd = new Request(req.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
    res = path.endsWith("/api/incoming/file") ? await fileHandler(fwd)
      : path.endsWith("/api/workspace/solvenza") ? await solvenzaHandler(fwd)
      : await incomingHandler(fwd);
  }
  // reading a manifest or sending an email can finish after the answer
  const wait = context?.waitUntil?.bind(context);
  if (wait) wait(flush()); else await flush();
  return res;
};

export const config = {
  path: ["/api/incoming", "/api/incoming/", "/api/incoming/file/", "/api/incoming/upload/", "/api/incoming/email/", "/api/workspace/solvenza/"],
};
