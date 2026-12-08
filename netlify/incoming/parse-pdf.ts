/* ============================================================
   Grower manifest PDF (or photo) — read by Claude.
   Every grower uses their own layout; Claude returns the same
   shape for all of them, and René checks it before approving.
   ============================================================ */

import Anthropic from "@anthropic-ai/sdk";
import type { ManifestLoad } from "./types";
import { linesFromPallets } from "./types";

const MODEL = "claude-opus-5-5";

const str = { type: "string" };
const nullable = (s: object) => ({ anyOf: [s, { type: "null" }] });

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["grower", "summary", "unsure", "loads"],
  properties: {
    grower: { type: "string", description: "The shipper / grower company (REMITENTE), as printed." },
    summary: { type: "string", description: "One plain sentence: what the document is and what it ships." },
    unsure: { type: "array", items: str, description: "Anything René should double-check: hard-to-read numbers, totals that don't add up, missing fields. Empty if nothing." },
    loads: {
      type: "array",
      description: "One entry per truck / manifest in the document (usually one).",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["manifestNo", "po", "shipDate", "shipTime", "carrier", "driver", "driverPhone", "license", "trailer", "trailerPlates", "tractorPlates", "seal", "scac", "brokerUS", "agentMX", "lines", "pallets", "totalBoxes", "totalPallets", "totalLbs"],
        properties: {
          manifestNo: { type: "string", description: "Manifest / embarque / remisión number." },
          po: { type: "string", description: "P.O. or reference number, or empty." },
          shipDate: { type: "string", description: "Ship date as YYYY-MM-DD. Mexican documents write day/month/year (07/12/2026 = 2026-12-07)." },
          shipTime: { type: "string", description: "HH:MM 24-hour, or empty." },
          carrier: { type: "string", description: "Trucking company (línea transportista), or empty." },
          driver: str, driverPhone: str, license: str,
          trailer: { type: "string", description: "Trailer / caja number." },
          trailerPlates: str, tractorPlates: str,
          seal: { type: "string", description: "Seal number(s) (sello)." },
          scac: str,
          brokerUS: { type: "string", description: "US customs broker (agencia aduanal USA), or empty." },
          agentMX: { type: "string", description: "Mexican customs agent, or empty." },
          lines: {
            type: "array",
            description: "Product totals: one row per product / label / size line on the manifest.",
            items: {
              type: "object", additionalProperties: false,
              required: ["product", "pack", "size", "label", "boxes", "pallets", "lbs"],
              properties: {
                product: { type: "string", description: "Product as printed, in title case (e.g. 'Chile Jalapeño 2da', 'Grey Squash')." },
                pack: { type: "string", description: "Pack / envase (e.g. '1 1/9', '1 Bushel', '24 Lbs'), or empty." },
                size: { type: "string", description: "Size / tamaño (e.g. 'XL', 'Fancy', 'Medium')." },
                label: { type: "string", description: "Label / etiqueta / brand (e.g. 'Mr. Produce', 'HM')." },
                boxes: { type: "integer" },
                pallets: nullable({ type: "integer" }),
                lbs: nullable({ type: "number", description: "Total pounds for the line if given." }),
              },
            },
          },
          pallets: {
            type: "array",
            description: "Whenever the document lists individual pallets, on any page (a 'croquis de embarque', a pallet table, a loading diagram): one entry per pallet, with its own boxes, field and pack date. Otherwise empty.",
            items: {
              type: "object", additionalProperties: false,
              required: ["tag", "code", "product", "pack", "size", "label", "boxes", "lbs", "field", "packDate"],
              properties: {
                tag: { type: "string", description: "Pallet tag number, digits as printed." },
                code: str, product: str, pack: str, size: str, label: str,
                boxes: { type: "integer" },
                lbs: nullable({ type: "number" }),
                field: { type: "string", description: "Where the pallet was grown: the field / campo / rancho / lote / cuarto frío column, as printed (e.g. 'Campo 52'). Empty if not printed." },
                packDate: { type: "string", description: "YYYY-MM-DD or empty." },
              },
            },
          },
          totalBoxes: { type: "integer", description: "Total boxes as printed (or the sum if not printed)." },
          totalPallets: { type: "integer" },
          totalLbs: nullable({ type: "number" }),
        },
      },
    },
  },
};

const SYSTEM = `You read shipping manifests (manifiestos de embarque) that Mexican growers send to HM Distributors, a produce distributor in Rio Rico, Arizona. Read the document carefully and fill in the schema exactly as printed: numbers digit for digit, names as written. Do not invent anything; leave a field empty when it isn't on the document. Product names in title case, keeping Spanish words (Jalapeño, Calabaza). If printed totals don't match the sum of the lines, keep the printed total and say so in "unsure". Read every page: a later page often has the pallet list (croquis) with each pallet's field and pack date; record those pallets as well as the product lines. Pages that are only legal text (acta de supervisión, certifications) add nothing to the lines.`;

export async function readManifestDocument(files: { name: string; type: string; data: Buffer }[], hint: string) {
  const client = new Anthropic();
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const f of files) {
    content.push({ type: "text", text: `File: ${f.name}` });
    if (f.type === "application/pdf") {
      content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data.toString("base64") } });
    } else if (/^image\/(jpeg|png|webp|gif)$/.test(f.type)) {
      content.push({ type: "image", source: { type: "base64", media_type: f.type as "image/jpeg", data: f.data.toString("base64") } });
    }
  }
  content.push({ type: "text", text: hint ? `Context from the sender: ${hint}` : "Read the manifest." });

  const res = await client.beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default" as unknown as Anthropic.Beta.BetaFallbackParam[],
    system: SYSTEM,
    messages: [{ role: "user", content }],
  }).finalMessage();
  if (res.stop_reason === "refusal") throw new Error("refused");
  if (res.stop_reason === "max_tokens") throw new Error("too_long");
  const raw = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
  const out = JSON.parse(raw) as { grower: string; summary: string; unsure: string[]; loads: ManifestLoad[] };

  // Check the printed totals against the lines
  for (const l of out.loads) {
    if (!l.lines.length && l.pallets.length) l.lines = linesFromPallets(l.pallets);
    const sum = l.lines.reduce((a, r) => a + (r.boxes || 0), 0);
    if (!l.totalBoxes) l.totalBoxes = sum;
    else if (sum && sum !== l.totalBoxes) out.unsure.push(`Manifest ${l.manifestNo || "?"}: the lines add up to ${sum.toLocaleString()} boxes, the printed total is ${l.totalBoxes.toLocaleString()}.`);
    if (l.pallets.length) {
      const pb = l.pallets.reduce((a, p) => a + (p.boxes || 0), 0);
      if (pb !== l.totalBoxes) out.unsure.push(`Manifest ${l.manifestNo || "?"}: the pallet list adds up to ${pb.toLocaleString()} boxes, not ${l.totalBoxes.toLocaleString()}.`);
      if (!l.totalPallets) l.totalPallets = l.pallets.length;
    }
    if (!l.totalPallets) l.totalPallets = l.lines.reduce((a, r) => a + (r.pallets ?? 0), 0);
  }
  return out;
}
