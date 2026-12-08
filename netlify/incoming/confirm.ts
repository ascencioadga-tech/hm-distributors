/* ============================================================
   Receipt confirmation to the grower.
   When an emailed manifest has been read, the sender gets a short
   reply (Spanish first, English below) saying HM received it, with
   what was read so they can spot a mistake right away.

   Sending is OFF unless these are set (so a local test never emails
   a real grower):
     INCOMING_SEND_CONFIRMATIONS=1
     INCOMING_FROM="HM Distributors <manifiestos@hmdistributors.com>"
     RESEND_API_KEY=...
   Otherwise the message is written and kept on the record as a
   preview ("Ready — not sent on this computer").
   ============================================================ */

import type { Manifest } from "./types";
import { productTotals, totals } from "./types";

export interface Confirmation {
  to: string;
  subject: string;
  text: string;
  at: string;
  sent: boolean;
  note: string;   // "Sent", "Ready — not sent on this computer", or why it failed
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const emailOf = (from: string) => (/<([^>]+@[^>]+)>/.exec(from)?.[1] ?? (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from.trim()) ? from.trim() : ""));

export function buildConfirmation(m: Manifest) {
  const t = totals(m);
  const nos = m.loads.map((l) => l.manifestNo).filter(Boolean);
  const ref = nos.length ? (nos.length > 3 ? `${nos[0]}–${nos[nos.length - 1]}` : nos.join(", ")) : "";
  const lines = productTotals(m).map((r) => `  • ${[r.product, r.pack, r.size, r.label].filter(Boolean).join(" · ")}: ${r.boxes.toLocaleString()} cajas${r.pallets ? ` / ${r.pallets} pallets` : ""}`);
  const subject = `Manifiesto recibido${ref ? ` · ${ref}` : ""} · HM Distributors`;
  const text = [
    "Buen día,",
    "",
    `Recibimos su manifiesto${ref ? ` ${ref}` : ""}. Esto es lo que registramos:`,
    "",
    ...lines,
    "",
    `Total: ${t.boxes.toLocaleString()} cajas, ${t.pallets} pallets${t.trucks > 1 ? `, ${t.trucks} camiones` : ""}.`,
    "",
    "Si algo no coincide, responda a este correo.",
    "",
    "—",
    `We received your manifest${ref ? ` ${ref}` : ""}: ${t.boxes.toLocaleString()} boxes, ${t.pallets} pallets. If anything doesn't match, reply to this email.`,
    "",
    "HM Distributors Inc. · Rio Rico, Arizona · (520) 281-9534",
  ].join("\n");
  return { to: emailOf(m.from), subject, text };
}

export async function sendConfirmation(m: Manifest): Promise<Confirmation | null> {
  const c = buildConfirmation(m);
  if (!c.to) return null; // no reply address (e.g. a name typed on the upload link)
  const at = new Date().toISOString();
  const on = process.env.INCOMING_SEND_CONFIRMATIONS === "1" && process.env.RESEND_API_KEY && process.env.INCOMING_FROM;
  if (!on) return { ...c, at, sent: false, note: "Ready — not sent on this computer" };
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.INCOMING_FROM, to: [c.to], subject: c.subject, text: c.text,
        html: `<div style="font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:21px;color:#1a1f36;white-space:pre-wrap">${esc(c.text)}</div>`,
      }),
    });
    return { ...c, at, sent: r.ok, note: r.ok ? "Sent" : `Couldn't send (${r.status})` };
  } catch {
    return { ...c, at, sent: false, note: "Couldn't send (no connection)" };
  }
}
