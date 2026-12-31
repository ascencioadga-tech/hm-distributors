/* ============================================================
   HM Distributors — Quality Control templates + seed
   --------------------------------------------------------------
   One template per paper "Bitácora de Control de Calidad":
   size codes, the count spec printed on the form, and the defect
   columns in the same order and wording the inspectors use.
   Grade = share of pieces in the box with no defect:
     (count − total defects) / count
   — the formula behind the typed Oct 19 Italian squash sheet.
   ============================================================ */

export type Rating = "E" | "B" | "R" | "M";
export type Quiche = "L" | "N" | "C";

export type SizeSpec = {
  code: string;
  /** Pieces per box allowed by the spec printed on the form. */
  count?: [number, number];
  /** Diameter / length spec, as printed (inches). */
  diameter?: string;
  length?: string;
  perPallet?: number;
  /** Eggplant: the size IS the count (24's = 24 pieces). */
  fixedCount?: number;
};

export type Template = {
  id: string;
  name: string;
  sheetTitle: string;
  /** Quote-sheet brand group: SPV & Paris, The Wolf, Mr. Produce. */
  brand: string;
  labels: string[];
  sizes: SizeSpec[];
  defects: string[];
  /** Eggplant sheet records Quiche (L/N/C) instead of a count. */
  quiche?: boolean;
  /**
   * Defect list drafted from standard produce defects, written in the same
   * Spanish terms as HM's sheets. No HM paper sheet seen yet — confirm with HM.
   */
  draft?: boolean;
  /** Tile photo for the product picker (public/produce/thumbs). */
  photo?: string;
};

/* Sizes and spec printed on The Wolf's paper sheets (Italiana, Gray). */
const SQUASH_SIZES: SizeSpec[] = [
  { code: "XFCY", count: [60, 75], diameter: "1-1/4 a 1-1/2", length: "4-1/4 a 5-1/4", perPallet: 88 },
  { code: "FCY", count: [45, 55], diameter: "1-1/2 a 1-3/4", length: "5-1/2 a 6", perPallet: 88 },
  { code: "MED", count: [30, 40], diameter: "1-1/2 a 2", length: "6 a 6-1/4", perPallet: 88 },
  { code: "LG", count: [30, 45], diameter: "2 a 2-1/4", length: "6-1/4 a 8-1/2", perPallet: 49 },
];

const SQUASH_DEFECTS = [
  "Cicatriz", "Deforme / chueco", "Picado / sumido", "Daño mecánico golpes", "Sucia", "Mosaico",
  "Amarilla", "Blanda y floja", "Magullado", "Quebradas", "Daño por gusano", "Otros defectos",
  "Tallo podrido", "Tallo con peluza", "Podrida",
];

/* The chile bola sheet (green bells), as printed: all 17, in the sheet's order. */
const BELL_DEFECTS = [
  "Cicatriz", "Deformes y picudos", "Tallo mojado", "Magullado", "Áreas picadas", "Quemada sol",
  "Choro / arrugas", "Daño gusano", "Daño mecánico", "Boleado / negro", "Coloreando",
  "Sucio x agua / fumagina", "Pudrición", "Tierno o pared delgada", "Quebrado", "Rajadura", "Bicolor",
];

/* Colored bells: the same sheet, with the color check turned around —
   a red/yellow/orange pepper fails for showing green, not for coloring. */
const COLOR_BELL_DEFECTS = [
  ...BELL_DEFECTS.map((d) => (d === "Coloreando" ? "Color incompleto / verde" : d)),
  "Virosis", "Plateado", // on the red / orange bell tabs of the QC workbook
];

/* The roma sheets (SPV, Paris, Mr. Produce tabs of HM's QC workbook), every
   column they use, in the sheet's order. */
const ROMA_DEFECTS = [
  "Cicatriz", "Piel rajada", "Deforme", "Bofo", "Rajadura", "Blando / flojo", "Áreas picadas", "Áreas sumidas",
  "Magullado", "Choro", "Daño gusano", "Daño mecánico", "Plateado", "Tablero", "Punteado dorado",
  "Quemada sol", "Sucio / pecas", "Pudrición", "Mancha café", "Color anormal", "Tamaño chico",
];

/* HM's EJOTES sheet (Nacho Flavor): the eight numbered defects, in its order.
   The paper is in English; the app shows Spanish and the report uses the
   paper's English words (DEFECT_EN). */
const BEAN_DEFECTS = [
  "Curvos", "Chuecos / ganchos", "Cicatriz", "Daño gusano", "Sobremaduro", "Tamaños mezclados", "Nido / moho", "Roya",
];

/* Chiles and tomatillo use the Ejotes sheet's eight defects (Alberto, 12/8)
   until HM has a sheet of their own. Old lists kept below, unused. */
/* Mr. Produce chiles share one list; the sheet title and sizes differ. */
const CHILE_DEFECTS = [
  "Cicatriz", "Quemada sol", "Daño mecánico", "Magullado", "Deforme / torcido", "Choro / arrugas",
  "Rajadura", "Coloreando (rojo)", "Daño por insecto", "Daño gusano", "Tallo dañado / sin tallo",
  "Blando", "Pudrición", "Sucio", "Otros defectos",
];

const TOMATILLO_DEFECTS = [
  "Cáscara rota / abierta", "Cáscara manchada / seca", "Pegajoso", "Cicatriz", "Rajadura",
  "Amarillo / sobremaduro", "Magullado", "Blando", "Daño por insecto", "Moho / pudrición",
  "Tamaño chico", "Sucio", "Otros defectos",
];

const SPV = ["SPV", "Paris"];
const WOLF = ["The Wolf"];
const MR = ["Mr. Produce"];
const sizes = (codes: string[]): SizeSpec[] => codes.map((code) => ({ code }));
const QUOTE_SQUASH = sizes(["X-Fancy", "Fancy", "Med", "W/B"]);
const BELL_COLOR_SIZES = sizes(["XLGE", "LGE", "MED", "SML"]);

/* Every product on the Daily Quote Sheet, in the quote sheet's order.
   The four with an HM paper sheet keep that sheet's sizes and columns;
   the rest use the quote sheet's sizes. */
const BASE_TEMPLATES: Template[] = [
  // ── SPV & Paris ──
  { id: "romas", name: "GH Romas", sheetTitle: "Tomate roma", brand: "SPV & Paris", labels: SPV,
    sizes: sizes(["XXLGE", "XLGE", "LGE", "MED", "SML"]), defects: ROMA_DEFECTS, draft: true },
  {
    id: "berenjena", name: "Eggplant", sheetTitle: "Berenjena", brand: "SPV & Paris",
    labels: SPV, quiche: true,
    sizes: [16, 18, 24, 32, 40].map((n) => ({ code: `${n}'s`, fixedCount: n })),
    defects: [
      "Cicatriz", "Deforme", "Bofa", "Golpe", "Mancha café", "Quemada sol", "Cáliz manchado", "Raspones",
      "Daño mecánico", "Floja", "Sin etiqueta", "Sucia (lodo)", "Pudrición", "Sazona", "Otros / tamaño chico",
    ],
  },
  { id: "chile", name: "Green Bells", sheetTitle: "Chile bola", brand: "SPV & Paris", labels: SPV,
    sizes: [{ code: "JUMBO" }, { code: "XL" }, { code: "LG" }, { code: "MD" }, { code: "SM" }, { code: "XSM" }],
    defects: BELL_DEFECTS },
  { id: "bell-red", name: "Red Bells", sheetTitle: "Chile bola rojo", brand: "SPV & Paris", labels: SPV,
    sizes: BELL_COLOR_SIZES, defects: COLOR_BELL_DEFECTS, draft: true },
  { id: "bell-yellow", name: "Yellow Bells", sheetTitle: "Chile bola amarillo", brand: "SPV & Paris", labels: SPV,
    sizes: BELL_COLOR_SIZES, defects: COLOR_BELL_DEFECTS, draft: true },
  { id: "bell-orange", name: "Orange Bells", sheetTitle: "Chile bola naranja", brand: "SPV & Paris", labels: SPV,
    sizes: BELL_COLOR_SIZES, defects: COLOR_BELL_DEFECTS, draft: true },

  // ── The Wolf ──
  { id: "ejote", name: "Green Beans", sheetTitle: "Ejotes", brand: "The Wolf", labels: [...WOLF, "Nacho Flavor"],
    sizes: QUOTE_SQUASH, defects: BEAN_DEFECTS },
  { id: "italiana", name: "Italian Squash", sheetTitle: "Italiana", brand: "The Wolf", labels: WOLF,
    sizes: SQUASH_SIZES, defects: SQUASH_DEFECTS },
  { id: "amarilla", name: "Yellow Squash", sheetTitle: "Calabaza amarilla", brand: "The Wolf", labels: WOLF,
    sizes: QUOTE_SQUASH, defects: SQUASH_DEFECTS, draft: true },
  { id: "gris", name: "Gray Squash", sheetTitle: "Gray", brand: "The Wolf", labels: WOLF,
    sizes: SQUASH_SIZES, defects: SQUASH_DEFECTS },

  // ── Mr. Produce ──
  { id: "jalapeno", name: "Jalapeño", sheetTitle: "Chile jalapeño", brand: "Mr. Produce", labels: MR,
    sizes: sizes(["XL"]), defects: BEAN_DEFECTS },
  { id: "anaheim", name: "Anaheim", sheetTitle: "Chile anaheim", brand: "Mr. Produce", labels: MR,
    sizes: sizes(["Standard"]), defects: BEAN_DEFECTS },
  { id: "poblano", name: "Poblano", sheetTitle: "Chile poblano", brand: "Mr. Produce", labels: MR,
    sizes: sizes(["Standard"]), defects: BEAN_DEFECTS },
  { id: "serrano", name: "Serrano", sheetTitle: "Chile serrano", brand: "Mr. Produce", labels: MR,
    sizes: sizes(["XL"]), defects: BEAN_DEFECTS },
  { id: "caribe", name: "Caribe", sheetTitle: "Chile caribe", brand: "Mr. Produce", labels: MR,
    sizes: sizes(["Standard"]), defects: BEAN_DEFECTS },
  { id: "tomatillo", name: "Tomatillo", sheetTitle: "Tomatillo", brand: "Mr. Produce", labels: MR,
    sizes: sizes(["Husk", "Peeled", "#2"]), defects: BEAN_DEFECTS },
];

/* Inspectors' full names for reports (sign-ins carry only a first name). */
const FULL_NAMES: Record<string, string> = { cesar: "Cesar Soto", cesars: "Cesar Soto" };
// The shared quality-control sign-in is Cesar's (Alberto, 12/9).
const isQcAccount = (k: string) => /^(quality[\s._-]*control|quality|qc|hmdist|qc team)$/.test(k);
export const inspectorName = (n: string | undefined | null) => {
  if (!n) return "";
  const k = n.trim().toLowerCase();
  return FULL_NAMES[k] ?? (isQcAccount(k) ? "Cesar Soto" : n);
};

/* Every product can flag size problems (Alberto, 12/9): too small, too big, mixed. */
const SIZE_DEFECTS = ["Tamaño chico", "Tamaño grande", "Tamaños mezclados"];
export const TEMPLATES: Template[] = BASE_TEMPLATES.map((t) => ({
  ...t, defects: [...t.defects, ...SIZE_DEFECTS.filter((d) => !t.defects.includes(d))],
}));

export const TEMPLATE_GROUPS = ["SPV & Paris", "The Wolf", "Mr. Produce"] as const;

const PHOTOS: Record<string, string> = { "romas": "roma-tomatoes", "berenjena": "eggplant", "chile": "green-bells", "bell-red": "red-bells", "bell-yellow": "yellow-bells", "bell-orange": "orange-bells", "ejote": "green-beans", "italiana": "italian-squash", "amarilla": "yellow-squash", "gris": "grey-squash", "jalapeno": "jalapeno", "anaheim": "anaheim", "poblano": "poblano", "serrano": "serrano", "caribe": "caribe", "tomatillo": "tomatillo" };
TEMPLATES.forEach((t) => { t.photo = `/produce/thumbs/${PHOTOS[t.id]}.jpg`; });

export const BRAND_LOGOS: Record<string, string> = {
  "SPV & Paris": "/brands/spv-paris.jpg",
  "The Wolf": "/brands/wolf.jpg",
  "Mr. Produce": "/brands/mr-produce.jpg",
};

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];

/* ---------- inspection model ---------- */

export type Box = {
  id: string;
  size: string;
  label: string;
  packer: string;
  uniformity: Rating;
  color: Rating;
  quiche?: Quiche;
  count: number | null;
  weight: number | null;
  defects: Record<string, number>;
  photos: string[];
  /** Photo(s) of the box's pallet tag. */
  tagPhotos?: string[];
  /** Photos taken for a specific defect (defect name → photo links). */
  defectPhotos?: Record<string, string[]>;
};

export type PalletTag = { code: string; text: string };

export type Decision = "" | "pass" | "regrade" | "hold" | "reject";

/** Who a report is for. Older sends without one went to the customer. */
export type Audience = "grower" | "customer";
/** Customer reports are switched off for now (Alberto, 12/1): reports go to the grower only.
 *  Set to true to bring back the Customer section, button and Solvenza option. */
export const CUSTOMER_REPORTS = true;

export const AUDIENCE_LABEL: Record<Audience, string> = { grower: "Grower / shipper", customer: "Customer" };

export type Inspection = {
  id: string;
  templateId: string;
  label: string;
  date: string; // YYYY-MM-DD ("" when the paper sheet had no date)
  temps: string[];
  inspector: string;
  tags: PalletTag[];
  boxes: Box[];
  notes: string;
  decision: Decision;
  status: "draft" | "done";
  /** Seeded from a paper sheet; the handwriting may need checking. */
  fromPaper?: string;
  createdAt: string;
  /** In the Trash since then (ISO). Deleting moves an inspection here for 30 days
   *  (Restore brings it back); after that it is erased for good. */
  deletedAt?: string;
  deletedBy?: string;

  /* ---- reports (all optional; older inspections have none) ----
     Two recipients: the grower / shipper whose product HM received
     (gets results by packer) and HM's customer (no packer detail). */
  growerName?: string;
  growerEmail?: string;
  /** Send to the Quality Control group (on unless unticked). */
  toGroup?: boolean;
  customerName?: string;
  customerEmail?: string;
  ccEmail?: string;
  lotNumber?: string;
  poNumber?: string;
  receivedQty?: string;
  orderedQty?: string;
  origin?: string;
  /** 1–5; null/undefined = use the score suggested by the grade. */
  score?: number | null;
  /** Comments came from "Write from the inspection": rewritten at Finish so they cover sizes added later. */
  commentsAuto?: boolean;
  reportComments?: string;
  /** Pallet, labels, open box, thermometer — the shots that lead the report. */
  loadPhotos?: string[];
  sent?: { to: string; at: string; id?: string; audience?: Audience }[];
};

/* ---------- report scoring ----------
   The customer report carries a 1–5 condition score, the way receivers'
   reports do (5 Excellent … 1 Very poor). The suggestion comes from the
   share of clean pieces; the inspector can override it. Thresholds are a
   starting point for HM to adjust. */
export const CONDITIONS: Record<number, { code: string; label: string }> = {
  5: { code: "EQ", label: "Excellent quality" },
  4: { code: "GQ", label: "Good quality" },
  3: { code: "FQ", label: "Fair quality" },
  2: { code: "PQ", label: "Poor quality" },
  1: { code: "VP", label: "Very poor quality" },
};
export const suggestedScore = (grade: number | null): number | null =>
  grade == null ? null : grade >= 0.9 ? 5 : grade >= 0.8 ? 4 : grade >= 0.65 ? 3 : grade >= 0.5 ? 2 : 1;

/* ---------- math ---------- */

export const boxCount = (t: Template, b: Box): number => {
  const fixed = t.sizes.find((s) => s.code === b.size)?.fixedCount;
  return fixed ?? (b.count ?? 0);
};
export const boxDefects = (b: Box) => Object.values(b.defects).reduce((a, n) => a + (n || 0), 0);
export const boxGrade = (t: Template, b: Box): number | null => {
  const c = boxCount(t, b);
  if (!c) return null;
  return Math.max(0, (c - boxDefects(b)) / c);
};
export const countOutOfSpec = (t: Template, b: Box): boolean => {
  const spec = t.sizes.find((s) => s.code === b.size)?.count;
  if (!spec || b.count == null) return false;
  return b.count < spec[0] || b.count > spec[1];
};

/** A box nobody has filled in yet (added, then left). */
export const isBlankBox = (b: Box) => !b.size && !b.packer && b.count == null && b.weight == null && !boxDefects(b)
  && !b.photos.length && !b.tagPhotos?.length && !Object.values(b.defectPhotos ?? {}).some((l) => l.length);

/** The sizes in an inspection, in the sheet's order (added sizes last). */
export const sizesOf = (t: Template, boxes: Box[]): string[] => {
  const order = t.sizes.map((s) => s.code);
  const rank = (c: string) => { const i = order.indexOf(c); return i < 0 ? order.length : i; };
  return [...new Set(boxes.map((b) => b.size).filter(Boolean))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
};

export type Summary = {
  pieces: number;
  defects: number;
  grade: number | null;
  bySize: { size: string; boxes: number; pieces: number; grade: number | null;
    /** That size's defects, worst first; pct = share of that size's pieces. */
    byDefect: { name: string; n: number; pct: number }[] }[];
  byDefect: { name: string; n: number; pct: number }[];
};

export function summarize(t: Template, boxes: Box[]): Summary {
  let pieces = 0, defects = 0;
  const sizeMap = new Map<string, { boxes: number; pieces: number; defects: number; defs: Map<string, number> }>();
  const defMap = new Map<string, number>();
  boxes.forEach((b) => {
    const c = boxCount(t, b), d = boxDefects(b);
    if (!c) return;
    pieces += c; defects += d;
    const s = sizeMap.get(b.size) ?? { boxes: 0, pieces: 0, defects: 0, defs: new Map<string, number>() };
    s.boxes++; s.pieces += c; s.defects += d; sizeMap.set(b.size, s);
    Object.entries(b.defects).forEach(([k, n]) => {
      if (!n) return;
      defMap.set(k, (defMap.get(k) ?? 0) + n);
      s.defs.set(k, (s.defs.get(k) ?? 0) + n);
    });
  });
  const order = t.sizes.map((s) => s.code);
  // sizes added in the app (not on the template) go after the template's own
  const rank = (code: string) => { const i = order.indexOf(code); return i < 0 ? order.length : i; };
  return {
    pieces, defects,
    grade: pieces ? Math.max(0, (pieces - defects) / pieces) : null,
    bySize: [...sizeMap.entries()]
      .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
      .map(([size, s]) => ({
        size, boxes: s.boxes, pieces: s.pieces, grade: s.pieces ? Math.max(0, (s.pieces - s.defects) / s.pieces) : null,
        byDefect: [...s.defs.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n, pct: s.pieces ? n / s.pieces : 0 })),
      })),
    byDefect: [...defMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, n]) => ({ name, n, pct: pieces ? n / pieces : 0 })),
  };
}

/* Customer-facing English for the inspectors' Spanish defect names.
   The app keeps the Spanish (what's on HM's sheets); the report and its
   comments go out in English. */
export const DEFECT_EN: Record<string, string> = {
  "Cicatriz": "Scarring", "Cicatriz / manchas": "Scarring / spots",
  "Deforme / chueco": "Misshapen / crooked", "Deforme": "Misshapen", "Deformes y picudos": "Misshapen / pointed",
  "Deforme / torcido": "Misshapen / twisted", "Torcido / deforme": "Crooked / misshapen",
  "Picado / sumido": "Pitting / sunken areas", "Áreas picadas": "Pitted areas", "Picado por tallo": "Stem punctures",
  "Daño mecánico golpes": "Mechanical damage", "Daño mecánico": "Mechanical damage", "Golpe": "Bruising (impact)",
  "Sucia": "Dirty", "Sucio": "Dirty", "Sucia (lodo)": "Dirty (mud)", "Sucio x agua / fumagina": "Water stains / sooty mold",
  "Sucio / materia extraña": "Dirt / foreign material",
  "Mosaico": "Mosaic virus", "Amarilla": "Yellowing", "Amarillo / sobremaduro": "Yellow / overripe",
  "Blanda y floja": "Soft / flabby", "Blando": "Soft", "Floja": "Soft / loose", "Blanda / sobremadura": "Soft / overripe",
  "Magullado": "Bruising", "Quebradas": "Broken", "Quebrado": "Broken",
  "Daño por gusano": "Worm damage", "Daño gusano": "Worm damage", "Daño por insecto": "Insect damage",
  "Otros defectos": "Other defects", "Otros / tamaño chico": "Other / undersize", "Tamaño chico": "Too small", "Tamaño grande": "Too big",
  "Tallo podrido": "Stem rot", "Tallo con peluza": "Mold on stem", "Tallo mojado": "Wet stem",
  "Tallo dañado / sin tallo": "Damaged / missing stem", "Con tallo": "Stems attached",
  "Podrida": "Decay", "Pudrición": "Decay", "Moho / pudrición": "Mold / decay",
  "Quemada sol": "Sunburn", "Choro / arrugas": "Wrinkling / shrivel", "Boleado / negro": "Shoe polish",
  "Coloreando": "Turning color", "Coloreando (rojo)": "Turning red", "Color incompleto / verde": "Incomplete color / green",
  "Plateado": "Silvering", "Tierno o pared delgada": "Tender / thin wall", "Rajadura": "Cracking", "Bicolor": "Bi color",
  "Bofa": "Pithy / spongy", "Mancha café": "Brown spots", "Cáliz manchado": "Stained calyx", "Raspones": "Scrapes",
  "Sin etiqueta": "Missing label", "Sazona": "Overmature",
  "Cara de gato": "Catface", "Hombro verde / amarillo": "Green / yellow shoulder", "Color disparejo": "Uneven color",
  "Roya": "Rust", "Flácido / marchito": "Limp / wilted", "Sobremaduro / fibroso": "Overmature / fibrous",
  "Quemado por frío": "Chilling injury",
  "Piel rajada": "Skin checks", "Bofo": "Puffy / hollow", "Blando / flojo": "Soft",
  "Áreas sumidas": "Sunken areas", "Choro": "Shrivel", "Tablero": "Checkerboard", "Punteado dorado": "Gold fleck",
  "Sucio / pecas": "Dirty / specks", "Color anormal": "Abnormal color", "Virosis": "Virus",
  "Curvos": "Curves", "Chuecos / ganchos": "Crooks", "Sobremaduro": "Over mature", "Tamaños mezclados": "Mixed sizes",
  "Nido / moho": "Nesting (mold)",
  "Cáscara rota / abierta": "Torn / open husk", "Cáscara manchada / seca": "Stained / dry husk", "Pegajoso": "Sticky",
};
/* The roma sheet had scarring and skin checks as one defect; they are two
   (Alberto, 12/28). What was recorded under the joint name was scarring, so
   inspections saved before the split are read as "Cicatriz". */
const JOINT = "Cicatriz / piel rajada";
export function splitScarring(ins: Inspection): Inspection {
  if (!ins.boxes?.some((b) => JOINT in (b.defects ?? {}) || JOINT in (b.defectPhotos ?? {}))) return ins;
  return {
    ...ins,
    reportComments: ins.reportComments?.replaceAll("Scarring / skin checks", "Scarring"),
    boxes: ins.boxes.map((b) => {
      const { [JOINT]: n, ...defects } = b.defects ?? {};
      const { [JOINT]: pics, ...defectPhotos } = b.defectPhotos ?? {};
      return {
        ...b,
        defects: n ? { ...defects, Cicatriz: (defects.Cicatriz ?? 0) + n } : defects,
        ...(b.defectPhotos ? { defectPhotos: pics ? { ...defectPhotos, Cicatriz: [...(defectPhotos.Cicatriz ?? []), ...pics] } : defectPhotos } : {}),
      };
    }),
  };
}

export const defectEn = (name: string) => DEFECT_EN[name] ?? name;
/* What the inspectors see in the app: HM's Spanish names, with the two the
   team says in English/their own way (Alberto, 12/9). */
const DEFECT_ES: Record<string, string> = { "Boleado / negro": "Shoe polish", "Bicolor": "Bi color" };
export const defectEs = (name: string) => DEFECT_ES[name] ?? name;

/* Plain-language comments for the customer, written from the inspection —
   the same kind of line a receiver's report carries ("Count 44–60 · Scarred
   pieces 23% · …"). The inspector can edit it before sending. */
export function autoComments(t: Template, ins: Inspection): string {
  const s = summarize(t, ins.boxes);
  const counts = ins.boxes.map((b) => boxCount(t, b)).filter((c) => c > 0);
  const parts: string[] = [];
  if (counts.length) {
    const lo = Math.min(...counts), hi = Math.max(...counts);
    parts.push(`Count ${lo === hi ? lo : `${lo}–${hi}`} per box`);
  }
  s.byDefect.slice(0, 5).forEach((d) => parts.push(`${defectEn(d.name)} ${Math.max(1, Math.round(d.pct * 100))}% of pieces`));
  if (!s.byDefect.length && s.pieces) parts.push("No defects found in the sample");
  const temps = ins.temps.filter((x) => x.trim());
  if (temps.length) parts.push(`Temp ${temps.join(" / ")} °F`);
  if (ins.boxes.length) parts.push(`${ins.boxes.length} box${ins.boxes.length === 1 ? "" : "es"} sampled, ${s.pieces} pieces checked`);
  return parts.join(" · ");
}

/* The Quality Control group: who Cesar's reports go to every time.
   Addresses from Alberto (12/9). */
export const QC_GROUP: { name: string; email: string }[] = [
  { name: "Arturo Paredes", email: "arturopp@agparedes.com.mx" },
  { name: "Charly Castro", email: "charly.castro@agparedes.com.mx" },
  { name: "Guillermo Beltrán", email: "guillermoba@agparedes.com.mx" },
  { name: "Carlos Monzón", email: "carlosmm@agparedes.com.mx" },
  { name: "Calidad Culiacán", email: "calidad.culiacan@agparedes.com.mx" },
  { name: "Joey", email: "joeyb@hmdistinc.com" },
  { name: "Jorge", email: "jorgeo@hmdistinc.com" },
];
/** Everyone a report goes to: the group (if ticked) + any other emails typed. */
export const reportRecipients = (ins: { toGroup?: boolean; growerEmail?: string }) => {
  const group = ins.toGroup === false ? [] : QC_GROUP.map((p) => p.email);
  const extra = (ins.growerEmail ?? "").split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean);
  return [...new Set([...group, ...extra])].join(", ");
};
