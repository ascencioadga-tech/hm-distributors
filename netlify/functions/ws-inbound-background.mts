// HM workspace demo — manifests that arrive by email.
// manifiestos@hmdistributors.com redirects to HM's Resend receiving address;
// Resend calls this with the email.received webhook. We check Resend's
// signature, fetch the email and its attachments, and file the manifest:
// it shows on René's Manifests page, is read, and René gets his email.
// Runs as a background function (up to 15 min), so reading never times out.
// Env: RESEND_API_KEY, RESEND_WEBHOOK_SECRET (whsec_…), plus what ws-api needs.
import { createHmac, timingSafeEqual } from "crypto";
import { flush, intake, type IncomingFile } from "../incoming/store";
import { COPY_TAG } from "../incoming/staff-email";

const RESEND = "https://api.resend.com";

/** Resend signs webhooks the Svix way: HMAC-SHA256 of "id.timestamp.body" with the whsec_ secret. */
function signed(req: Request, body: string) {
  const secret = process.env.RESEND_WEBHOOK_SECRET ?? "";
  const id = req.headers.get("svix-id") ?? "", ts = req.headers.get("svix-timestamp") ?? "", sig = req.headers.get("svix-signature") ?? "";
  if (!secret || !id || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const want = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest();
  return sig.split(" ").some((part) => {
    const [, v] = part.split(",");
    const got = Buffer.from(v ?? "", "base64");
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

async function api(path: string) {
  const r = await fetch(`${RESEND}${path}`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` } });
  if (!r.ok) throw new Error(`Resend ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

export default async (req: Request) => {
  const body = await req.text();
  if (!signed(req, body)) { console.warn("[inbound] bad signature"); return; }
  const ev = JSON.parse(body) as { type?: string; data?: { email_id?: string; from?: string; subject?: string } };
  if (ev.type !== "email.received" || !ev.data?.email_id) return;
  const id = ev.data.email_id;
  if ((ev.data.subject ?? "").includes(COPY_TAG)) { console.log(`[inbound] ${id}: our own upload copy, skipped`); return; }
  const email = await api(`/emails/receiving/${id}`) as { from?: string; subject?: string; text?: string; html?: string };
  if ((email.subject ?? "").includes(COPY_TAG)) return;
  const list = await api(`/emails/receiving/${id}/attachments`) as { data?: { filename?: string; content_type?: string; download_url?: string }[] };
  const files: IncomingFile[] = [];
  for (const a of list.data ?? []) {
    if (!a.download_url) continue;
    const r = await fetch(a.download_url);
    if (r.ok) files.push({ name: a.filename ?? "attachment", type: a.content_type ?? "", data: Buffer.from(await r.arrayBuffer()) });
  }
  if (!files.length) { console.warn(`[inbound] ${id}: no attachment, skipped`); return; }
  const text = email.text || (email.html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  await intake({ source: "email", from: email.from ?? ev.data.from ?? "", subject: email.subject ?? ev.data.subject ?? "", message: text.slice(0, 4000), files });
  await flush();
};

export const config = { path: "/api/incoming/inbound/" };
