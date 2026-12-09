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

/* ---------- look ----------
   One calm card: who it's from, three big numbers, then one small
   table per product (sizes down, labels across), one button. */
const INK = "#1f2421", SOFT = "#6b6f6a", LINE = "#e7e5e0", GREEN = "#0e6b2e", PAPER = "#ffffff", BG = "#f3f2ee";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";

const PRODUCT_EN: Record<string, string> = { "chile bell": "Bell peppers", "bell pepper": "Bell peppers", berenjena: "Eggplant", eggplant: "Eggplant", pepino: "Cucumbers", calabaza: "Squash", tomate: "Tomatoes", "tomate roma": "Roma tomatoes", ejote: "Green beans", jalapeno: "Jalapeños", "jalapeño": "Jalapeños" };
const productName = (p: string) => PRODUCT_EN[p.trim().toLowerCase()] ?? p;
const SIZE_UP = ["xsml", "sml", "small", "s", "med", "medium", "m", "lar", "lge", "large", "l", "exl", "xl", "xlge", "xxl", "jbo", "jumbo"];
const sizeKey = (s: string) => { const i = SIZE_UP.indexOf(s.toLowerCase()); if (i >= 0) return i; const n = parseInt(s, 10); return Number.isFinite(n) ? 100 + n : 500; };
const SIZE_EN: Record<string, string> = { sml: "Small", med: "Medium", lar: "Large", lge: "Large", exl: "Extra large", xl: "Extra large", jbo: "Jumbo" };
const sizeName = (s: string) => SIZE_EN[s.toLowerCase()] ?? (/^[A-Z][A-Z .-]{3,}$/.test(s) ? s.toLowerCase().replace(/(^|[\s-])\w/g, (c) => c.toUpperCase()) : s);
const n = (x: number) => x.toLocaleString("en-US");
const plural = (x: number, one: string, many: string) => `${n(x)} ${x === 1 ? one : many}`;

function stats(m: Manifest) {
  const t = totals(m);
  const cell = (v: string, k: string, last = false) => `<td width="33%" style="padding:14px 0 14px ${last ? "0" : "0"};text-align:center;${last ? "" : `border-right:1px solid ${LINE};`}">
<div style="font-family:${SERIF};font-size:26px;line-height:30px;color:${INK}">${v}</div>
<div style="font-family:${FONT};font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:${SOFT};padding-top:2px">${k}</div></td>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:12px;border-collapse:separate">
<tr>${cell(n(t.boxes), "Boxes")}${cell(n(t.pallets), "Pallets")}${cell(n(t.trucks), t.trucks === 1 ? "Truck" : "Trucks", true)}</tr></table>`;
}

/** Sizes down, labels across: only when some product comes under more than one label. */
function productBlocks(m: Manifest) {
  const rows = productTotals(m);
  const byProduct = new Map<string, typeof rows>();
  for (const r of rows) { const k = productName(r.product || "Product"); byProduct.set(k, [...(byProduct.get(k) ?? []), r]); }
  const groups = [...byProduct.entries()].sort((a, b) => b[1].reduce((s, r) => s + r.boxes, 0) - a[1].reduce((s, r) => s + r.boxes, 0));
  const th = (t: string, w: number, right = true) => `<td width="${w}%" style="padding:8px 0;font-family:${FONT};font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:${SOFT};border-bottom:1px solid ${LINE};${right ? "text-align:right;" : ""}">${esc(t)}</td>`;
  const td = (t: string, o: { right?: boolean; bold?: boolean; soft?: boolean; serif?: boolean; top?: boolean } = {}) => `<td style="padding:9px 0;font-family:${o.serif ? SERIF : FONT};font-size:${o.serif ? 15.5 : 14}px;border-bottom:1px solid ${LINE};vertical-align:top;${o.right ? "text-align:right;" : ""}${o.bold ? "font-weight:600;" : ""}color:${o.soft ? "#b4b6b1" : INK}">${t}</td>`;
  const sub = (t: string) => t ? `<div style="font-family:${FONT};font-size:12px;color:${SOFT};padding-top:1px">${esc(t)}</div>` : "";
  const multiLabel = groups.some(([, list]) => new Set(list.map((r) => r.label || "—")).size > 1);

  if (!multiLabel) {
    // one simple list: product, size, boxes. A single shared label is said once above it.
    const allLabels = [...new Set(rows.map((r) => r.label).filter(Boolean))];
    const labelCol = allLabels.length > 1;
    const head = `<tr>${th("Product", labelCol ? 38 : 50, false)}${th("Size", labelCol ? 22 : 28, false)}${labelCol ? th("Label", 22, false) : ""}${th("Boxes", labelCol ? 18 : 22)}</tr>`;
    const body = groups.map(([name, list]) => {
      const sorted = [...list].sort((a, b) => sizeKey(a.size || "") - sizeKey(b.size || ""));
      const packs = [...new Set(list.map((r) => r.pack).filter(Boolean))];
      return sorted.map((r, i) => `<tr>${td(i === 0 ? `${esc(name)}${sub(packs.length ? `${packs.join(", ")} box` : "")}` : "", { serif: true })}${td(esc(sizeName(r.size || "—")))}${labelCol ? td(esc(r.label || "—")) : ""}${td(n(r.boxes), { right: true, bold: true })}</tr>`).join("");
    }).join("");
    const labelLine = allLabels.length === 1 ? `<div style="font-family:${FONT};font-size:13px;color:${SOFT};margin-top:22px">All under the <b style="color:${INK}">${esc(allLabels[0])}</b> label</div>` : "";
    return `${labelLine}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:${labelLine ? 8 : 24}px">${head}${body}</table>`;
  }

  return groups.map(([name, list]) => {
    const labels = [...new Set(list.map((r) => r.label || "—"))].sort((a, b) => list.filter((r) => (r.label || "—") === b).reduce((s, r) => s + r.boxes, 0) - list.filter((r) => (r.label || "—") === a).reduce((s, r) => s + r.boxes, 0));
    const sizes = [...new Set(list.map((r) => r.size || "—"))].sort((a, b) => sizeKey(a) - sizeKey(b));
    const packs = [...new Set(list.map((r) => r.pack).filter(Boolean))];
    const total = list.reduce((s, r) => s + r.boxes, 0);
    const pallets = list.reduce((s, r) => s + (r.pallets ?? 0), 0);
    const cellOf = (size: string, label: string) => list.filter((r) => (r.size || "—") === size && (r.label || "—") === label).reduce((s, r) => s + r.boxes, 0);
    const cols = labels.length + (labels.length > 1 ? 1 : 0);
    const w = Math.floor(64 / Math.max(cols, 1));
    const head = `<tr>${th("Size", 36, false)}${labels.map((l) => th(l, w)).join("")}${labels.length > 1 ? th("Total", w) : ""}</tr>`;
    const body = sizes.map((sz) => {
      const vals = labels.map((l) => cellOf(sz, l));
      const sum = vals.reduce((a, b) => a + b, 0);
      return `<tr>${td(esc(sizeName(sz)))}${vals.map((v) => td(v ? n(v) : "–", { right: true, soft: !v })).join("")}${labels.length > 1 ? td(n(sum), { right: true, bold: true }) : ""}</tr>`;
    }).join("");
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:26px">
<tr><td style="font-family:${SERIF};font-size:19px;color:${INK}">${esc(name)}</td>
<td style="text-align:right;font-family:${FONT};font-size:13px;color:${SOFT};white-space:nowrap"><b style="color:${INK}">${n(total)}</b> boxes${pallets ? ` · ${plural(pallets, "pallet", "pallets")}` : ""}</td></tr>
${packs.length ? `<tr><td colspan="2" style="font-family:${FONT};font-size:12.5px;color:${SOFT};padding-top:2px">${esc(packs.join(", "))} box</td></tr>` : ""}
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px">${head}${body}</table>`;
  }).join("");
}

function frame(o: { kicker: string; title: string; lead: string; body: string; note: string; button: { href: string; label: string } }) {
  return `<!doctype html><html><head><meta name="color-scheme" content="light"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:28px 14px;background:${BG};font-family:${FONT};color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;margin:0 auto;background:${PAPER};border:1px solid ${LINE};border-radius:16px">
<tr><td style="padding:28px 32px 0">
<div style="font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:${GREEN};font-weight:600">${esc(o.kicker)}</div>
<div style="font-family:${SERIF};font-size:28px;line-height:34px;color:${INK};padding-top:8px">${esc(o.title)}</div>
<div style="font-size:15px;line-height:23px;color:${SOFT};padding-top:8px">${o.lead}</div>
</td></tr>
<tr><td style="padding:22px 32px 4px">${o.body}</td></tr>
<tr><td style="padding:26px 32px 8px">
<a href="${o.button.href}" style="display:inline-block;background:${GREEN};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 26px;border-radius:999px">${esc(o.button.label)}</a>
</td></tr>
<tr><td style="padding:6px 32px 30px;font-size:13px;line-height:20px;color:${SOFT}">${o.note}</td></tr>
</table>
<p style="max-width:580px;margin:16px auto 0;font-size:12px;color:${SOFT};text-align:center">HM Distributors Inc. · Rio Rico, Arizona</p>
</body></html>`;
}

export function buildStaffEmail(to: Role, m: Manifest): Omit<StaffEmail, "at" | "sent" | "note"> {
  const t = totals(m);
  const ref = refOf(m);
  const ship = shipOf(m);
  const grower = m.grower || "a grower";
  const how = m.source === "email" ? `by email${m.from ? ` from ${esc(m.from)}` : ""}` : "through the grower portal";
  const shipped = [t.trucks ? plural(t.trucks, "truck", "trucks") : "", ship ? `shipped ${fmtDate(ship)}` : "", ref ? `manifest ${esc(ref)}` : ""].filter(Boolean).join(" · ");
  const lines = productTotals(m).map((r) => `• ${[productName(r.product), sizeName(r.size), r.label].filter(Boolean).join(" · ")}: ${n(r.boxes)} boxes`);
  const facts = `${n(t.boxes)} boxes · ${plural(t.pallets, "pallet", "pallets")}${shipped ? ` · ${shipped}` : ""}`;
  if (to === "rene") {
    const failed = m.status === "failed";
    const href = `${BASE}/workspace/manifests/?id=${m.id}`;
    if (failed) {
      const subject = `Manifest from ${grower} needs a look`;
      const html = frame({
        kicker: "Needs a look", title: `${grower} sent a manifest`,
        lead: `It came in ${how}, but we couldn't read it on our own, maybe a blurry photo or an unusual file.`,
        body: `<div style="background:#faf6ec;border:1px solid #efe4c8;border-radius:12px;padding:16px 18px;font-size:14px;line-height:21px;color:${INK}">Open it, look at the document, and type in the trucks and boxes by hand. It only takes a minute.</div>`,
        note: "Nothing goes into Incoming until you approve it.",
        button: { href, label: "Open the manifest" },
      });
      return { to: ROLE_EMAIL.rene, subject, html, text: [subject, "", `It came in ${how.replace(/<[^>]+>/g, "")}, but it couldn't be read automatically. Open it and enter it by hand.`, "", href].join("\n") };
    }
    const subject = `New manifest to approve · ${grower}${ref ? ` · ${ref}` : ""}`;
    const html = frame({
      kicker: "New manifest · Ready to approve", title: grower,
      lead: `${shipped ? `${shipped}.<br>` : ""}Arrived ${how}. Here's what it says is coming:`,
      body: stats(m) + productBlocks(m),
      note: "Check these numbers against the document, then approve. Bert is told as soon as you do.",
      button: { href, label: "Review and approve" },
    });
    return { to: ROLE_EMAIL.rene, subject, html, text: [subject, "", facts, "", ...lines, "", "Check it against the document, then approve:", href].join("\n") };
  }
  const subject = `Incoming update · ${grower} · ${n(t.boxes)} boxes`;
  const href = `${BASE}/workspace/inventory/`;
  const html = frame({
    kicker: "Approved · Now in Incoming", title: grower,
    lead: `René approved this manifest${shipped ? ` (${shipped})` : ""}. It's on its way:`,
    body: stats(m) + productBlocks(m),
    note: "It moves to On hand when the warehouse marks the trucks arrived.",
    button: { href, label: "See inventory" },
  });
  return { to: ROLE_EMAIL.bert, subject, html, text: [subject, "", "René approved this manifest. It's now in Incoming.", facts, "", ...lines, "", href].join("\n") };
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
