/* ============================================================
   Solvenza inside Quality Control — the server half
   --------------------------------------------------------------
   The QC app sends the question, the conversation so far and the
   inspections it holds (Supabase, or this browser's copy in local
   mode). Claude answers by calling the tools below over that list.
   Nothing here sends or changes anything: sending a report or making
   an export comes back as a draft the inspector approves in the app.

   Used by the local dev route (app/api/solvenza/route.dev.ts) and the
   Netlify function (netlify/functions/ask-solvenza.mts).
   ============================================================ */

import Anthropic from "@anthropic-ai/sdk";
import {
  TEMPLATES, templateById, CUSTOMER_REPORTS, summarize, defectEn, suggestedScore, CONDITIONS, countOutOfSpec,
  type Inspection,
} from "./templates";

export const MODEL = "claude-opus-5-5";
const MAX_ROUNDS = 8;

/* ---------- what the app gets back ---------- */

export type SolvenzaItem =
  | { type: "inspections"; title: string; ids: string[] }
  | { type: "send_report"; draftId: string; inspectionId: string; audience: "grower" | "customer"; to: string; cc: string; note: string }
  | { type: "export"; draftId: string; title: string; ids: string[] };

export type SolvenzaTurn = { role: "user" | "assistant"; text: string };

export type SolvenzaReply = { text: string; items: SolvenzaItem[]; error?: string };

/* ---------- helpers over one inspection ---------- */

const pct = (g: number | null) => (g == null ? null : Math.round(g * 100));

function facts(ins: Inspection) {
  const t = templateById(ins.templateId);
  const s = summarize(t, ins.boxes ?? []);
  const score = ins.score ?? suggestedScore(s.grade);
  const sent = ins.sent ?? [];
  return { t, s, score, sent };
}

function sentLine(sent: NonNullable<Inspection["sent"]>, a: "grower" | "customer") {
  const mine = sent.filter((x) => (x.audience ?? "customer") === a);
  const last = mine[mine.length - 1];
  return last ? `sent ${last.at.slice(0, 10)} to ${last.to}` : "not sent yet";
}

function row(ins: Inspection) {
  const { t, s, score, sent } = facts(ins);
  return {
    id: ins.id,
    date: ins.date || null,
    product: t.name,
    brand_label: ins.label || null,
    grower: ins.growerName || null,
    customer: ins.customerName || null,
    lot: ins.lotNumber || null,
    po: ins.poNumber || null,
    pallet_tags: (ins.tags ?? []).map((g) => g.code).filter(Boolean),
    inspector: ins.inspector || null,
    status: ins.status,
    decision: ins.decision || null,
    boxes: (ins.boxes ?? []).length,
    clean_pct: pct(s.grade),
    score: score ? `${score} ${CONDITIONS[score]?.label ?? ""}`.trim() : null,
    top_defects: s.byDefect.slice(0, 3).map((d) => `${defectEn(d.name)} ${(d.pct * 100).toFixed(1)}%`),
    grower_report: sentLine(sent, "grower"),
    customer_report: sentLine(sent, "customer"),
  };
}

function detail(ins: Inspection) {
  const { t, s, score, sent } = facts(ins);
  return {
    ...row(ins),
    sheet: t.sheetTitle,
    temps_f: ins.temps ?? [],
    origin: ins.origin || null,
    received_qty: ins.receivedQty || null,
    ordered_qty: ins.orderedQty || null,
    grower_email: ins.growerEmail || null,
    customer_email: ins.customerEmail || null,
    cc_email: ins.ccEmail || null,
    pallet_tags: (ins.tags ?? []).map((g) => ({ code: g.code, text: g.text })),
    pieces: s.pieces,
    defects: s.defects,
    by_size: s.bySize.map((z) => ({ size: z.size, boxes: z.boxes, pieces: z.pieces, clean_pct: pct(z.grade) })),
    by_defect: s.byDefect.map((d) => ({ defect: defectEn(d.name), pieces: d.n, pct: +(d.pct * 100).toFixed(1) })),
    boxes_detail: (ins.boxes ?? []).map((b, i) => ({
      n: i + 1, size: b.size, label: b.label, packer: b.packer || null, count: b.count, weight_lb: b.weight,
      count_out_of_spec: countOutOfSpec(t, b),
      defects: Object.fromEntries(Object.entries(b.defects).filter(([, n]) => n).map(([k, n]) => [defectEn(k), n])),
    })),
    notes: ins.notes || null,
    report_comments: ins.reportComments || null,
    score_is_manual: ins.score != null,
    suggested_score: score,
    sent_history: sent.map((x) => ({ to: x.to, at: x.at, report: x.audience ?? "customer" })),
    created_at: ins.createdAt,
  };
}

/* ---------- search ---------- */

type Filters = {
  query?: string; product?: string; grower?: string; customer?: string; lot?: string; po?: string; tag?: string;
  inspector?: string; packer?: string; brand?: string; defect?: string;
  status?: "draft" | "done"; decision?: string; report_sent?: boolean; grower_report_sent?: boolean; customer_report_sent?: boolean;
  date_from?: string; date_to?: string; clean_below?: number; clean_at_least?: number; limit?: number;
};

const has = (hay: unknown, needle: string) => String(hay ?? "").toLowerCase().includes(needle.toLowerCase().trim());

function matches(ins: Inspection, f: Filters): boolean {
  const { t, s, sent } = facts(ins);
  if (f.product && !has(t.name, f.product) && !has(t.id, f.product)) return false;
  if (f.grower && !has(ins.growerName, f.grower) && !has(ins.growerEmail, f.grower)) return false;
  if (f.customer && !has(ins.customerName, f.customer) && !has(ins.customerEmail, f.customer)) return false;
  if (f.lot && !has(ins.lotNumber, f.lot)) return false;
  if (f.po && !has(ins.poNumber, f.po)) return false;
  if (f.tag && !(ins.tags ?? []).some((g) => has(g.code, f.tag!) || has(g.text, f.tag!))) return false;
  if (f.inspector && !has(ins.inspector, f.inspector)) return false;
  if (f.brand && !has(ins.label, f.brand) && !(ins.boxes ?? []).some((b) => has(b.label, f.brand!))) return false;
  if (f.packer && !(ins.boxes ?? []).some((b) => String(b.packer ?? "").trim() === f.packer!.replace(/^#/, "").trim())) return false;
  if (f.defect && !s.byDefect.some((d) => has(defectEn(d.name), f.defect!) || has(d.name, f.defect!))) return false;
  if (f.status && ins.status !== f.status) return false;
  if (f.decision && (ins.decision || "none") !== f.decision) return false;
  if (f.report_sent != null && (sent.length > 0) !== f.report_sent) return false;
  if (f.grower_report_sent != null && sent.some((x) => x.audience === "grower") !== f.grower_report_sent) return false;
  if (f.customer_report_sent != null && sent.some((x) => (x.audience ?? "customer") === "customer") !== f.customer_report_sent) return false;
  if (f.date_from && (!ins.date || ins.date < f.date_from)) return false;
  if (f.date_to && (!ins.date || ins.date > f.date_to)) return false;
  const g = pct(s.grade);
  if (f.clean_below != null && (g == null || g >= f.clean_below)) return false;
  if (f.clean_at_least != null && (g == null || g < f.clean_at_least)) return false;
  if (f.query) {
    const words = f.query.toLowerCase().split(/\s+/).filter(Boolean);
    const blob = JSON.stringify(row(ins)).toLowerCase() + " " + (ins.notes ?? "").toLowerCase() + " " +
      (ins.tags ?? []).map((x) => x.text).join(" ").toLowerCase();
    if (!words.every((w) => blob.includes(w))) return false;
  }
  return true;
}

const byNewest = (a: Inspection, b: Inspection) =>
  (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || "");

/* ---------- tools ---------- */

const FILTER_PROPS = {
  query: { type: "string", description: "Free words matched against everything (notes, tag text, names)." },
  product: { type: "string", description: "Product name or part of it, e.g. 'roma', 'eggplant', 'jalapeno', 'green bell'." },
  grower: { type: "string", description: "Grower / shipper whose product HM received." },
  customer: { type: "string", description: "HM's customer the product goes to." },
  lot: { type: "string", description: "Lot number or part of it." },
  po: { type: "string", description: "Customer PO number or part of it." },
  tag: { type: "string", description: "Pallet tag barcode number or tag text." },
  inspector: { type: "string" },
  packer: { type: "string", description: "Packer number as written on the box, e.g. '10'." },
  brand: { type: "string", description: "Brand/label, e.g. 'SPV', 'Paris', 'The Wolf', 'Mr. Produce'." },
  defect: { type: "string", description: "Defect name in English (or the inspectors' Spanish)." },
  status: { type: "string", enum: ["draft", "done"] },
  decision: { type: "string", enum: ["pass", "regrade", "hold", "reject", "none"] },
  report_sent: { type: "boolean", description: "true = any report went out; false = none sent yet." },
  grower_report_sent: { type: "boolean" },
  customer_report_sent: { type: "boolean" },
  date_from: { type: "string", description: "YYYY-MM-DD, inclusive." },
  date_to: { type: "string", description: "YYYY-MM-DD, inclusive." },
  clean_below: { type: "number", description: "Only inspections whose clean percentage is below this (0-100)." },
  clean_at_least: { type: "number", description: "Only inspections whose clean percentage is at least this (0-100)." },
} as const;

const TOOLS: Anthropic.Tool[] = [
  {
    name: "search_inspections",
    description: "Find inspections by any mix of filters. Returns one compact row per inspection, newest first. Call with no filters to list everything.",
    input_schema: { type: "object", properties: { ...FILTER_PROPS, limit: { type: "integer", description: "Default 25." } } },
  },
  {
    name: "get_inspection",
    description: "Everything about one inspection: sizes, every box, defects, temperatures, tags, notes, report comments, who it was sent to.",
    input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  {
    name: "summarize_inspections",
    description: "Totals across inspections grouped by product, customer, packer, brand, inspector, defect or month: inspections, pieces, clean %, top defects. Takes the same filters as search_inspections.",
    input_schema: {
      type: "object",
      properties: { group_by: { type: "string", enum: ["product", "grower", "customer", "packer", "brand", "inspector", "defect", "month"] }, ...FILTER_PROPS },
      required: ["group_by"],
    },
  },
  {
    name: "show_inspections",
    description: "Show inspections to the person as cards they can tap to open. Use this whenever your answer is about specific inspections, so they don't have to look for them.",
    input_schema: {
      type: "object",
      properties: { title: { type: "string", description: "Short heading, e.g. 'Eggplant · Desert Bloom'." }, ids: { type: "array", items: { type: "string" } } },
      required: ["title", "ids"],
    },
  },
  {
    name: "prepare_send_report",
    description: "Get a report ready to email for one finished inspection, to the grower/shipper (includes results by packer) or to the customer (no packer detail). It is NOT sent: the person sees a draft and approves it. Defaults to that recipient's email on the inspection, and the CC.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string" },
        audience: { type: "string", enum: CUSTOMER_REPORTS ? ["grower", "customer"] : ["grower"], description: "Who it's for. Pick from what the person said; if unclear, the one not sent yet." },
        to: { type: "string", description: "Only if the person asked for a different recipient." },
        cc: { type: "string" },
        note: { type: "string", description: "Optional short line about why it's being sent." },
      },
      required: ["id"],
    },
  },
  {
    name: "prepare_export",
    description: "Get a spreadsheet (CSV) of the given inspections ready to download. The person approves the download.",
    input_schema: {
      type: "object",
      properties: { title: { type: "string" }, ids: { type: "array", items: { type: "string" } } },
      required: ["title", "ids"],
    },
  },
];

const SYSTEM = `You are Solvenza, working inside HM Distributors' Quality Control app (Nogales, Arizona). HM inspects produce at the dock — bell peppers, squash, Romas, beans, chiles, tomatillos, eggplant and more — box by box, counting pieces and defects, and emails a report about each lot.

${CUSTOMER_REPORTS
  ? `Each inspection can have two reports: one for the grower/shipper whose product HM received (it includes results by packer) and one for HM's customer (no packer detail). "Send the report" without a recipient means whichever hasn't gone out yet; say which one you prepared.`
  : `Reports go to the grower/shipper whose product HM received (with results by packer). Reports to customers aren't switched on yet: if someone asks for one, say so briefly and offer the grower report.`}

Nogales is a border town: people write in Spanish, English or a mix. Understand all of it and reply in the language they wrote in. Reports are always in English.

People ask you for specific inspections, often in a hurry and from a phone: by product, customer, lot, PO, pallet tag, packer, brand, date, defect or result. Your job is to find them fast and put them in front of the person.

How to work:
- Look things up with the tools; never guess numbers, lots or names. If a search finds nothing, loosen it once (drop a filter, try part of the number) before saying so.
- When the answer is about particular inspections, call show_inspections with them so they appear as cards.
- To email a report, call prepare_send_report with the right audience (grower or customer). To give a spreadsheet, call prepare_export. These only prepare a draft. Never say a report was sent or a file was made; say it is ready for them to approve.
- Only finished inspections (status done) can be emailed. If it's still a draft or has no email for that recipient, say what's missing.
- "Clean %" is the share of pieces with no defects. Scores run 1–5 (5 Excellent … 1 Very poor).
- Dates: resolve "today", "yesterday", "last week" from the date given with the question. Write dates like "Nov 27".

How to answer:
- Plain and short — two to four sentences, or a few short bullet lines for lists. Lead with the answer.
- Use the words people use at the dock: lot, PO, pallet tag, packer, clean %, re-grade. Don't mention tools, IDs, JSON or the database.
- If the question is unclear, make your best reasonable reading and say which one you took, rather than asking.`;

/* ---------- running a tool ---------- */

type Ctx = { list: Inspection[]; items: SolvenzaItem[] };

function asFilters(input: Record<string, unknown>): Filters {
  const f: Filters = {};
  for (const k of Object.keys(FILTER_PROPS) as (keyof typeof FILTER_PROPS)[]) {
    const v = input[k];
    if (v === undefined || v === null || v === "") continue;
    (f as Record<string, unknown>)[k] = v;
  }
  if (typeof input.limit === "number") f.limit = input.limit;
  return f;
}

function groupKeys(ins: Inspection, by: string): string[] {
  const { t, s } = facts(ins);
  switch (by) {
    case "product": return [t.name];
    case "grower": return [ins.growerName || "(no grower)"];
    case "customer": return [ins.customerName || "(no customer)"];
    case "inspector": return [ins.inspector || "(no inspector)"];
    case "month": return [(ins.date || "").slice(0, 7) || "(no date)"];
    case "brand": return [...new Set((ins.boxes ?? []).map((b) => b.label || ins.label || "(no brand)"))];
    case "packer": return [...new Set((ins.boxes ?? []).map((b) => (b.packer ? `#${b.packer}` : "(no packer)")))];
    case "defect": return s.byDefect.map((d) => defectEn(d.name));
    default: return ["all"];
  }
}

function summarizeGroups(list: Inspection[], by: string) {
  const groups = new Map<string, { inspections: Set<string>; pieces: number; defects: number; defectMap: Map<string, number> }>();
  for (const ins of list) {
    const t = templateById(ins.templateId);
    const boxesFor = (key: string) =>
      by === "packer" ? (ins.boxes ?? []).filter((b) => (b.packer ? `#${b.packer}` : "(no packer)") === key)
      : by === "brand" ? (ins.boxes ?? []).filter((b) => (b.label || ins.label || "(no brand)") === key)
      : ins.boxes ?? [];
    for (const key of groupKeys(ins, by)) {
      const g = groups.get(key) ?? { inspections: new Set(), pieces: 0, defects: 0, defectMap: new Map() };
      const s = summarize(t, boxesFor(key));
      g.inspections.add(ins.id);
      if (by === "defect") {
        const d = s.byDefect.find((x) => defectEn(x.name) === key);
        g.pieces += s.pieces; g.defects += d?.n ?? 0;
      } else {
        g.pieces += s.pieces; g.defects += s.defects;
        s.byDefect.forEach((d) => g.defectMap.set(defectEn(d.name), (g.defectMap.get(defectEn(d.name)) ?? 0) + d.n));
      }
      groups.set(key, g);
    }
  }
  return [...groups.entries()]
    .map(([key, g]) => ({
      group: key,
      inspections: g.inspections.size,
      pieces: g.pieces,
      ...(by === "defect"
        ? { defect_pieces: g.defects, pct_of_pieces: g.pieces ? +((g.defects / g.pieces) * 100).toFixed(1) : null }
        : {
            clean_pct: g.pieces ? Math.round(((g.pieces - g.defects) / g.pieces) * 100) : null,
            top_defects: [...g.defectMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
              .map(([n, c]) => `${n} ${g.pieces ? ((c / g.pieces) * 100).toFixed(1) : 0}%`),
          }),
      ids: [...g.inspections].slice(0, 12),
    }))
    .sort((a, b) => b.inspections - a.inspections || b.pieces - a.pieces);
}

let draftSeq = 0;
const draftId = () => `d${Date.now().toString(36)}${(++draftSeq).toString(36)}`;

function runTool(name: string, input: Record<string, unknown>, ctx: Ctx): { content: string; isError?: boolean } {
  const byId = (id: unknown) => ctx.list.find((i) => i.id === id);
  const json = (x: unknown) => ({ content: JSON.stringify(x) });
  const validIds = (ids: unknown) => (Array.isArray(ids) ? ids.filter((id) => byId(id)).map(String) : []);

  switch (name) {
    case "search_inspections": {
      const f = asFilters(input);
      const hits = ctx.list.filter((i) => matches(i, f)).sort(byNewest);
      const limit = Math.min(Math.max(f.limit ?? 25, 1), 100);
      return json({ total: hits.length, showing: Math.min(hits.length, limit), rows: hits.slice(0, limit).map(row) });
    }
    case "get_inspection": {
      const ins = byId(input.id);
      return ins ? json(detail(ins)) : { content: `No inspection with id ${String(input.id)}.`, isError: true };
    }
    case "summarize_inspections": {
      const f = asFilters(input);
      const hits = ctx.list.filter((i) => matches(i, f));
      return json({ inspections: hits.length, groups: summarizeGroups(hits, String(input.group_by ?? "product")) });
    }
    case "show_inspections": {
      const ids = validIds(input.ids);
      if (!ids.length) return { content: "None of those ids exist.", isError: true };
      ctx.items.push({ type: "inspections", title: String(input.title ?? "Inspections").slice(0, 80), ids: ids.slice(0, 30) });
      return { content: `Shown ${ids.length} card(s).` };
    }
    case "prepare_send_report": {
      const ins = byId(input.id);
      if (!ins) return { content: `No inspection with id ${String(input.id)}.`, isError: true };
      if (ins.status !== "done") return { content: "This inspection is still a draft; it has to be finished before the report can go out.", isError: true };
      const audience = !CUSTOMER_REPORTS ? "grower" : input.audience === "grower" ? "grower" : input.audience === "customer" ? "customer"
        : ins.growerEmail && !(ins.sent ?? []).some((x) => x.audience === "grower") ? "grower" : "customer";
      const to = String(input.to || (audience === "grower" ? ins.growerEmail : ins.customerEmail) || "").trim();
      if (!to) return { content: `This inspection has no ${audience} email. Ask who it should go to.`, isError: true };
      ctx.items.push({
        type: "send_report", draftId: draftId(), inspectionId: ins.id, audience, to,
        cc: String(input.cc ?? ins.ccEmail ?? "").trim(), note: String(input.note ?? "").slice(0, 300),
      });
      const prior = (ins.sent ?? []).filter((x) => (x.audience ?? "customer") === audience);
      const already = prior.length ? ` (Note: the ${audience} report already went out on ${prior[prior.length - 1].at.slice(0, 10)}.)` : "";
      return { content: `Draft ready for approval — ${audience} report to ${to}.${already}` };
    }
    case "prepare_export": {
      const ids = validIds(input.ids);
      if (!ids.length) return { content: "None of those ids exist.", isError: true };
      ctx.items.push({ type: "export", draftId: draftId(), title: String(input.title ?? "Inspections").slice(0, 80), ids });
      return { content: `Spreadsheet of ${ids.length} inspection(s) ready for approval.` };
    }
    default:
      return { content: `Unknown tool ${name}.`, isError: true };
  }
}

/* ---------- the conversation ---------- */

export async function askSolvenza(opts: {
  history: SolvenzaTurn[];
  question: string;
  inspections: Inspection[];
  today: string;
  userName?: string;
  apiKey?: string;
}): Promise<SolvenzaReply> {
  const client = new Anthropic(opts.apiKey ? { apiKey: opts.apiKey } : {});
  const ctx: Ctx = { list: opts.inspections, items: [] };

  // Earlier turns go back as plain text; only this turn carries tool calls.
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const t of opts.history.slice(-12)) {
    if (!t.text.trim()) continue;
    const last = messages[messages.length - 1];
    if (last && last.role === t.role) last.content = `${last.content as string}\n\n${t.text}`;
    else messages.push({ role: t.role, content: t.text });
  }
  if (messages[0]?.role === "assistant") messages.shift();
  if (messages.length && messages[messages.length - 1].role === "user") messages.push({ role: "assistant", content: "(no reply)" });
  messages.push({
    role: "user",
    content: [
      { type: "text", text: `Today is ${opts.today}. ${opts.userName ? `I'm ${opts.userName}. ` : ""}${opts.inspections.length} inspections on record.` },
      { type: "text", text: opts.question },
    ],
  });

  let text = "";
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      // "default" routes a declined turn by refusal category; this SDK
      // version only types the array form.
      fallbacks: "default" as unknown as Anthropic.Beta.BetaFallbackParam[],
      system: SYSTEM,
      tools: TOOLS,
      messages,
    });

    const said = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
    if (said) text = said;

    if (res.stop_reason === "refusal") return { text: text || "I can't help with that one.", items: ctx.items };
    if (res.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: res.content }); continue; }

    const calls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (!calls.length || res.stop_reason !== "tool_use") break;

    messages.push({ role: "assistant", content: res.content });
    messages.push({
      role: "user",
      content: calls.map((c) => {
        const out = runTool(c.name, (c.input ?? {}) as Record<string, unknown>, ctx);
        return { type: "tool_result" as const, tool_use_id: c.id, content: out.content, ...(out.isError ? { is_error: true } : {}) };
      }),
    });
  }
  return { text: text || "Here's what I found.", items: ctx.items };
}

/** Handles one HTTP request body for either host (dev route or Netlify). */
export async function handleAsk(body: unknown, apiKey?: string): Promise<SolvenzaReply> {
  const b = (body ?? {}) as { question?: unknown; history?: unknown; inspections?: unknown; today?: unknown; userName?: unknown };
  const question = typeof b.question === "string" ? b.question.trim().slice(0, 2000) : "";
  if (!question) return { text: "", items: [], error: "empty_question" };
  const inspections = Array.isArray(b.inspections) ? (b.inspections as Inspection[]).filter((i) => i && typeof i.id === "string").slice(0, 3000) : [];
  const history = Array.isArray(b.history)
    ? (b.history as SolvenzaTurn[]).filter((t) => t && (t.role === "user" || t.role === "assistant") && typeof t.text === "string")
        .map((t) => ({ role: t.role, text: t.text.slice(0, 4000) }))
    : [];
  const today = typeof b.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.today) ? b.today : new Date().toISOString().slice(0, 10);
  const userName = typeof b.userName === "string" ? b.userName.slice(0, 40) : undefined;
  try {
    return await askSolvenza({ history, question, inspections, today, userName, apiKey });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { text: "", items: [], error: "no_api_key" };
    if (err instanceof Anthropic.RateLimitError) return { text: "", items: [], error: "busy" };
    if (err instanceof Anthropic.APIError) return { text: "", items: [], error: `api_${err.status ?? "error"}` };
    return { text: "", items: [], error: "failed" };
  }
}

/* ============================================================
   Solvenza fills out an inspection
   --------------------------------------------------------------
   Photos (boxes, the paper sheet, labels, pallet tags, the
   thermometer) plus what the inspector typed or said. Claude reads
   them and returns the inspection fields in the template's own
   sizes, labels and defect names. The app shows it as a draft; the
   inspector applies it with one tap.
   ============================================================ */


const nullable = (s: Record<string, unknown>) => ({ anyOf: [s, { type: "null" }] });
const str = { type: "string", description: "Empty string when not given." };

function fillSchema(templateId: string) {
  const t = templateById(templateId);
  const labels = [...new Set([...t.labels, t.labels.join(" / ")])];
  return {
    type: "object",
    additionalProperties: false,
    required: ["summary", "unsure", "label", "date", "inspector", "temps", "tags", "boxes", "notes", "customer", "decision", "report_photo_indexes"],
    properties: {
      summary: { type: "string", description: "One or two plain sentences: what you read and filled in." },
      unsure: { type: "array", items: { type: "string" }, description: "Anything the inspector should double-check (hard-to-read numbers, guesses). Empty if nothing." },
      label: nullable({ type: "string", enum: labels }),
      date: { type: "string", description: "YYYY-MM-DD, or empty when not given." },
      inspector: str,
      temps: { type: "array", items: { type: "string" }, description: "Pulp/air temperature readings in °F, numbers only, up to 3." },
      tags: {
        type: "array",
        items: {
          type: "object", additionalProperties: false, required: ["code", "text"],
          properties: { code: { type: "string", description: "Pallet tag barcode number, digits as printed." }, text: { type: "string", description: "Product/size/qty text on the tag, or empty." } },
        },
      },
      boxes: {
        type: "array",
        description: "One entry per sampled box that the photos or note describe. Only new boxes, not ones already in the inspection.",
        items: {
          type: "object", additionalProperties: false,
          required: ["size", "label", "packer", "count", "weight", "uniformity", "color", "quiche", "defects", "photo_indexes"],
          properties: {
            size: { type: "string", enum: t.sizes.map((z) => z.code) },
            label: { type: "string", enum: t.labels },
            packer: str,
            count: nullable({ type: "integer" }),
            weight: nullable({ type: "number" }),
            uniformity: nullable({ type: "string", enum: ["E", "B", "R", "M"] }),
            color: nullable({ type: "string", enum: ["E", "B", "R", "M"] }),
            quiche: nullable({ type: "string", enum: ["L", "N", "C"] }),
            defects: {
              type: "array",
              items: {
                type: "object", additionalProperties: false, required: ["name", "count"],
                properties: { name: { type: "string", enum: t.defects }, count: { type: "integer" } },
              },
            },
            photo_indexes: { type: "array", items: { type: "integer" }, description: "Which photos (1-based) show this box." },
          },
        },
      },
      notes: str,
      customer: {
        type: "object", additionalProperties: false,
        required: ["grower_name", "grower_email", "name", "email", "lot", "po", "received_qty", "ordered_qty", "origin"],
        properties: {
          grower_name: { type: "string", description: "Grower / shipper whose product this is. Empty when not given." },
          grower_email: str,
          name: { type: "string", description: "HM's customer the product goes to. Empty when not given." },
          email: str, lot: str, po: str, received_qty: str, ordered_qty: str, origin: str,
        },
      },
      decision: nullable({ type: "string", enum: ["pass", "regrade", "hold", "reject"] }),
      report_photo_indexes: { type: "array", items: { type: "integer" }, description: "Photos (1-based) good for the customer report: pallet, labels, open box, thermometer." },
    },
  };
}

export type FillResult = {
  summary: string; unsure: string[];
  label: string | null; date: string; inspector: string; temps: string[];
  tags: { code: string; text: string }[];
  boxes: {
    size: string; label: string; packer: string; count: number | null; weight: number | null;
    uniformity: "E" | "B" | "R" | "M" | null; color: "E" | "B" | "R" | "M" | null; quiche: "L" | "N" | "C" | null;
    defects: { name: string; count: number }[]; photo_indexes: number[];
  }[];
  notes: string;
  customer: { grower_name: string; grower_email: string; name: string; email: string; lot: string; po: string; received_qty: string; ordered_qty: string; origin: string };
  decision: "pass" | "regrade" | "hold" | "reject" | null;
  report_photo_indexes: number[];
};

function fillSystem(templateId: string) {
  const t = templateById(templateId);
  const sizes = t.sizes.map((z) => `${z.code}${z.count ? ` (${z.count[0]}–${z.count[1]} pcs)` : ""}${z.fixedCount ? ` (${z.fixedCount} pcs)` : ""}`).join(", ");
  return `You are Solvenza, filling out a produce quality-control inspection for HM Distributors (Nogales, Arizona) from what the inspector gives you: photos and a typed or dictated note. Nogales is a border town: the note may be in Spanish, English or a mix, dictated at the dock, so expect speech-to-text mistakes. Everything you write (summary, notes, unsure) is in English, because it goes on English reports.

This inspection is ${t.name} (${t.sheetTitle}). Labels: ${t.labels.join(", ")}. Sizes: ${sizes}.
Defect columns, in HM's Spanish (with English): ${t.defects.map((d) => `${d} (${defectEn(d)})`).join("; ")}.
${t.quiche ? "This sheet records Quiche per box (L, N or C) instead of a piece count; the size is the count." : ""}
Ratings for uniformity and color: E Excellent, B Good, R Fair, M Poor.

How to read things:
- A photo of HM's paper sheet: transcribe every box row — size, label, packer number, count, weight, ratings and each defect count.
- Photos of produce in a box: count what you can see only when it is clearly countable; note visible defects by the matching column, and say in "unsure" that counts from a photo are estimates. Never invent a piece count you cannot see or were not told.
- Pallet tag / label photos: read the barcode number digits and the printed text.
- Thermometer photos: read the °F value.
- Who's who: the grower/shipper (productor, empacadora, shipper, "viene de…") is whose product HM received; the customer (cliente, "va para…", buyer) is who HM sells it to.
- The note: map what was said to the fields ("seis cicatrices" → Cicatriz 6, "packer diez" → packer 10, "XL" → the matching size).
- Map every defect to the closest column. If nothing fits, use "Otros defectos" when it exists and mention it in notes.
- Leave anything you were not given as null, an empty string or an empty list — that is normal, not a doubt.
- "unsure" is only for real doubts: a number you could not read clearly, a count estimated from a photo, a word you had to guess. At most four, short. Don't list fields that simply weren't given, and don't describe photos that added nothing.
- Use today's date only when the note or photos give no date.
- Write summary, notes and unsure in English.`;
}

export async function fillInspection(opts: {
  templateId: string; text: string; images: string[]; today: string; existingBoxes: number; apiKey?: string;
}): Promise<FillResult> {
  const client = new Anthropic(opts.apiKey ? { apiKey: opts.apiKey } : {});
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  opts.images.forEach((d, i) => {
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(d);
    if (!m) return;
    content.push({ type: "text", text: `Photo ${i + 1}:` });
    content.push({ type: "image", source: { type: "base64", media_type: m[1] as "image/jpeg", data: m[2] } });
  });
  content.push({
    type: "text",
    text: `Today is ${opts.today}. The inspection already has ${opts.existingBoxes} box(es) entered.\n\nInspector's note:\n${opts.text.trim() || "(no note — use the photos)"}`,
  });

  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: { type: "json_schema", schema: fillSchema(opts.templateId) } },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default" as unknown as Anthropic.Beta.BetaFallbackParam[],
    system: fillSystem(opts.templateId),
    messages: [{ role: "user", content }],
  });
  if (res.stop_reason === "refusal") throw new Error("refused");
  if (res.stop_reason === "max_tokens") throw new Error("too_long");
  const raw = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
  return JSON.parse(raw) as FillResult;
}

export async function handleFill(body: unknown, apiKey?: string): Promise<{ result?: FillResult; error?: string }> {
  const b = (body ?? {}) as { templateId?: unknown; text?: unknown; images?: unknown; today?: unknown; existingBoxes?: unknown };
  const templateId = typeof b.templateId === "string" && TEMPLATES.some((t) => t.id === b.templateId) ? b.templateId : "";
  if (!templateId) return { error: "bad_template" };
  const text = typeof b.text === "string" ? b.text.slice(0, 8000) : "";
  const images = Array.isArray(b.images) ? (b.images as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 8) : [];
  if (!text.trim() && !images.length) return { error: "empty" };
  const today = typeof b.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.today) ? b.today : new Date().toISOString().slice(0, 10);
  const existingBoxes = typeof b.existingBoxes === "number" ? b.existingBoxes : 0;
  try {
    return { result: await fillInspection({ templateId, text, images, today, existingBoxes, apiKey }) };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { error: "no_api_key" };
    if (err instanceof Anthropic.RateLimitError) return { error: "busy" };
    if (err instanceof Anthropic.APIError) { console.error("[solvenza fill]", err.status); return { error: `api_${err.status ?? "error"}` }; }
    console.error("[solvenza fill]", err);
    return { error: "failed" };
  }
}

/** One endpoint, two jobs: questions (default) and filling out an inspection. */
export async function handleSolvenza(body: unknown, apiKey?: string) {
  const mode = (body as { mode?: unknown } | null)?.mode;
  return mode === "fill" ? handleFill(body, apiKey) : handleAsk(body, apiKey);
}
