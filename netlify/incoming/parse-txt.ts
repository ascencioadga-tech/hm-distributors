/* ============================================================
   Grower manifest TXT (the file the big grower uploads to
   Fresh Software Concepts) — read exactly, no AI.

   HD|001|001|SPV-35|12/06/26|08:27|45|C|000032|387-WS-6|001|PACIFIC BROKERAGE|002|MAYER MARTINEZ|044119|003|113|FPNK|73-AY-7F|SIN0106162
     3 trailer · 4 date · 5 time · 8 manifest · 9 trailer plates · 11 US broker
     13 MX agent · 14 folio · 17 SCAC · 18 tractor plates · 19 license
   01|054559|110304|CHILE BELL 1 1/9 MED|01|SPV|56|1248|L|1|003.00||F|0|F R A G A  8|12/04/26
     1 pallet tag · 2 item code · 3 description · 5 label · 6 boxes · 7 lbs
     14 field · 15 pack date
   ============================================================ */

import type { ManifestLoad, ManifestPallet } from "./types";
import { linesFromPallets } from "./types";

const PACKS = /\s+(1\s+1\/9|1\s+1\/9\s+BU|1\s+BUSHEL|1\/2\s+BUSHEL|\d+\s*LBS?|\d+\s*LB|\d+\s*CT|\d+\s*KG)\s+/i;

const title = (s: string) => s.toLowerCase().replace(/(^|[\s(/-])([a-zñáéíóú])/g, (_, a, b) => a + b.toUpperCase());

/** "CHILE BELL 1 1/9 MED" → product "Chile Bell", pack "1 1/9", size "MED" */
export function splitDescription(desc: string) {
  const d = desc.replace(/\s+/g, " ").trim();
  const m = PACKS.exec(` ${d} `);
  if (m) {
    const at = ` ${d} `.indexOf(m[0]);
    const product = ` ${d} `.slice(0, at).trim();
    const size = ` ${d} `.slice(at + m[0].length).trim();
    return { product: title(product), pack: m[1].replace(/\s+/g, " ").replace(/bushel/i, "Bushel"), size: size.replace(/'S$/i, "'s") };
  }
  const parts = d.split(" ");
  return { product: title(parts.slice(0, -1).join(" ") || d), pack: "", size: parts.length > 1 ? parts[parts.length - 1] : "" };
}

/** 12/06/26 → 2026-12-06 */
function isoDate(s: string) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s.trim());
  if (!m) return "";
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

const num = (s: string) => { const n = Number(String(s).replace(/[^\d.]/g, "")); return Number.isFinite(n) ? n : 0; };

export function looksLikeManifestTxt(text: string) {
  return /^HD\|/m.test(text) && /^01\|/m.test(text);
}

export function parseManifestTxt(text: string): { loads: ManifestLoad[]; warnings: string[] } {
  const loads: ManifestLoad[] = [];
  const warnings: string[] = [];
  let cur: ManifestLoad | null = null;
  let lineNo = 0;
  for (const raw of text.split(/\r?\n/)) {
    lineNo++;
    const line = raw.trim();
    if (!line) continue;
    const f = line.split("|");
    if (f[0] === "HD") {
      cur = {
        manifestNo: (f[8] || "").replace(/^0+(?=\d)/, ""), po: f[14] || "", shipDate: isoDate(f[4] || ""), shipTime: f[5] || "",
        carrier: "", driver: "", driverPhone: "", license: f[19] || "", trailer: f[3] || "", trailerPlates: f[9] || "",
        tractorPlates: f[18] || "", seal: "", scac: f[17] || "", brokerUS: title(f[11] || ""), agentMX: title(f[13] || ""),
        lines: [], pallets: [], totalBoxes: 0, totalPallets: 0, totalLbs: 0,
      };
      loads.push(cur);
    } else if (f[0] === "01") {
      if (!cur) { warnings.push(`Line ${lineNo}: a pallet row came before any truck header.`); continue; }
      const { product, pack, size } = splitDescription(f[3] || "");
      const lbs = num(f[7] || "");
      const p: ManifestPallet = {
        tag: (f[1] || "").trim(), code: (f[2] || "").trim(), product, pack, size, label: (f[5] || "").trim(),
        boxes: num(f[6] || ""), lbs: lbs || null, field: (f[14] || "").replace(/\s{2,}/g, " ").replace(/F R A G A/i, "Fraga").trim(),
        packDate: isoDate(f[15] || ""),
      };
      cur.pallets.push(p);
    } else {
      warnings.push(`Line ${lineNo} wasn't recognized and was skipped.`);
    }
  }
  for (const l of loads) {
    l.lines = linesFromPallets(l.pallets);
    l.totalBoxes = l.pallets.reduce((a, p) => a + p.boxes, 0);
    l.totalPallets = l.pallets.length;
    const lbs = l.pallets.reduce((a, p) => a + (p.lbs ?? 0), 0);
    l.totalLbs = lbs || null;
    if (l.pallets.some((p) => p.lbs == null)) warnings.push(`Truck ${l.trailer} (manifest ${l.manifestNo}): some pallets have no weight.`);
  }
  // the same trailer plates on two trucks of one day is almost always a typing mistake
  const byPlate = new Map<string, ManifestLoad[]>();
  for (const l of loads) if (l.trailerPlates) byPlate.set(l.trailerPlates, [...(byPlate.get(l.trailerPlates) ?? []), l]);
  for (const [plate, ls] of byPlate) if (ls.length > 1) warnings.push(`Trailer plates ${plate} appear on ${ls.length} trucks (manifests ${ls.map((l) => l.manifestNo).join(", ")}, trailers ${ls.map((l) => l.trailer).join(", ")}). Check which is right.`);
  if (!loads.length) warnings.push("No trucks were found in the file.");
  return { loads, warnings };
}
