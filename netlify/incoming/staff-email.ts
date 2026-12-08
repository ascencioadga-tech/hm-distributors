/* ============================================================
   Emails to HM's own people, alongside the in-app/push notice.
     René  (renem@hmdistinc.com) — a manifest arrived and was read;
                                   it's waiting for his approval.
     Bert  (bertm@hmdistinc.com) — René approved it; this is what
                                   was added to Incoming.

   Sending is OFF unless these are set in .env.local (so a local
   test never fills real inboxes by accident):
     INCOMING_SEND_EMAILS=1
     INCOMING_FROM="HM Distributors <manifiestos@hmdistributors.com>"
     RESEND_API_KEY=...
   Otherwise each email is written and kept on the notice as a
   preview ("Ready — not sent on this computer").
   ============================================================ */

import type { Manifest, Role, StaffEmail } from "./types";
import { fmtDate, productTotals, ROLE_EMAIL, totals } from "./types";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const BASE = process.env.INCOMING_APP_URL || "http://localhost:3020";

function refOf(m: Manifest) {
  const nos = m.loads.map((l) => l.manifestNo).filter(Boolean);
  return nos.length ? (nos.length > 3 ? `${nos[0]}–${nos[nos.length - 1]}` : nos.join(", ")) : "";
}
const shipOf = (m: Manifest) => m.loads.map((l) => l.shipDate).filter(Boolean).sort()[0] ?? "";

function frame(title: string, intro: string, rows: string, button: { href: string; label: string }) {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f6f6;font-family:Helvetica,Arial,sans-serif;color:#23201c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#fdfcfb;border:1px solid #ddd9d3;border-radius:14px">
<tr><td style="padding:22px 26px 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#6d6659">HM Distributors · Incoming</td></tr>
<tr><td style="padding:0 26px;font-family:Georgia,serif;font-size:24px;line-height:30px;color:#23201c">${esc(title)}</td></tr>
<tr><td style="padding:10px 26px 4px;font-size:14px;line-height:21px;color:#5c5953">${intro}</td></tr>
<tr><td style="padding:12px 26px">${rows}</td></tr>
<tr><td style="padding:6px 26px 26px"><a href="${button.href}" style="display:inline-block;background:#0e6b2e;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:999px">${esc(button.label)}</a></td></tr>
</table>
<p style="max-width:560px;margin:14px auto 0;font-size:12px;color:#6d6659;text-align:center">HM Distributors Inc. · Rio Rico, Arizona</p>
</body></html>`;
}

function productTable(m: Manifest) {
  const rows = productTotals(m).map((r) => `<tr>
<td style="padding:7px 0;border-bottom:1px solid #eceae6;font-size:13.5px">${esc([r.product, r.size].filter(Boolean).join(" · "))}<div style="font-size:12px;color:#6d6659">${esc([r.pack, r.label].filter(Boolean).join(" · "))}</div></td>
<td style="padding:7px 0;border-bottom:1px solid #eceae6;font-size:13.5px;text-align:right;white-space:nowrap"><b>${r.boxes.toLocaleString()}</b> boxes${r.pallets ? `<div style="font-size:12px;color:#6d6659">${r.pallets} pallets</div>` : ""}</td></tr>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`;
}

export function buildStaffEmail(to: Role, m: Manifest): Omit<StaffEmail, "at" | "sent" | "note"> {
  const t = totals(m);
  const ref = refOf(m);
  const ship = shipOf(m);
  const facts = [`${t.boxes.toLocaleString()} boxes`, `${t.pallets} pallets`, t.trucks > 1 ? `${t.trucks} trucks` : "", ref ? `manifest ${ref}` : "", ship ? `shipped ${fmtDate(ship)}` : ""].filter(Boolean).join(" · ");
  const via = m.source === "email" ? `emailed to manifiestos@hmdistributors.com${m.from ? ` by ${m.from}` : ""}` : "uploaded on the grower link";
  if (to === "rene") {
    const failed = m.status === "failed";
    const subject = failed ? `Manifest from ${m.grower} needs a look` : `New manifest to approve · ${m.grower}${ref ? ` · ${ref}` : ""}`;
    const intro = failed
      ? `A manifest was ${esc(via)}, but it couldn't be read automatically. Open it to enter it by hand.`
      : `A manifest was ${esc(via)} and has been read. Check it against the document and approve it.<br><b style="color:#23201c">${esc(facts)}</b>`;
    const html = frame(m.grower || "New manifest", intro, failed ? "" : productTable(m), { href: `${BASE}/workspace/manifests/?id=${m.id}`, label: "Open to approve" });
    const text = [subject, "", failed ? "It couldn't be read automatically." : facts, "", ...productTotals(m).map((r) => `• ${[r.product, r.size, r.label].filter(Boolean).join(" · ")}: ${r.boxes.toLocaleString()} boxes`), "", `${BASE}/workspace/manifests/?id=${m.id}`].join("\n");
    return { to: ROLE_EMAIL.rene, subject, html, text };
  }
  const subject = `Incoming update · ${m.grower} · ${t.boxes.toLocaleString()} boxes`;
  const intro = `René approved this manifest. It's now in Incoming.<br><b style="color:#23201c">${esc(facts)}</b>`;
  const html = frame(`Incoming: ${m.grower}`, intro, productTable(m), { href: `${BASE}/workspace/inventory/`, label: "See inventory" });
  const text = [subject, "", "René approved this manifest. It's now in Incoming.", facts, "", ...productTotals(m).map((r) => `• ${[r.product, r.size, r.label].filter(Boolean).join(" · ")}: ${r.boxes.toLocaleString()} boxes`), "", `${BASE}/workspace/inventory/`].join("\n");
  return { to: ROLE_EMAIL.bert, subject, html, text };
}

export async function sendStaffEmail(to: Role, m: Manifest): Promise<StaffEmail> {
  const e = buildStaffEmail(to, m);
  const at = new Date().toISOString();
  const on = process.env.INCOMING_SEND_EMAILS === "1" && process.env.RESEND_API_KEY && process.env.INCOMING_FROM;
  if (!on) return { ...e, at, sent: false, note: "Ready — not sent on this computer" };
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.INCOMING_FROM, to: [e.to], subject: e.subject, html: e.html, text: e.text }),
    });
    return { ...e, at, sent: r.ok, note: r.ok ? "Sent" : `Couldn't send (${r.status})` };
  } catch {
    return { ...e, at, sent: false, note: "Couldn't send (no connection)" };
  }
}

/* ---------- double record: a portal upload is also emailed ----------
   When a grower uploads in the portal, the same files go by email
   to the manifest inbox (INCOMING_COPY_TO, default
   manifiestos@hmdistributors.com), so there's a copy outside the app.
   The subject starts with COPY_TAG; the inbound webhook skips those,
   so the copy is never read in a second time. */
export const COPY_TAG = "[Copia de plataforma]";
export async function emailUploadCopy(m: Manifest, files: { name: string; type: string; data: Buffer }[]): Promise<string> {
  const to = process.env.INCOMING_COPY_TO || "manifiestos@hmdistributors.com";
  const on = process.env.INCOMING_SEND_EMAILS === "1" && process.env.RESEND_API_KEY && process.env.INCOMING_FROM;
  if (!on) return `Copy for ${to} ready — not sent on this computer`;
  const names = files.map((f) => f.name).join(", ");
  const subject = `${COPY_TAG} Manifiesto · ${m.grower || m.from || "Productor"} · ${names}`.slice(0, 200);
  const when = new Date(m.createdAt).toLocaleString("es-MX", { timeZone: "America/Phoenix", dateStyle: "medium", timeStyle: "short" });
  const text = [
    `${m.grower || "Un productor"} subió este manifiesto en el portal de HM el ${when}.`,
    m.subject ? `Asunto: ${m.subject}` : "", m.message ? `Mensaje: ${m.message}` : "",
    `Archivos: ${names}`, "", `${BASE}/workspace/manifests/?id=${m.id}`, "",
    "Copia automática para el registro. No hace falta responder.",
  ].filter((l, i, a) => l || a[i - 1]).join("\n");
  const html = `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.55;color:#1a1f36">${esc(text).replace(/\n/g, "<br>")}</div>`;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.INCOMING_FROM, to: [to], subject, text, html,
        headers: { "X-HM-Upload-Copy": m.id },
        attachments: files.map((f) => ({ filename: f.name, content: f.data.toString("base64") })),
      }),
    });
    return r.ok ? `Copy emailed to ${to}` : `Copy to ${to} couldn't be sent (${r.status})`;
  } catch {
    return `Copy to ${to} couldn't be sent (no connection)`;
  }
}
