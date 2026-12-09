// HM Distributors — email a Quality Control Report to the customer.
//
// The Quality Control app POSTs the finished report here; this sends it with
// Resend from HM's verified domain, photos embedded inline (cid attachments).
// Needs RESEND_API_KEY in the Netlify site's environment variables (the same
// key the Daily Quote Sheet uses on hmdistributors.com).
//
// Request  JSON: { to, cc?, subject, html, photos: [{ cid, dataUrl }] }
// Response JSON: { ok: true, id } | { error: "..." }

import { createClient } from "@supabase/supabase-js";

// Only signed-in HM users may send (the app passes its Supabase session token).
const SUPABASE_URL = "https://ubdvcjrrbvyibrnvsswo.supabase.co";
const SUPABASE_KEY = "sb_publishable_8QQJe8SM62Tc-9TKFCqOGg_TCa72cvE";

const QC_COPY = "cesars@hmdistinc.com";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_BYTES = 35 * 1024 * 1024; // Resend's cap is 40 MB after base64

type Photo = { cid: string; dataUrl: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const splitList = (v: unknown) =>
  String(v ?? "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

export default async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const key = process.env.RESEND_API_KEY;
  if (!key) return json({ error: "Email isn't set up on this site yet (RESEND_API_KEY is missing)." }, 500);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Your sign-in expired. Sign in again to send." }, 401);
  const { data: who, error: authErr } = await createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } }).auth.getUser(token);
  if (authErr || !who?.user) return json({ error: "Your sign-in expired. Sign in again to send." }, 401);

  let body: { to?: string; cc?: string; subject?: string; html?: string; photos?: Photo[] };
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  const to = splitList(body.to);
  const cc = splitList(body.cc);
  const bad = [...to, ...cc].filter((e) => !EMAIL_RE.test(e));
  if (!to.length) return json({ error: "Add the customer's email address." }, 400);
  if (bad.length) return json({ error: `Check these addresses: ${bad.join(", ")}` }, 400);
  if (!body.html || !body.subject) return json({ error: "The report is empty." }, 400);

  const attachments = (body.photos ?? []).flatMap((p, i) => {
    const m = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(p.dataUrl || "");
    if (!m) return [];
    const ext = m[1].split("/")[1].replace("jpeg", "jpg");
    return [{ filename: `photo-${i + 1}.${ext}`, content: m[2], content_id: p.cid, content_type: m[1] }];
  });
  const size = attachments.reduce((n, a) => n + a.content.length, 0) + body.html.length;
  if (size > MAX_BYTES) return json({ error: "Too many large photos for one email. Remove a few and try again." }, 400);

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      // Same sender as the Daily Quote Sheet (quotes@hmdistributors.com, verified in Resend)
      from: "Bert Monteverde – HM Distributors <quotes@hmdistributors.com>",
      reply_to: "bertm@hmdistinc.com",
      to,
      cc: cc.length ? cc : undefined,
      // Cesar (HM quality) gets a hidden copy of every report (Alberto, 12/9)
      bcc: [...to, ...cc].some((e) => e.toLowerCase() === QC_COPY) ? undefined : [QC_COPY],
      subject: body.subject,
      html: body.html,
      attachments: attachments.length ? attachments : undefined,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return json({ error: data.message || `Email failed (${res.status})` }, 502);
  return json({ ok: true, id: data.id });
};
