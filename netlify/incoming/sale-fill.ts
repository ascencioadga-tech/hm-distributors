/* ============================================================
   Solvenza on the New Sale sheet: reads an order (a screenshot of an
   email or a WhatsApp chat, or the order typed out) and fills the
   sheet. It only fills the form; nothing is logged until the person
   presses Log Sale. Products are matched to what is ON HAND only.
   ============================================================ */

import Anthropic from "@anthropic-ai/sdk";
import type { Manifest } from "./types";
import { skuKey, stockPallets } from "./types";

const MODEL = "claude-opus-5-5";

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["customer", "po", "ship_date", "terms", "salesperson", "notes", "lines", "unsure"],
  properties: {
    customer: { type: "string", description: "Buyer's company (or person) name; empty if not stated" },
    po: { type: "string", description: "P.O. number if given, else empty" },
    ship_date: { type: "string", description: "YYYY-MM-DD if a ship/pick-up date is given or clearly implied (e.g. 'mañana'), else empty" },
    terms: { type: "string", description: "Payment terms if stated (Net 21, COD…), else empty" },
    salesperson: { type: "string", description: "HM salesperson if the message makes it clear, else empty" },
    notes: { type: "string", description: "Delivery/pick-up details, destination, temperature, anything else worth keeping; short" },
    lines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["sku", "boxes", "price", "asked"],
        properties: {
          sku: { type: "string", description: "Exactly one key from the on-hand list, or empty if nothing on hand matches" },
          boxes: { type: "integer", description: "Boxes asked for (convert pallets to boxes only if the message gives boxes per pallet; else use the number of boxes stated)" },
          price: { type: "number", description: "Price per box in USD if stated, else 0" },
          asked: { type: "string", description: "The line as the customer wrote it, short" },
        },
      },
    },
    unsure: { type: "array", items: { type: "string" }, description: "At most 3 short notes for the salesperson, one per issue (an item not on hand, a label you had to choose). Do not repeat an item; do not mention missing prices (the empty price field shows that). English." },
  },
} as const;

export interface SaleFill {
  customer: string; po: string; shipDate: string; terms: string; rep: string; notes: string;
  lines: { key: string; boxes: number; price: number; asked: string }[];
  unsure: string[];
}

export async function fillSale(input: { text: string; images: { type: string; data: string }[]; reps: string[] }, manifests: Manifest[]): Promise<{ fill?: SaleFill; error?: string }> {
  if (!process.env.ANTHROPIC_API_KEY) return { error: "Solvenza isn't set up on this computer (no Claude key)." };
  const text = (input.text || "").slice(0, 6000);
  const images = (input.images || []).filter((i) => /^image\/(jpeg|png|webp|gif)$/.test(i.type) && i.data.length < 7_000_000).slice(0, 4);
  if (!text.trim() && !images.length) return { error: "Paste the order or add a screenshot." };

  // what's on hand right now, one line per product · size · label
  const map = new Map<string, { sku: string; product: string; pack: string; size: string; label: string; boxes: number }>();
  for (const p of stockPallets(manifests)) {
    if (!p.boxes) continue;
    const k = skuKey(p);
    const cur = map.get(k) ?? { sku: k, product: p.product, pack: p.pack, size: p.size, label: p.label, boxes: 0 };
    cur.boxes += p.boxes; map.set(k, cur);
  }
  const onHand = [...map.values()];
  const tz = { timeZone: "America/Phoenix" } as const;
  const today = new Date().toLocaleDateString("en-CA", tz);
  const weekday = new Date().toLocaleDateString("en-US", { ...tz, weekday: "long" });

  const content: Anthropic.Beta.BetaContentBlockParam[] = images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.type as "image/png", data: i.data } }));
  content.push({ type: "text", text: `Today is ${weekday}, ${today} (Arizona).\n\nOn hand at HM right now (sku = the key to use):\n${JSON.stringify(onHand)}\n\nHM salespeople so far: ${input.reps.join(", ") || "Bert"}\n\n${text.trim() ? `The order as written:\n${text}` : "The order is in the screenshot(s) above."}` });

  const client = new Anthropic();
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 6000,
      thinking: { type: "adaptive" },
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: `You read produce orders for HM Distributors (Nogales, Arizona) and fill the New Sale sheet for the salesperson. Orders come as screenshots of emails or WhatsApp chats, or typed out, in English or Spanish ("chile bell", "morrón", "pepino", sizes like MED/LAR/XL/EXL, labels like SPV). Match each requested item to ONE sku from the on-hand list (same product and size; prefer the label they name; if no label is named and several match, pick the one with the most boxes and say so in unsure). Never invent a sku. If an item isn't on hand, leave sku empty and say so in unsure. In a chat, the customer is the other party, not HM. Prices: only what the message states. Keep notes short.`,
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason === "refusal") return { error: "Solvenza couldn't read that order." };
    const raw = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
    const o = JSON.parse(raw) as { customer: string; po: string; ship_date: string; terms: string; salesperson: string; notes: string; lines: { sku: string; boxes: number; price: number; asked: string }[]; unsure: string[] };
    const keys = new Set(onHand.map((x) => x.sku));
    const unsure = [...(o.unsure || [])];
    const lines = (o.lines || []).filter((l) => {
      if (keys.has(l.sku)) return true;
      if (l.asked && !unsure.length) unsure.push(`Not on hand: ${l.asked}`);
      return false;
    }).map((l) => ({ key: l.sku, boxes: Math.max(0, Math.round(l.boxes || 0)), price: Math.max(0, Number(l.price) || 0), asked: l.asked || "" }));
    return { fill: { customer: o.customer || "", po: o.po || "", shipDate: /^\d{4}-\d{2}-\d{2}$/.test(o.ship_date) ? o.ship_date : "", terms: o.terms || "", rep: o.salesperson || "", notes: o.notes || "", lines, unsure } };
  } catch {
    return { error: "Solvenza couldn't read that order. Try again." };
  }
}
