/* ============================================================
   Solvenza in HM's workspace (local working version).
   René and Bert ask in their own words — "what's coming from HCA?",
   "how many boxes of jalapeño are incoming?", "what's waiting for me?" —
   and Solvenza answers from the manifests on record. It only reads;
   approving stays a button in Manifests.
   ============================================================ */

import Anthropic from "@anthropic-ai/sdk";
import type { Asker, Draft, Manifest, Notice, NoticeTo, Sale } from "./types";
import { lotsOf, productTotals, receivedOf, soldOf, stageOf, stockPallets, totals } from "./types";
import { createDraft } from "./store";
export type { Asker };

const MODEL = "claude-opus-5-5";

/** Times as HM reads them: Rio Rico, Arizona. */
const az = (iso?: string) => iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "America/Phoenix", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : undefined;

export interface ChatTurn { role: "user" | "assistant"; text: string }

const STATE: Record<Manifest["status"], string> = {
  reading: "being read", review: "waiting for René's approval", approved: "approved", rejected: "set aside", failed: "couldn't be read, needs a look",
};

/** A compact picture of every manifest (no pallet lists) for the model to answer from. */
function snapshot(ms: Manifest[]) {
  return ms.slice(0, 200).map((m) => {
    const t = totals(m);
    return {
      id: m.id,
      grower: m.grower || m.from,
      status: m.status === "approved" ? (m.arrivedAt ? "approved · arrived (on hand)" : "approved · incoming (on the way)") : STATE[m.status],
      received: az(m.createdAt),
      via: m.source === "email" ? `email from ${m.from}` : "grower upload link",
      approved: m.approvedAt ? `${az(m.approvedAt)} by ${m.approvedBy}` : undefined,
      arrived: m.arrivedAt ? az(m.arrivedAt) : undefined,
      trucks: m.loads.map((l) => {
        const r = l.receipt, got = receivedOf(l);
        return {
          manifest: l.manifestNo, po: l.po, shipped: l.shipDate, trailer: l.trailer, carrier: l.carrier, seal: l.seal, boxes: l.totalBoxes, pallets: l.totalPallets,
          stage: stageOf(m, l),
          sold: l.sold?.length ? (() => { const x = soldOf(l); return { boxes: x.boxes, average_price: Math.round(x.avg * 100) / 100, amount: Math.round(x.amount * 100) / 100, boxes_left: got.boxes - x.boxes }; })() : undefined,
          lots: lotsOf(l).map((x) => ({ lot: x.lot, pallets: x.pallets, boxes: x.boxes })),
          receiving: r ? {
            status: r.status, by: r.receivedBy ?? r.startedBy, at: az(r.receivedAt ?? r.startedAt),
            seal_on_arrival: r.seal || undefined, reefer_f: r.reeferTemp || undefined, plates_match: r.plateOk ?? undefined,
            pallets_checked: got.checked, boxes_counted: got.boxes, boxes_short: got.short, pallets_damaged: got.damaged, pallets_missing: got.missing,
            issues: Object.entries(r.checks).filter(([, c]) => c.state !== "ok").map(([tag, c]) => ({ tag, state: c.state, boxes: c.boxes, note: c.note || undefined })),
            quality: r.inspections.map((i) => ({ lot: i.lot, score: i.score, grade: i.grade, pulp_f: i.pulpTemp || undefined, defects: i.defects.length ? i.defects : undefined, notes: i.notes || undefined })),
          } : undefined,
        };
      }),
      products: productTotals(m).map((r) => ({ product: r.product, pack: r.pack, size: r.size, label: r.label, boxes: r.boxes, pallets: r.pallets })),
      total: { boxes: t.boxes, pallets: t.pallets, trucks: t.trucks },
      notes: m.warnings.length ? m.warnings : undefined,
    };
  });
}

const WHO: Record<Asker, string> = {
  rene: "René Monteverde, HM's CFO. He checks and approves growers' shipping manifests",
  bert: "Bert Monteverde, who runs sales. He watches what's incoming (approved, on the way) and on hand (received by the warehouse team) to sell it",
  warehouse: "HM's warehouse and quality-control team on the dock. They receive the approved trucks: check the seal, the reefer and the plates, scan every pallet, note short or damaged pallets, and inspect each lot",
  grower: "a grower who ships to HM (their own shipments only are in the data). They want to know where each truck is, what HM counted when it arrived, and the quality of each lot. Sales and liquidations are not in the system yet",
};

const SYSTEM = (who: Asker) => `You are Solvenza, the assistant inside HM Distributors' ${who === "grower" ? "grower portal" : who === "warehouse" ? "warehouse app" : "workspace"} (a produce distributor in Rio Rico, Arizona; growers in Mexico ship to it).
You are talking with ${WHO[who]}.

You answer from the manifests on record, given as JSON in the conversation. Rules:
- Use only that data. If it isn't there, say so plainly. Never invent numbers, growers or dates.
- Be brief and concrete: lead with the answer (numbers, trucks, lots, dates), then at most a few short lines. Reply in the language you're asked in (English or Spanish)${who === "grower" ? "; the grower usually writes in Spanish. In Spanish, address them as \"usted\", never \"tú\"" : ""}.
- Plain text. Short "- " bullet lines are fine; no tables, no headings, no bold markers. Never show internal ids (like mf_…); name a shipment by grower, manifest numbers and date.
- Truck stages: "review" = waiting for René's approval; "approved" = approved, on the way; "receiving" = the warehouse team is checking it now; "received" = counted and signed on the dock (on hand).
- You can prepare actions with the prepare_action tool${who === "rene" ? " (approve a manifest, set one aside, or send a note)" : " (send a note)"}. Preparing does nothing by itself: it puts a card in front of ${who === "grower" ? "them" : "the person"} with Approve, and only their press makes it happen. Prepare one only when they ask for it (or clearly agree to your suggestion); then say in one short line what you prepared and that it waits for their Approve. Never say it's done.
- Notes are in-app messages about one shipment (manifest id required). ${who === "grower" ? "A grower's note always goes to HM (René). Write the note in the grower's own words and language." : "Write a note to a grower in Spanish (usted); to René, Bert or the warehouse in English unless asked otherwise."}
- Receiving pallets, inspections and uploads aren't actions you can prepare: say where they happen (the warehouse receives in Receiving and Quality control; the grower uploads in Subir embarque).`;

const NOTE_TO: Record<Asker, NoticeTo[]> = { rene: ["bert", "warehouse", "grower"], bert: ["rene", "warehouse", "grower"], warehouse: ["rene", "bert", "grower"], grower: ["rene"] };
const NAME: Record<NoticeTo, string> = { rene: "René", bert: "Bert", warehouse: "the warehouse team", grower: "the grower" };

function tool(who: Asker): Anthropic.Beta.BetaTool {
  const kinds = who === "rene" ? ["approve_manifest", "set_aside_manifest", "send_note"] : ["send_note"];
  return {
    name: "prepare_action",
    description: "Prepare one change for the person to approve. Nothing happens until they press Approve on the card.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: kinds },
        manifest_id: { type: "string", description: "The manifest's id from the data." },
        reason: { type: "string", description: "set_aside_manifest: why, in a few words." },
        to: { type: "string", enum: NOTE_TO[who], description: "send_note: who gets it." },
        message: { type: "string", description: "send_note: the note itself, ready to send." },
      },
      required: ["kind", "manifest_id"],
    },
  };
}

/** Turn the model's request into a waiting draft, after checking it's allowed for this person. */
async function prepare(who: Asker, growerId: string | undefined, manifests: Manifest[], input: Record<string, unknown>): Promise<{ draft?: Draft; error?: string }> {
  const kind = String(input.kind ?? ""), m = manifests.find((x) => x.id === input.manifest_id);
  if (!m) return { error: "No manifest with that id in the data." };
  const t = totals(m), es = who === "grower";
  const nos = m.loads.map((l) => l.manifestNo).filter(Boolean);
  const range = nos.length > 2 ? `${nos[0]}–${nos[nos.length - 1]}` : nos.join(", ");
  const facts = es
    ? [`Embarque: manifiestos ${range}`, `Cajas: ${t.boxes.toLocaleString()} · ${t.pallets} tarimas`]
    : [`Grower: ${m.grower || m.from}`, `Shipment: ${t.trucks} truck${t.trucks === 1 ? "" : "s"} · ${t.pallets} pallets · ${t.boxes.toLocaleString()} boxes`];
  if (kind === "approve_manifest" && who === "rene") {
    if (m.status !== "review") return { error: `It's ${m.status}, not waiting for approval.` };
    return { draft: await createDraft({ owner: who, kind, manifestId: m.id, app: "Manifests", title: `Approve ${m.grower || "this"} manifest`, lines: [...facts, "Then: Bert, the warehouse and the grower are told"] }) };
  }
  if (kind === "set_aside_manifest" && who === "rene") {
    if (m.status === "approved") return { error: "It's already approved." };
    const reason = String(input.reason ?? "").slice(0, 200);
    return { draft: await createDraft({ owner: who, kind, manifestId: m.id, app: "Manifests", title: `Set aside ${m.grower || "this"} manifest`, reason, lines: [...facts, ...(reason ? [`Reason: ${reason}`] : [])] }) };
  }
  if (kind === "send_note") {
    const to = String(input.to ?? (es ? "rene" : "")) as NoticeTo, message = String(input.message ?? "").trim().slice(0, 800);
    if (!NOTE_TO[who].includes(to)) return { error: "Can't send a note to that person." };
    if (!message) return { error: "The note is empty." };
    if (to === "grower" && !m.growerId) return { error: "This grower has no portal yet, so a note can't reach them." };
    return { draft: await createDraft({ owner: who, growerId, kind, manifestId: m.id, app: es ? "Mensajes" : "Notes", to, message,
      title: es ? "Enviar mensaje a HM" : `Note to ${to === "grower" ? m.grower || "the grower" : NAME[to]}`,
      lines: es ? [facts[0], `Para: HM Distributors (René)`] : [facts[0], `To: ${to === "grower" ? `${m.grower || "the grower"} (grower portal)` : NAME[to]}`] }) };
  }
  return { error: "That action isn't available here." };
}

export async function handleWorkspaceAsk(body: unknown, manifests: Manifest[], notices: Notice[] = [], sales: Sale[] = []): Promise<{ text?: string; drafts?: Draft[]; error?: string }> {
  const b = body as { role?: string; growerId?: string; turns?: ChatTurn[] } | null;
  const who: Asker = b?.role === "bert" || b?.role === "warehouse" || b?.role === "grower" ? b.role : "rene";
  const growerId = who === "grower" ? b?.growerId : undefined;
  const turns = (Array.isArray(b?.turns) ? b!.turns : []).filter((t) => t && typeof t.text === "string" && t.text.trim()).slice(-12);
  if (!turns.length || turns[turns.length - 1].role !== "user") return { error: who === "grower" ? "Escriba una pregunta." : "Ask a question." };
  if (!process.env.ANTHROPIC_API_KEY) return { error: who === "grower" ? "Solvenza no está disponible en esta computadora." : "Solvenza isn't set up on this computer (no Claude key)." };

  const client = new Anthropic();
  const today = new Date().toLocaleString("en-US", { timeZone: "America/Phoenix", weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " (Arizona time)";
  const messages: Anthropic.Beta.BetaMessageParam[] = turns.map((t, i) => ({
    role: t.role,
    content: i === turns.length - 1
      ? [{ type: "text" as const, text: `Today is ${today}.\n\nManifests on record (${manifests.length}):\n${JSON.stringify(snapshot(manifests))}${who === "rene" || who === "bert" ? `\n\nSales logged on Bert's Sales Desk, newest first (${sales.length}):\n${JSON.stringify(sales.slice(0, 60).map((x) => ({ order: x.no, at: az(x.at), customer: x.customer, salesperson: x.rep, ships: x.shipDate, po: x.po || undefined, terms: x.terms || undefined, status: x.status, total: Math.round(x.total * 100) / 100, lines: x.lines.map((l) => ({ product: l.product, size: l.size, label: l.label, boxes: l.boxes, price: l.price })) })))}\n\nOn hand right now (received less sold), by product, with the oldest load in days and the quality it came in with:\n${JSON.stringify(onHand(manifests))}` : ""}${who === "warehouse" ? `\n\nOn hand right now (received less sold), by product, with the oldest load in days and the quality it came in with:\n${JSON.stringify(onHand(manifests))}` : ""}\n\nNotices and notes this person received, newest first (${notices.length}):\n${JSON.stringify(notices.slice(0, 25).map((n) => ({ at: az(n.at), title: n.title, body: n.body, manifest_id: n.manifestId })))}` }, { type: "text" as const, text: t.text.slice(0, 4000) }]
      : t.text.slice(0, 4000),
  }));

  const made: Draft[] = [];
  try {
    for (let step = 0; step < 4; step++) {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 8000,
        thinking: { type: "adaptive" },
        output_config: { effort: "low" },
        system: SYSTEM(who),
        tools: [tool(who)],
        messages,
      });
      if (res.stop_reason === "refusal") return { text: who === "grower" ? "No puedo ayudar con eso." : "I can't help with that one.", drafts: made };
      const uses = res.content.filter((x): x is Anthropic.Beta.BetaToolUseBlock => x.type === "tool_use");
      if (res.stop_reason !== "tool_use" || !uses.length) {
        const text = res.content.filter((x): x is Anthropic.Beta.BetaTextBlock => x.type === "text").map((x) => x.text).join("\n").trim();
        return { text: text || (made.length ? "" : "I couldn't find an answer to that."), drafts: made };
      }
      messages.push({ role: "assistant", content: res.content });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const u of uses) {
        const r = await prepare(who, growerId, manifests, (u.input ?? {}) as Record<string, unknown>);
        if (r.draft) made.push(r.draft);
        results.push({ type: "tool_result", tool_use_id: u.id, is_error: !r.draft, content: r.draft ? `Prepared: "${r.draft.title}". It waits for their Approve; nothing has happened yet.` : `Not prepared: ${r.error}` });
      }
      messages.push({ role: "user", content: results });
    }
    return { text: "", drafts: made };
  } catch (err) {
    console.error("[workspace solvenza]", err instanceof Error ? err.message : err);
    return { error: who === "grower" ? "Solvenza no pudo responder. Intente de nuevo." : "Solvenza couldn't answer just now. Try again.", drafts: made };
  }
}

/** On hand by product for Solvenza: boxes left, oldest load in days, average quality. */
function onHand(ms: Manifest[]) {
  const map = new Map<string, { product: string; size: string; label: string; boxes: number; oldest_days: number; scores: number[] }>();
  for (const p of stockPallets(ms)) {
    if (!p.boxes) continue;
    const k = `${p.product}|${p.size}|${p.label}`;
    const cur = map.get(k) ?? { product: p.product, size: p.size, label: p.label, boxes: 0, oldest_days: 0, scores: [] };
    cur.boxes += p.boxes; cur.oldest_days = Math.max(cur.oldest_days, p.days); if (p.score != null) cur.scores.push(p.score);
    map.set(k, cur);
  }
  return [...map.values()].map(({ scores, ...x }) => ({ ...x, quality: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : undefined }));
}
