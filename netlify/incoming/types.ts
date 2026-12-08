/* ============================================================
   Incoming manifests — shared types (browser + local server)
   ------------------------------------------------------------
   A grower's shipping manifest arrives by email or through the
   grower upload link. Its files stay attached to the record; the
   contents are read once (TXT exactly, PDF by Claude), René checks
   and approves, and Bert is told.
   ============================================================ */

export type Role = "rene" | "bert";
/** Who a notice is for: HM staff, the warehouse/QC team, or the grower. */
export type NoticeTo = Role | "warehouse" | "grower";

export type ManifestStatus = "reading" | "review" | "approved" | "rejected" | "failed";

export interface AttachedFile {
  name: string;        // stored file name (safe)
  original: string;    // name as sent
  type: string;        // mime type
  size: number;
}

/** Product totals for one load: one row per product / label / size. */
export interface ManifestLine {
  product: string;     // e.g. "Chile Bell", "Chile Jalapeño 2da"
  pack: string;        // e.g. "1 1/9", "1 Bushel"
  size: string;        // e.g. "MED", "XL", "24's"
  label: string;       // e.g. "SPV", "Mr. Produce"
  boxes: number;
  pallets: number | null;
  lbs: number | null;
}

/** One pallet, when the document lists them (TXT always; some PDFs). */
export interface ManifestPallet {
  tag: string;         // pallet tag number — the same one QC scans
  code: string;        // grower / FSC item code when given
  product: string;
  pack: string;
  size: string;
  label: string;
  boxes: number;
  lbs: number | null;
  field: string;       // field / ranch / lot
  packDate: string;    // YYYY-MM-DD or ""
  lot?: string;        // set when the manifest names no field: the truck is the lot ("Camión HM0003")
}

/** One truck. A TXT file can carry several. */
export interface ManifestLoad {
  manifestNo: string;
  po: string;
  shipDate: string;    // YYYY-MM-DD or ""
  shipTime: string;    // HH:MM or ""
  carrier: string;
  driver: string;
  driverPhone: string;
  license: string;
  trailer: string;     // trailer / caja number
  trailerPlates: string;
  tractorPlates: string;
  seal: string;
  scac: string;
  brokerUS: string;
  agentMX: string;
  lines: ManifestLine[];
  pallets: ManifestPallet[];
  totalBoxes: number;
  totalPallets: number;
  totalLbs: number | null;
  receipt?: Receipt;   // the warehouse / QC team receiving this truck
  sold?: LoadSale[];   // what Bert's team sold from this truck's pallets (no customer: the grower sees this)
}

/** One pick from one pallet of a truck for one sale. The customer stays on the Sale. */
export interface LoadSale { saleId: string; saleNo: number; at: string; tag: string; product: string; size: string; label: string; boxes: number; price: number }

/* ---------- receiving (Warehouse app, QC team on the iPad) ---------- */

export type PalletState = "ok" | "short" | "damaged" | "missing";
export interface PalletCheck { state: PalletState; boxes: number; note: string; at: string; by: string }

/** One inspection per lot (field + pack date) on the truck. */
export interface LotInspection {
  lot: string;          // "Fraga 8 · 2026-12-04"
  field: string;
  packDate: string;
  score: number;        // 0–100
  grade: "good" | "fair" | "poor";
  pulpTemp: string;     // °F as typed
  defects: string[];
  notes: string;
  at: string;
  by: string;
}

export interface Receipt {
  status: "receiving" | "received";
  startedAt: string;
  startedBy: string;
  seal: string;
  reeferTemp: string;   // °F as read on the reefer
  plateOk: boolean | null;
  checks: Record<string, PalletCheck>;   // by pallet tag
  inspections: LotInspection[];
  receivedAt?: string;
  receivedBy?: string;
  signature?: string;   // data URL of the finger signature
}

export interface HistoryEntry { at: string; who: string; what: string }

export interface Manifest {
  id: string;
  createdAt: string;
  source: "email" | "upload";
  from: string;                // sender email or name typed on the upload link
  subject: string;
  message: string;             // email body or note from the upload link
  grower: string;
  growerId?: string;           // the grower's profile, when it came from their account or address
  status: ManifestStatus;
  files: AttachedFile[];
  loads: ManifestLoad[];
  method: "txt" | "ai" | "";   // how it was read
  readNote: string;            // what was read, in a sentence
  warnings: string[];          // things René should double-check
  error?: string;
  confirmation?: { to: string; subject: string; text: string; at: string; sent: boolean; note: string };
  approvedBy?: string;
  approvedAt?: string;
  arrivedAt?: string;          // Bert/warehouse marked the truck(s) arrived → on hand
  arrivedBy?: string;
  history: HistoryEntry[];
}

/** The email that goes with a notice (René: new manifest; Bert: incoming update). */
export interface StaffEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  at: string;
  sent: boolean;
  note: string;   // "Sent", "Ready — not sent on this computer", or why it failed
}

/** Who can ask Solvenza: René, Bert, the warehouse / QC team, or a grower. */
export type Asker = "rene" | "bert" | "warehouse" | "grower";

/** Something Solvenza prepared that only happens when the person presses Approve. */
export interface Draft {
  id: string;
  owner: Asker;
  growerId?: string;             // a grower's drafts are theirs alone
  kind: "approve_manifest" | "set_aside_manifest" | "send_note";
  manifestId: string;
  title: string;                 // "Approve Agrícola SPV's manifest"
  app: string;                   // where it happens: "Manifests", "Notices"
  lines: string[];               // "Label: value" facts, as it will be done
  reason?: string;               // set aside: why
  to?: NoticeTo;                 // send_note: to whom
  message?: string;              // send_note: what
  status: "waiting" | "done" | "set_aside" | "failed";
  result?: string;               // what happened, in a line
  at: string;
  decidedAt?: string;
}

export interface Notice {
  id: string;
  to: NoticeTo;
  manifestId: string;
  title: string;
  body: string;
  at: string;
  read: boolean;
  email?: StaffEmail;
}

export const ROLE_NAME: Record<Role, string> = { rene: "René", bert: "Bert" };
export const ROLE_EMAIL: Record<Role, string> = { rene: "renem@hmdistinc.com", bert: "bertm@hmdistinc.com" };

export function totals(m: Pick<Manifest, "loads">) {
  return m.loads.reduce(
    (a, l) => ({ boxes: a.boxes + (l.totalBoxes || 0), pallets: a.pallets + (l.totalPallets || 0), trucks: a.trucks + 1 }),
    { boxes: 0, pallets: 0, trucks: 0 },
  );
}

/** Product totals across every load of a manifest (for summaries and notices). */
export function productTotals(m: Pick<Manifest, "loads">) {
  const map = new Map<string, ManifestLine>();
  for (const l of m.loads) for (const r of l.lines) {
    const k = [r.product, r.pack, r.size, r.label].join("|").toLowerCase();
    const cur = map.get(k);
    if (cur) { cur.boxes += r.boxes; cur.pallets = (cur.pallets ?? 0) + (r.pallets ?? 0); cur.lbs = cur.lbs == null && r.lbs == null ? null : (cur.lbs ?? 0) + (r.lbs ?? 0); }
    else map.set(k, { ...r });
  }
  return [...map.values()].sort((a, b) => b.boxes - a.boxes);
}

const SIZE_ORDER = ["jbo", "jumbo", "xxl", "xxlge", "exl", "xl", "xlge", "lar", "lge", "large", "l", "med", "medium", "m", "sml", "small", "s", "xsml", "fancy", "x-fancy"];
function sizeRank(s: string) { const i = SIZE_ORDER.indexOf(s.toLowerCase()); if (i >= 0) return i; const n = parseInt(s, 10); return Number.isFinite(n) ? 100 + n : 500; }

/** Recompute a load's lines + totals from its pallets (used when pallets are the source). */
export function linesFromPallets(pallets: ManifestPallet[]): ManifestLine[] {
  const map = new Map<string, ManifestLine>();
  for (const p of pallets) {
    const k = [p.product, p.pack, p.size, p.label].join("|");
    const cur = map.get(k);
    if (cur) { cur.boxes += p.boxes; cur.pallets = (cur.pallets ?? 0) + 1; cur.lbs = p.lbs == null ? cur.lbs : (cur.lbs ?? 0) + p.lbs; }
    else map.set(k, { product: p.product, pack: p.pack, size: p.size, label: p.label, boxes: p.boxes, pallets: 1, lbs: p.lbs });
  }
  return [...map.values()].sort((a, b) => a.product.localeCompare(b.product) || sizeRank(a.size) - sizeRank(b.size) || a.size.localeCompare(b.size) || a.label.localeCompare(b.label));
}

/** A manifest that only lists product lines (most PDFs and photos): one pallet per pallet the line counts,
 *  boxes split evenly, so the dock can scan or approve it and its boxes reach On Hand.
 *  Tags are made up from the truck number (L<truck>-01…); the field is unknown, the pack date is the ship day. */
export function palletsFromLines(l: ManifestLoad): ManifestPallet[] {
  const out: ManifestPallet[] = [];
  const base = (l.manifestNo || "T").replace(/[^A-Za-z0-9]/g, "");
  for (const x of l.lines) {
    const n = Math.max(1, x.pallets ?? 1);
    const each = Math.floor(x.boxes / n), extra = x.boxes - each * n;
    for (let k = 0; k < n; k++) {
      out.push({ tag: `L${base}-${String(out.length + 1).padStart(2, "0")}`, code: "", product: x.product, pack: x.pack, size: x.size, label: x.label,
        boxes: each + (k < extra ? 1 : 0), lbs: x.lbs == null ? null : Math.round(x.lbs / n), field: "", packDate: l.shipDate || "" });
    }
  }
  return out;
}

/* ---------- one spelling per product, size and label ---------- */

const squash = (v: string) => v.replace(/[\u2019\u00b4`]/g, "'").replace(/\s+/g, " ").trim();
const keyOfSpelling = (v: string) => squash(v).toLowerCase();
/** A size HM hasn't seen yet: capitals, except counts like 24's. */
const sizeForm = (v: string) => squash(v).toUpperCase().replace(/(\d)'S\b/g, "$1's");

/** The spellings HM already uses, so a PDF's "24'S" or "Paris" lands on the TXT's "24's" and "PARIS".
 *  TXT readings come first: they are exact. Matching ignores capitals and extra spaces. */
export function spellingBook(manifests: Manifest[], skip?: string) {
  const book = { product: new Map<string, string>(), size: new Map<string, string>(), label: new Map<string, string>() };
  const learn = (x: { product: string; size: string; label: string }) => {
    for (const f of ["product", "size", "label"] as const) { const k = keyOfSpelling(x[f] ?? ""); if (k && !book[f].has(k)) book[f].set(k, f === "size" ? sizeForm(x[f]) : squash(x[f])); }
  };
  const ordered = [...manifests.filter((m) => m.method === "txt"), ...manifests.filter((m) => m.method !== "txt")];
  for (const m of ordered) if (m.id !== skip) for (const l of m.loads) { l.pallets.forEach(learn); l.lines.forEach(learn); }
  return book;
}

/** Put a manifest's products, sizes and labels in HM's spelling; lines that become the same are merged. */
export function normalizeSpelling(m: Manifest, book: ReturnType<typeof spellingBook>) {
  const fix = <T extends { product: string; size: string; label: string }>(x: T) => {
    x.product = book.product.get(keyOfSpelling(x.product)) ?? squash(x.product);
    x.size = book.size.get(keyOfSpelling(x.size)) ?? sizeForm(x.size);
    x.label = book.label.get(keyOfSpelling(x.label)) ?? squash(x.label);
    return x;
  };
  for (const l of m.loads) {
    l.pallets.forEach(fix);
    for (const s of l.sold ?? []) fix(s);
    const merged = new Map<string, ManifestLine>();
    for (const x of l.lines.map(fix)) {
      const k = [x.product, x.pack, x.size, x.label].join("|"), cur = merged.get(k);
      if (!cur) { merged.set(k, { ...x }); continue; }
      cur.boxes += x.boxes;
      cur.pallets = cur.pallets == null && x.pallets == null ? null : (cur.pallets ?? 0) + (x.pallets ?? 0);
      cur.lbs = cur.lbs == null && x.lbs == null ? null : (cur.lbs ?? 0) + (x.lbs ?? 0);
    }
    l.lines = [...merged.values()];
  }
  return m;
}

export function fmtDate(d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d || "—";
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/* ---------- growers with a profile (local demo) ---------- */

export interface GrowerProfile { id: string; name: string; contact: string; emails: string[]; username: string }
export const GROWERS: GrowerProfile[] = [
  // The TXT file only says "SPV": the full company name is a placeholder until HM confirms it.
  { id: "spv", name: "Agrícola SPV", contact: "Embarques SPV", emails: ["embarques@agricolaspv.mx"], username: "spv" },
];
export const growerById = (id?: string) => GROWERS.find((g) => g.id === id);

/* ---------- receiving helpers ---------- */

export const lotKey = (p: Pick<ManifestPallet, "field" | "packDate" | "lot">) => p.lot || `${p.field || "Sin campo"} · ${p.packDate || "sin fecha"}`;

/** One uniform record for every manifest, however much it says:
 *  - totals only (most PDFs, photos): pallets are made from each line's pallet count;
 *  - no pack date: the ship date stands in;
 *  - no field: the truck itself is the lot.
 *  So every truck has pallets and every pallet has a lot. Richer files (SPV's TXT) keep their detail. */
export function completeLoads(m: Manifest) {
  for (const l of m.loads) {
    // pallets made from the lines follow the lines until the truck is being received
    const madeHere = l.pallets.every((p) => /^L[A-Za-z0-9]*-\d+$/.test(p.tag) && !p.code);
    if (l.lines.length && madeHere && (!l.pallets.length || !l.receipt)) l.pallets = palletsFromLines(l);
    const truckLot = `Camión ${l.manifestNo || "s/n"}`;
    for (const p of l.pallets) {
      if (!p.packDate && l.shipDate) p.packDate = l.shipDate;
      if (!p.field?.trim()) p.lot = truckLot; else delete p.lot;
    }
  }
  return m;
}

/** Lots on a truck (field + pack date), biggest first. */
export function lotsOf(l: ManifestLoad) {
  const map = new Map<string, { lot: string; field: string; packDate: string; byTruck: boolean; pallets: number; boxes: number }>();
  for (const p of l.pallets) {
    const k = lotKey(p);
    const cur = map.get(k);
    if (cur) { cur.pallets++; cur.boxes += p.boxes; }
    else map.set(k, { lot: k, field: p.lot || p.field, packDate: p.packDate, byTruck: !!p.lot, pallets: 1, boxes: p.boxes });
  }
  return [...map.values()].sort((a, b) => b.boxes - a.boxes);
}

/** What the QC team counted so far on a truck (checked pallets only). */
export function receivedOf(l: ManifestLoad) {
  const r = l.receipt;
  let boxes = 0, short = 0, damaged = 0, missing = 0, checked = 0;
  for (const p of l.pallets) {
    const c = r?.checks[p.tag];
    if (!c) continue;
    checked++;
    boxes += c.boxes;
    if (c.state === "short") short += p.boxes - c.boxes;
    if (c.state === "damaged") damaged++;
    if (c.state === "missing") missing++;
  }
  const scores = r?.inspections.map((i) => i.score) ?? [];
  const score = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  return { boxes, short, damaged, missing, checked, score };
}

export type LoadStage = "review" | "approved" | "receiving" | "received" | "other";
export function stageOf(m: Manifest, l: ManifestLoad): LoadStage {
  if (l.receipt?.status === "received") return "received";
  if (l.receipt?.status === "receiving") return "receiving";
  if (m.status === "approved") return "approved";
  if (m.status === "review" || m.status === "reading") return "review";
  return "other";
}

/* ---------- sales (Bert's Sales Desk) ---------- */

export interface SalePick { manifestId: string; load: number; tag: string; boxes: number }
export interface SaleLine { product: string; pack: string; size: string; label: string; boxes: number; price: number; picks: SalePick[] }
export type SaleStatus = "open" | "shipped" | "invoiced";
export interface Sale {
  id: string;
  no: number;
  at: string;
  by: string;          // who logged it
  rep: string;         // salesperson
  customer: string;
  shipDate: string;    // YYYY-MM-DD
  po: string;
  terms: string;
  notes: string;
  lines: SaleLine[];
  total: number;
  status: SaleStatus;
}

export const skuKey = (p: { product: string; size: string; label: string }) => `${p.product}|${p.size}|${p.label}`;
export const daysSince = (iso?: string) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)) : 0);

/** One received pallet with what is still on hand after sales. */
export interface StockPallet {
  manifestId: string; load: number; grower: string; truck: string; tag: string;
  product: string; pack: string; size: string; label: string; field: string; packDate: string;
  received: number; sold: number; boxes: number; receivedAt: string; days: number; score: number | null;
}

/** Every pallet on hand across received trucks, oldest first (the order sales should take them). */
export function stockPallets(manifests: Manifest[]): StockPallet[] {
  const out: StockPallet[] = [];
  for (const m of manifests) {
    if (m.status !== "approved") continue;
    m.loads.forEach((l, i) => {
      const rec = l.receipt;
      if (rec?.status !== "received") return;
      const soldBy = new Map<string, number>();
      for (const s of l.sold ?? []) soldBy.set(s.tag, (soldBy.get(s.tag) ?? 0) + s.boxes);
      for (const p of l.pallets) {
        const c = rec.checks[p.tag];
        if (!c || !c.boxes) continue;
        const sold = soldBy.get(p.tag) ?? 0;
        const ins = rec.inspections.find((x) => x.lot === lotKey(p));
        out.push({ manifestId: m.id, load: i, grower: m.grower, truck: l.manifestNo || String(i + 1), tag: p.tag, product: p.product, pack: p.pack, size: p.size, label: p.label, field: p.field, packDate: p.packDate,
          received: c.boxes, sold, boxes: Math.max(0, c.boxes - sold), receivedAt: rec.receivedAt ?? "", days: daysSince(rec.receivedAt), score: ins ? ins.score : null });
      }
    });
  }
  return out.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.packDate.localeCompare(b.packDate) || a.tag.localeCompare(b.tag));
}

/** What a truck has sold so far: boxes, dollars and the average price (for the grower). */
export function soldOf(l: ManifestLoad) {
  const xs = l.sold ?? [];
  const boxes = xs.reduce((a, x) => a + x.boxes, 0), amount = xs.reduce((a, x) => a + x.boxes * x.price, 0);
  return { boxes, amount, avg: boxes ? amount / boxes : 0, count: new Set(xs.map((x) => x.saleId)).size };
}

/* ---------- lots (field + pack date): the unit growers are settled on ---------- */

/** HM's commission on consigned produce. PLACEHOLDER (10%) until HM confirms its terms. */
export const HM_COMMISSION = 0.10;

/** How HM deals with a grower. Consignment: HM sells, keeps its commission, pays the grower the rest.
 *  Purchase: HM bought at an agreed price (a P.O.) and pays that price for every box received. */
export type Deal = "consignment" | "purchase";
export interface GrowerTerms { grower: string; deal: Deal }
export const dealOf = (terms: GrowerTerms[] | undefined, grower: string): Deal => terms?.find((t) => t.grower === grower)?.deal ?? "consignment";
/** product · size · label, the key a purchase price is agreed on */
export const priceKey = (p: { product: string; size: string; label: string }) => `${p.product}|${p.size}|${p.label}`;

/** A lot René has settled with the grower. */
export interface LotSettlement { key: string; grower: string; growerId?: string; at: string; by: string; boxes: number; amount: number; commission: number; net: number;
  deal?: Deal; prices?: Record<string, number> }

export type LotStatus = "review" | "transit" | "receiving" | "selling" | "sold" | "settled";

export interface GrowerLot {
  key: string; grower: string; growerId?: string; field: string; packDate: string;
  /** what to call it: the field, or the truck when the manifest named no field */
  name: string; byTruck: boolean; deal: Deal;
  products: { product: string; size: string; label: string; boxes: number; received: number }[];
  trucks: { manifestId: string; load: number; no: string; stage: LoadStage; boxes: number }[];
  pallets: number; shipped: number; received: number; issues: number; score: number | null;
  sold: number; amount: number; avg: number; onHand: number; commission: number; net: number;
  sales: (LoadSale & { truck: string })[];
  status: LotStatus; settled?: LotSettlement; lastAt: string;
}

export const lotId = (grower: string, p: Pick<ManifestPallet, "field" | "packDate" | "lot">) => `${grower}|${lotKey(p)}`;

/** Every lot across the trucks on file: what was shipped, received, inspected, sold and owed. */
export function growerLots(manifests: Manifest[], settlements: LotSettlement[] = [], terms: GrowerTerms[] = []): GrowerLot[] {
  const map = new Map<string, GrowerLot>();
  const scores = new Map<string, number[]>();
  for (const m of manifests) {
    if (m.status !== "approved" && m.status !== "review") continue;
    m.loads.forEach((l, i) => {
      const rec = l.receipt, stage = stageOf(m, l), no = l.manifestNo || String(i + 1);
      const soldBy = new Map<string, LoadSale[]>();
      for (const s of l.sold ?? []) soldBy.set(s.tag, [...(soldBy.get(s.tag) ?? []), s]);
      for (const p of l.pallets) {
        const key = lotId(m.grower, p);
        let g = map.get(key);
        if (!g) {
          g = { key, grower: m.grower, growerId: m.growerId, field: p.lot ? "" : p.field, packDate: p.packDate, name: p.lot || p.field, byTruck: !!p.lot, deal: dealOf(terms, m.grower), products: [], trucks: [], pallets: 0, shipped: 0, received: 0, issues: 0, score: null,
            sold: 0, amount: 0, avg: 0, onHand: 0, commission: 0, net: 0, sales: [], status: "transit", lastAt: m.createdAt };
          map.set(key, g);
        }
        g.pallets++; g.shipped += p.boxes;
        if (m.createdAt > g.lastAt) g.lastAt = m.createdAt;
        let pr = g.products.find((x) => x.product === p.product && x.size === p.size && x.label === p.label);
        if (pr) pr.boxes += p.boxes; else { pr = { product: p.product, size: p.size, label: p.label, boxes: p.boxes, received: 0 }; g.products.push(pr); }
        let t = g.trucks.find((x) => x.manifestId === m.id && x.load === i);
        if (!t) { t = { manifestId: m.id, load: i, no, stage, boxes: 0 }; g.trucks.push(t); }
        t.boxes += p.boxes;
        const c = rec?.checks[p.tag];
        if (c) { g.received += c.boxes; pr.received += c.boxes; if (c.state !== "ok") g.issues++; }
        for (const s of soldBy.get(p.tag) ?? []) { g.sales.push({ ...s, truck: no }); g.sold += s.boxes; g.amount += s.boxes * s.price; }
      }
      // the QC score for this lot on this truck
      for (const ins of rec?.inspections ?? []) {
        const g = map.get(`${m.grower}|${ins.lot}`);
        if (g) scores.set(g.key, [...(scores.get(g.key) ?? []), ins.score]);
      }
    });
  }
  const done = new Map(settlements.map((s) => [s.key, s]));
  for (const g of map.values()) {
    const sc = scores.get(g.key);
    g.score = sc?.length ? Math.round(sc.reduce((x, y) => x + y, 0) / sc.length) : null;
    g.avg = g.sold ? g.amount / g.sold : 0;
    g.onHand = Math.max(0, g.received - g.sold);
    // a purchase has no commission; what HM owes is set by the agreed prices when René settles
    g.commission = g.deal === "purchase" ? 0 : Math.round(g.amount * HM_COMMISSION * 100) / 100;
    g.net = g.deal === "purchase" ? 0 : Math.round((g.amount - g.commission) * 100) / 100;
    g.sales.sort((a, b) => b.at.localeCompare(a.at));
    g.products.sort((a, b) => b.boxes - a.boxes);
    g.trucks.sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }));
    const st = g.trucks.map((t) => t.stage);
    const allIn = st.every((s) => s === "received");
    g.settled = done.get(g.key);
    if (g.settled?.deal === "purchase") g.net = g.settled.net;
    // a purchase is ready to settle once received; a consignment once sold
    g.status = g.settled ? "settled"
      : st.every((s) => s === "review") ? "review"
      : allIn && g.received > 0 && (g.deal === "purchase" || g.onHand === 0) ? "sold"
      : allIn ? "selling"
      : st.some((s) => s === "receiving" || s === "received") ? "receiving" : "transit";
  }
  return [...map.values()].sort((a, b) => b.packDate.localeCompare(a.packDate) || b.shipped - a.shipped);
}
