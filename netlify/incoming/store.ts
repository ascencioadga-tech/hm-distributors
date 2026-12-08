/* ============================================================
   Incoming manifests — local store for the working version.
   Records live in data/incoming/db.json and each manifest's
   files in data/incoming/files/<id>/ (both git-ignored). When
   this goes live it moves to HM's Supabase (a table + a private
   storage bucket); the shapes stay the same.
   ============================================================ */

import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Asker, AttachedFile, Deal, Draft, GrowerTerms, LotInspection, LotSettlement, Manifest, Notice, NoticeTo, PalletState, Role, Sale, SaleLine, SalePick, SaleStatus } from "./types";
import { GROWERS, completeLoads, growerById, growerLots, normalizeSpelling, priceKey, spellingBook, productTotals, receivedOf, ROLE_NAME, skuKey, stockPallets, totals } from "./types";
import { looksLikeManifestTxt, parseManifestTxt } from "./parse-txt";
import { readManifestDocument } from "./parse-pdf";
import { sendConfirmation } from "./confirm";
import { emailUploadCopy, sendStaffEmail } from "./staff-email";

const ROOT = path.join(process.cwd(), "data", "incoming");
const DB = path.join(ROOT, "db.json");
const FILES = path.join(ROOT, "files");

/* Where the data lives. Local (next dev): data/incoming/db.json and files/.
   Hosted (Netlify functions, WS_STORE=supabase): one row in HM's Supabase
   (table hm_ws, doc + version) and the private storage bucket hm-manifests,
   reached with the service key on the server only. Writes compare the version
   and retry, so two functions running at once can't overwrite each other. */
const CLOUD = process.env.WS_STORE === "supabase";
const BUCKET = "hm-manifests";
let sbc: SupabaseClient | null = null;
function sb() {
  if (!sbc) {
    const url = process.env.SUPABASE_URL || "https://ubdvcjrrbvyibrnvsswo.supabase.co";
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
    sbc = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return sbc;
}
async function cloudLoad(): Promise<{ db: Db; v: number }> {
  const { data, error } = await sb().from("hm_ws").select("doc, v").eq("id", "main").maybeSingle();
  if (error) throw new Error(`Database: ${error.message}`);
  return data ? { db: data.doc as Db, v: Number(data.v) } : { db: { manifests: [], notices: [] }, v: 0 };
}
/** Saves only if nobody saved since we read (version v); false means read again and retry. */
async function cloudSave(db: Db, v: number): Promise<boolean> {
  const at = new Date().toISOString();
  if (v === 0) {
    const { error } = await sb().from("hm_ws").insert({ id: "main", doc: db, v: 1, updated_at: at });
    if (error) { if (error.code === "23505") return false; throw new Error(`Database: ${error.message}`); }
  } else {
    const { data, error } = await sb().from("hm_ws").update({ doc: db, v: v + 1, updated_at: at }).eq("id", "main").eq("v", v).select("v");
    if (error) throw new Error(`Database: ${error.message}`);
    if (!data?.length) return false;
  }
  // the pulse the apps watch (readable by signed-in users; the doc itself is not)
  await sb().from("hm_ws_pulse").upsert({ id: "main", v: v + 1, updated_at: at });
  return true;
}
async function putFile(id: string, name: string, data: Buffer, type: string) {
  if (CLOUD) {
    const { error } = await sb().storage.from(BUCKET).upload(`${id}/${name}`, data, { contentType: type, upsert: true });
    if (error) throw new Error(`Storage: ${error.message}`);
    return;
  }
  const dir = path.join(FILES, id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), data);
}
async function getFile(id: string, name: string): Promise<Buffer> {
  if (CLOUD) {
    const { data, error } = await sb().storage.from(BUCKET).download(`${id}/${name}`);
    if (error || !data) throw new Error(`Storage: ${error?.message ?? "missing"}`);
    return Buffer.from(await data.arrayBuffer());
  }
  return fs.readFile(path.join(FILES, id, name));
}

/* Work that finishes after the answer (reading a manifest, sending an email).
   Locally it just runs on; a Netlify function awaits flush() before it returns,
   since a function is frozen once it has answered. */
const pending = new Set<Promise<unknown>>();
function later(p: Promise<unknown>) {
  const q = p.catch((e) => console.error("[incoming]", e));
  pending.add(q); q.finally(() => pending.delete(q));
}
export async function flush() { while (pending.size) await Promise.allSettled([...pending]); }

interface Db { manifests: Manifest[]; notices: Notice[]; drafts?: Draft[]; sales?: Sale[]; settlements?: LotSettlement[]; terms?: GrowerTerms[] }

let chain: Promise<unknown> = Promise.resolve();
/** Every read-modify-write goes through one queue so two requests can't clobber each other. */
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

async function load(): Promise<Db> {
  if (CLOUD) return (await cloudLoad()).db;
  try { return JSON.parse(await fs.readFile(DB, "utf8")) as Db; }
  catch { return { manifests: [], notices: [] }; }
}
async function save(db: Db) {
  await fs.mkdir(ROOT, { recursive: true });
  const tmp = `${DB}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(db, null, 1));
  await fs.rename(tmp, DB);
}
export const readDb = () => load();
function update<T>(fn: (db: Db) => T | Promise<T>): Promise<T> {
  return locked(async () => {
    if (!CLOUD) { const db = await load(); const out = await fn(db); await save(db); return out; }
    for (let i = 0; ; i++) {
      const { db, v } = await cloudLoad();
      const out = await fn(db);
      if (await cloudSave(db, v)) return out;
      if (i >= 8) throw new Error("Too many saves at once. Try again.");
      await new Promise((r) => setTimeout(r, 40 + Math.random() * 160));
    }
  });
}

const now = () => new Date().toISOString();
const safeName = (n: string) => (n.replace(/[^\w.\- ()]/g, "_").replace(/\s+/g, " ").trim() || "file").slice(0, 120);
function guessType(name: string, type: string) {
  if (type && type !== "application/octet-stream") return type;
  const ext = name.toLowerCase().split(".").pop();
  return ({ pdf: "application/pdf", txt: "text/plain", csv: "text/csv", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as Record<string, string>)[ext ?? ""] ?? "application/octet-stream";
}

function notify(db: Db, to: NoticeTo, m: Manifest, title: string, body: string) {
  const n: Notice = { id: randomUUID(), to, manifestId: m.id, title, body, at: now(), read: false };
  db.notices.unshift(n);
  db.notices = db.notices.slice(0, 300);
  return n.id;
}

/** The email that goes with a notice: written (and sent, when switched on), then kept on the notice. */
async function emailFor(noticeId: string) {
  const db = await load();
  const n = db.notices.find((x) => x.id === noticeId);
  const m = n && db.manifests.find((x) => x.id === n.manifestId);
  if (!n || !m || (n.to !== "rene" && n.to !== "bert")) return;
  const email = await sendStaffEmail(n.to, m);
  await update((d) => { const cur = d.notices.find((x) => x.id === noticeId); if (cur) cur.email = email; });
}

/** Changes whenever anything is saved — the apps check this every second or so and reload only then. */
export async function dbVersion() {
  if (CLOUD) return (await cloudLoad()).v;
  try { return (await fs.stat(DB)).mtimeMs; } catch { return 0; }
}

/* ---------- intake: email or the grower upload link ---------- */

export interface IncomingFile { name: string; type: string; data: Buffer }

export async function intake(input: { source: "email" | "upload"; from: string; subject: string; message: string; grower?: string; growerId?: string; files: IncomingFile[] }) {
  // a grower with a profile: from their account (upload) or their known address (email)
  const addr = (input.from.match(/[^\s<>]+@[^\s<>]+/)?.[0] ?? "").toLowerCase();
  const display = (input.from.match(/^\s*"?([^"<]+?)"?\s*</)?.[1] ?? "").trim().toLowerCase();
  const prof = growerById(input.growerId) ?? GROWERS.find((g) => g.emails.includes(addr)) ?? (display ? GROWERS.find((g) => g.name.toLowerCase() === display) : undefined);
  const id = `mf_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`;
  const files: AttachedFile[] = [];
  for (const f of input.files) {
    let name = safeName(f.name);
    if (files.some((x) => x.name === name)) name = `${files.length + 1}-${name}`;
    const type = guessType(f.name, f.type);
    await putFile(id, name, f.data, type);
    files.push({ name, original: f.name, type, size: f.data.length });
  }
  const m: Manifest = {
    id, createdAt: now(), source: input.source, from: input.from.trim(), subject: input.subject.trim(), message: input.message.trim(),
    grower: prof?.name ?? (input.grower ?? "").trim(), growerId: prof?.id, status: "reading", files, loads: [], method: "", readNote: "", warnings: [],
    history: [{ at: now(), who: prof?.name ?? (input.from.trim() || "Grower"), what: input.source === "email" ? "Sent by email" : prof ? "Uploaded from the grower's profile" : "Uploaded through the grower link" }],
  };
  await update((db) => { db.manifests.unshift(m); });
  later(readRecord(id)); // read in the background; the board shows "Reading…" meanwhile
  if (input.source === "upload") later((async () => { // double record: the upload also goes by email
    const what = await emailUploadCopy(m, input.files);
    await update((db) => { db.manifests.find((x) => x.id === id)?.history.push({ at: now(), who: "HM", what }); });
  })());
  return m;
}

/* ---------- the SPV portal's demo button ----------
   The day's sample manifests are kept privately (live: the hm-manifests
   bucket, folder demo/; this computer: demo/spv-run/). One click uploads
   each as its own manifest from the grower's account, so each also gets
   its copy email (double record). TXT first. */
async function demoFiles(): Promise<IncomingFile[]> {
  let names: string[];
  if (CLOUD) {
    const { data, error } = await sb().storage.from(BUCKET).list("demo", { limit: 50 });
    if (error) throw new Error(`Storage: ${error.message}`);
    names = (data ?? []).filter((o) => o.id && !o.name.startsWith(".")).map((o) => o.name);
  } else {
    names = (await fs.readdir(path.join(process.cwd(), "demo", "spv-run")).catch(() => [] as string[])).filter((n) => !n.startsWith("."));
  }
  names.sort((a, b) => Number(/\.txt$/i.test(b)) - Number(/\.txt$/i.test(a)) || a.localeCompare(b));
  return Promise.all(names.map(async (name) => ({
    name, type: guessType(name, ""),
    data: CLOUD ? await getFile("demo", name) : await fs.readFile(path.join(process.cwd(), "demo", "spv-run", name)),
  })));
}
export async function runGrowerDemo(growerId: string): Promise<{ count: number } | { error: string }> {
  const g = growerById(growerId);
  if (!g) return { error: "Unknown grower." };
  const files = await demoFiles();
  if (!files.length) return { error: "No hay manifiestos de demostración cargados." };
  for (const f of files) {
    await intake({ source: "upload", from: g.emails[0] ?? g.name, grower: g.name, growerId: g.id, subject: `Manifiesto ${f.name.replace(/\.[^.]+$/, "")}`, message: "", files: [f] });
  }
  return { count: files.length };
}

/* ---------- reading ---------- */

async function readRecord(id: string) {
  const db0 = await load();
  const m = db0.manifests.find((x) => x.id === id);
  if (!m) return;
  try {
    const all = await Promise.all(m.files.map(async (f) => ({ ...f, data: await getFile(id, f.name) })));
    const txt = all.filter((f) => /^text\//.test(f.type) || /\.txt$/i.test(f.name)).map((f) => ({ f, text: f.data.toString("latin1") })).filter((x) => looksLikeManifestTxt(x.text));
    const docs = all.filter((f) => f.type === "application/pdf" || /^image\//.test(f.type));
    let patch: Partial<Manifest>;
    if (txt.length) {
      const loads = []; const warnings: string[] = [];
      for (const t of txt) { const r = parseManifestTxt(t.text); loads.push(...r.loads); warnings.push(...r.warnings); }
      const tt = totals({ loads });
      patch = { loads, warnings, method: "txt", readNote: `Read exactly from ${txt.map((t) => t.f.original).join(", ")}: ${tt.trucks} truck${tt.trucks === 1 ? "" : "s"}, ${tt.pallets} pallets, ${tt.boxes.toLocaleString()} boxes.` };
    } else if (docs.length) {
      const r = await readManifestDocument(docs.map((d) => ({ name: d.original, type: d.type, data: d.data })), [m.subject, m.message].filter(Boolean).join(" — "));
      patch = { loads: r.loads, warnings: r.unsure, method: "ai", readNote: r.summary, grower: m.grower && m.grower !== m.from ? m.grower : r.grower || m.from };
    } else {
      patch = { status: "failed", error: "No manifest file was attached (PDF, photo or TXT)." };
    }
    const nid = await update((db) => {
      const cur = db.manifests.find((x) => x.id === id);
      if (!cur) return "";
      Object.assign(cur, patch);
      normalizeSpelling(cur, spellingBook(db.manifests, cur.id));
      if (cur.status !== "failed") completeLoads(cur);
      if (cur.status === "reading") cur.status = "review";
      if (!cur.grower) cur.grower = cur.from;
      cur.history.push({ at: now(), who: "Solvenza", what: cur.status === "failed" ? `Couldn't read it: ${cur.error}` : cur.method === "txt" ? "Read the TXT file" : "Read the document" });
      const t = totals(cur);
      db.notices.filter((n) => n.to === "rene" && n.manifestId === id).forEach((n) => { n.read = true; });
      if (cur.growerId && cur.status !== "failed") notify(db, "grower", cur, "HM recibió su embarque", `${t.trucks} ${t.trucks === 1 ? "camión" : "camiones"} · ${t.pallets} tarimas · ${t.boxes.toLocaleString()} cajas. HM lo está revisando.`);
      return notify(db, "rene", cur, cur.status === "failed" ? `Manifest from ${cur.grower} needs a look` : `New manifest from ${cur.grower}`,
        cur.status === "failed" ? cur.error ?? "" : `${t.boxes.toLocaleString()} boxes · ${t.pallets} pallets${t.trucks > 1 ? ` · ${t.trucks} trucks` : ""}. Waiting for your approval.`);
    });
    await Promise.all([nid ? emailFor(nid) : null, confirmReceipt(id)]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[incoming] read failed", id, msg);
    const friendly = /auth|api key|401/i.test(msg) ? "The reader isn't set up (no Claude key)." : "The document couldn't be read automatically.";
    const nid = await update((db) => {
      const cur = db.manifests.find((x) => x.id === id);
      if (!cur) return "";
      cur.status = "failed"; cur.error = friendly;
      db.notices.filter((n) => n.to === "rene" && n.manifestId === id).forEach((n) => { n.read = true; });
      if (!cur.grower) cur.grower = cur.from;
      cur.history.push({ at: now(), who: "Solvenza", what: friendly });
      return notify(db, "rene", cur, `Manifest from ${cur.grower} needs a look`, `${friendly} Open it to enter it by hand.`);
    });
    if (nid) await emailFor(nid);
  }
}

/** Email the grower that HM received the manifest — once, after it was read. */
async function confirmReceipt(id: string) {
  const m = (await load()).manifests.find((x) => x.id === id);
  if (!m || m.source !== "email" || m.status !== "review" || m.confirmation) return;
  const c = await sendConfirmation(m);
  if (!c) return;
  await update((db) => {
    const cur = db.manifests.find((x) => x.id === id);
    if (!cur) return;
    cur.confirmation = c;
    cur.history.push({ at: c.at, who: "Solvenza", what: c.sent ? `Confirmed receipt to ${c.to}` : `Receipt confirmation to ${c.to}: ${c.note.toLowerCase()}` });
  });
}

export async function reread(id: string) {
  await update((db) => { const m = db.manifests.find((x) => x.id === id); if (m) { m.status = "reading"; m.error = undefined; } });
  later(readRecord(id));
}

/* ---------- René's review ---------- */

export async function saveEdits(id: string, edits: Pick<Manifest, "grower" | "loads">, who: string) {
  return update((db) => {
    const m = db.manifests.find((x) => x.id === id);
    if (!m || m.status === "approved") return m;
    m.grower = edits.grower; m.loads = edits.loads;
    normalizeSpelling(m, spellingBook(db.manifests, m.id));
    completeLoads(m);
    if (m.status === "failed") m.status = "review";
    const last = m.history[m.history.length - 1];
    if (!(last?.who === who && last.what === "Edited")) m.history.push({ at: now(), who, what: "Edited" });
    return m;
  });
}

export async function approve(id: string, who: Role) {
  let nid = "";
  const out = await update((db) => {
    const m = db.manifests.find((x) => x.id === id);
    if (!m || m.status === "approved") return m;
    m.status = "approved"; m.approvedBy = ROLE_NAME[who]; m.approvedAt = now();
    m.history.push({ at: now(), who: ROLE_NAME[who], what: "Approved" });
    const t = totals(m);
    const top = productTotals(m).slice(0, 3).map((r) => `${r.product} ${r.size} ${r.boxes.toLocaleString()}`).join(", ");
    const day = m.loads.map((l) => l.shipDate).filter(Boolean).sort()[0];
    nid = notify(db, "bert", m, `Incoming: ${m.grower}`,
      `${t.boxes.toLocaleString()} boxes · ${t.pallets} pallets${t.trucks > 1 ? ` · ${t.trucks} trucks` : ""}${day ? ` · shipped ${day}` : ""}. ${top}.`);
    m.history.push({ at: now(), who: "Solvenza", what: "Bert notified (app and email)" });
    notify(db, "warehouse", m, `On the way: ${m.grower}`, `${t.trucks} truck${t.trucks === 1 ? "" : "s"} · ${t.pallets} pallets · ${t.boxes.toLocaleString()} boxes. Ready to receive.`);
    if (m.growerId) notify(db, "grower", m, "HM aprobó su manifiesto", `${t.trucks} ${t.trucks === 1 ? "camión" : "camiones"} · ${t.boxes.toLocaleString()} cajas. Almacén ya los espera.`);
    db.notices.filter((n) => n.to === "rene" && n.manifestId === id).forEach((n) => { n.read = true; });
    return m;
  });
  if (nid) await emailFor(nid);
  return out;
}

/** Bert / the warehouse: the truck(s) arrived, so the product moves from Incoming to On hand. */
export async function arrive(id: string, who: Role, undo = false) {
  return update((db) => {
    const m = db.manifests.find((x) => x.id === id);
    if (!m || m.status !== "approved") return m;
    if (undo) { m.arrivedAt = undefined; m.arrivedBy = undefined; m.history.push({ at: now(), who: ROLE_NAME[who], what: "Moved back to Incoming" }); }
    else { m.arrivedAt = now(); m.arrivedBy = ROLE_NAME[who]; m.history.push({ at: now(), who: ROLE_NAME[who], what: "Arrived · on hand" }); }
    return m;
  });
}

/* ---------- receiving: the warehouse / QC team on the iPad ---------- */

export type ReceiveOp =
  | { op: "start"; seal: string; reeferTemp: string; plateOk: boolean | null }
  | { op: "check"; tag: string; state: PalletState | "clear"; boxes?: number; note?: string }
  | { op: "rest" }
  | { op: "inspect"; inspection: Omit<LotInspection, "at" | "by"> }
  | { op: "close"; signature: string }
  | { op: "reopen" };

export async function receive(id: string, load: number, act: ReceiveOp, who = "Warehouse team") {
  return update((db) => {
    const m = db.manifests.find((x) => x.id === id);
    const l = m?.loads[load];
    if (!m || !l || m.status !== "approved") return { error: "This truck isn't approved yet." };
    const truck = `truck #${l.manifestNo || load + 1}${l.trailer ? ` (${l.trailer})` : ""}`;
    if (act.op === "start") {
      // Lines only (a PDF or a photo): give the truck pallets to check, from the pallet counts on each line.
      completeLoads(m);
      if (!l.receipt) {
        l.receipt = { status: "receiving", startedAt: now(), startedBy: who, seal: act.seal.trim(), reeferTemp: act.reeferTemp.trim(), plateOk: act.plateOk, checks: {}, inspections: [] };
        m.history.push({ at: now(), who, what: `Receiving ${truck}` });
      } else Object.assign(l.receipt, { seal: act.seal.trim(), reeferTemp: act.reeferTemp.trim(), plateOk: act.plateOk });
      return { manifest: m };
    }
    const r = l.receipt;
    if (!r) return { error: "Check the truck in first." };
    if (act.op === "reopen") { r.status = "receiving"; r.receivedAt = undefined; r.receivedBy = undefined; m.history.push({ at: now(), who, what: `Reopened ${truck}` }); return { manifest: m }; }
    if (r.status === "received") return { error: "This truck is already closed." };
    if (act.op === "check") {
      const p = l.pallets.find((x) => x.tag === act.tag.trim());
      if (!p) return { error: `Pallet ${act.tag} isn't on this truck.` };
      if (act.state === "clear") delete r.checks[p.tag];
      else {
        const boxes = act.state === "ok" ? p.boxes : act.state === "missing" ? 0 : Math.max(0, Math.min(p.boxes, Math.round(act.boxes ?? p.boxes)));
        r.checks[p.tag] = { state: act.state, boxes, note: (act.note ?? "").slice(0, 300), at: now(), by: who };
      }
      return { manifest: m, pallet: p };
    }
    if (act.op === "rest") {
      for (const p of l.pallets) if (!r.checks[p.tag]) r.checks[p.tag] = { state: "ok", boxes: p.boxes, note: "", at: now(), by: who };
      return { manifest: m };
    }
    if (act.op === "inspect") {
      const i = { ...act.inspection, score: Math.max(0, Math.min(100, Math.round(act.inspection.score))), at: now(), by: who };
      r.inspections = [...r.inspections.filter((x) => x.lot !== i.lot), i];
      return { manifest: m };
    }
    if (act.op === "close") {
      for (const p of l.pallets) if (!r.checks[p.tag]) r.checks[p.tag] = { state: "missing", boxes: 0, note: "Not on the truck", at: now(), by: who };
      r.status = "received"; r.receivedAt = now(); r.receivedBy = who; r.signature = act.signature.slice(0, 200_000);
      const got = receivedOf(l);
      const diff = [got.short && `${got.short} short`, got.damaged && `${got.damaged} damaged pallet${got.damaged === 1 ? "" : "s"}`, got.missing && `${got.missing} missing pallet${got.missing === 1 ? "" : "s"}`].filter(Boolean).join(", ");
      m.history.push({ at: now(), who, what: `Received ${truck}: ${got.boxes.toLocaleString()} of ${l.totalBoxes.toLocaleString()} boxes${diff ? ` (${diff})` : ""}${got.score != null ? ` · QC ${got.score}` : ""}` });
      notify(db, "bert", m, `Received: ${m.grower} ${truck}`, `${got.boxes.toLocaleString()} of ${l.totalBoxes.toLocaleString()} boxes on hand${diff ? ` · ${diff}` : ""}${got.score != null ? ` · QC score ${got.score}` : ""}.`);
      if (m.growerId) {
        const dif = [got.short && `${got.short} cajas de menos`, got.damaged && `${got.damaged} tarima${got.damaged === 1 ? "" : "s"} dañada${got.damaged === 1 ? "" : "s"}`, got.missing && `${got.missing} tarima${got.missing === 1 ? "" : "s"} no llegó`].filter(Boolean).join(", ");
        notify(db, "grower", m, `Camión #${l.manifestNo || load + 1} recibido por HM`, `${got.boxes.toLocaleString()} de ${l.totalBoxes.toLocaleString()} cajas${dif ? ` · ${dif}` : ""}${got.score != null ? ` · calidad ${got.score}/100` : ""}.`);
      }
      return { manifest: m };
    }
    return { error: "bad_request" };
  });
}

export async function reject(id: string, who: Role, reason: string) {
  return update((db) => {
    const m = db.manifests.find((x) => x.id === id);
    if (!m) return m;
    m.status = "rejected";
    m.history.push({ at: now(), who: ROLE_NAME[who], what: reason ? `Set aside: ${reason}` : "Set aside" });
    db.notices.filter((n) => n.to === "rene" && n.manifestId === id).forEach((n) => { n.read = true; });
    return m;
  });
}

export async function reopen(id: string, who: Role) {
  return update((db) => {
    const m = db.manifests.find((x) => x.id === id);
    if (!m) return m;
    m.status = "review"; m.approvedAt = undefined; m.approvedBy = undefined;
    m.history.push({ at: now(), who: ROLE_NAME[who], what: "Reopened for changes" });
    return m;
  });
}

export async function markRead(role: NoticeTo, ids: string[] | "all") {
  return update((db) => {
    db.notices.forEach((n) => { if (n.to === role && (ids === "all" || ids.includes(n.id))) n.read = true; });
  });
}

export async function fileFor(id: string, name: string) {
  const db = await load();
  const m = db.manifests.find((x) => x.id === id);
  const f = m?.files.find((x) => x.name === name);
  if (!m || !f) return null;
  return { file: f, data: await getFile(id, f.name) };
}

/** Pallet tag lookup — QC scans a tag, this says what's on that pallet. */
export async function findTag(code: string) {
  const c = code.trim();
  if (!c) return null;
  const db = await load();
  for (const m of db.manifests) {
    if (m.status !== "approved" && m.status !== "review") continue;
    for (const [i, l] of m.loads.entries()) {
      const p = l.pallets.find((x) => x.tag === c || x.tag === c.replace(/^0+(?=\d{6})/, ""));
      if (p) return { manifestId: m.id, load: i, approved: m.status === "approved", received: l.receipt?.status === "received", grower: m.grower, manifestNo: l.manifestNo, trailer: l.trailer, shipDate: l.shipDate, pallet: p };
    }
  }
  return null;
}

/* ---------- Solvenza's prepared actions: nothing happens until Approve ---------- */

const NOTE_FROM: Record<Asker, string> = { rene: "René", bert: "Bert", warehouse: "the warehouse", grower: "" };

const mine = (d: Draft, who: Asker, growerId?: string) => d.owner === who && (who !== "grower" || (!!growerId && d.growerId === growerId));

export async function listDrafts(who: Asker, growerId?: string) {
  const db = await load();
  return (db.drafts ?? []).filter((d) => mine(d, who, growerId)).slice(0, 60);
}

export async function createDraft(d: Omit<Draft, "id" | "status" | "at">) {
  return update((db) => {
    const draft: Draft = { ...d, id: randomUUID(), status: "waiting", at: now() };
    db.drafts = [draft, ...(db.drafts ?? [])].slice(0, 200);
    return draft;
  });
}

/** Approve runs the change from the draft the store holds (never from what the page sends); Set aside drops it. */
export async function decideDraft(id: string, ok: boolean, who: Asker, growerId?: string): Promise<{ draft?: Draft; error?: string }> {
  const db = await load();
  const d = (db.drafts ?? []).find((x) => x.id === id);
  if (!d || !mine(d, who, growerId)) return { error: "That isn't yours to decide." };
  if (d.status !== "waiting") return { draft: d };
  let status: Draft["status"] = "set_aside", result = who === "grower" ? "Descartado" : "Set aside";
  if (ok) {
    const m = db.manifests.find((x) => x.id === d.manifestId);
    if (!m) { status = "failed"; result = "That manifest is no longer on record."; }
    else if (d.kind === "approve_manifest") {
      if (m.status !== "review") { status = "failed"; result = `Nothing changed: the manifest is already ${m.status === "approved" ? "approved" : m.status}.`; }
      else { await approve(m.id, "rene"); status = "done"; result = "Approved · Bert, the warehouse and the grower were told"; }
    } else if (d.kind === "set_aside_manifest") {
      if (m.status === "approved") { status = "failed"; result = "Nothing changed: it's already approved."; }
      else { await reject(m.id, "rene", d.reason ?? ""); status = "done"; result = "Set aside"; }
    } else if (d.kind === "send_note" && d.to && d.message) {
      const to = d.to, msg = d.message;
      await update((x) => {
        const mm = x.manifests.find((y) => y.id === m.id)!;
        if (to === "grower") notify(x, "grower", mm, "Mensaje de HM", msg);
        else notify(x, to, mm, who === "grower" ? `Note from ${mm.grower || "the grower"}` : `Note from ${NOTE_FROM[who]}`, msg);
        mm.history.push({ at: now(), who: who === "grower" ? (mm.grower || "Grower") : NOTE_FROM[who] || who, what: `Note to ${to === "grower" ? "the grower" : to === "warehouse" ? "the warehouse" : ROLE_NAME[to as Role]}: ${msg.slice(0, 140)}` });
      });
      status = "done"; result = who === "grower" ? "Enviado a HM" : "Sent in the app";
    } else { status = "failed"; result = "Nothing changed."; }
  }
  return update((x) => {
    const cur = (x.drafts ?? []).find((y) => y.id === id)!;
    cur.status = status; cur.result = result; cur.decidedAt = now();
    return { draft: cur };
  });
}

/* ---------- sales: Bert's Sales Desk ---------- */

export interface SaleInput {
  customer: string; rep: string; shipDate: string; po: string; terms: string; notes: string;
  lines: { product: string; size: string; label: string; boxes: number; price: number }[];
}

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Log a sale: each line takes boxes from the oldest pallets on hand first, and every grower whose
 *  truck it came from sees the sale on that truck (boxes and price, never the customer). */
export async function createSale(input: SaleInput, by: string): Promise<{ sale?: Sale; error?: string }> {
  const customer = String(input.customer ?? "").trim().slice(0, 120);
  if (!customer) return { error: "Who is it for?" };
  const want = (input.lines ?? []).map((x) => ({ product: String(x.product), size: String(x.size), label: String(x.label), boxes: Math.round(Number(x.boxes) || 0), price: Math.round((Number(x.price) || 0) * 100) / 100 })).filter((x) => x.boxes > 0);
  if (!want.length) return { error: "Add at least one product." };
  if (want.some((x) => x.price <= 0)) return { error: "Every line needs a price." };
  const str = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
  return update((db) => {
    const stock = stockPallets(db.manifests);
    const left = new Map(stock.map((p) => [`${p.manifestId}|${p.load}|${p.tag}`, p.boxes]));
    const id = randomUUID(), at = now();
    const no = Math.max(1000, ...(db.sales ?? []).map((x) => x.no)) + 1;
    const lines: SaleLine[] = [];
    for (const w of want) {
      const k = skuKey(w);
      const have = stock.filter((p) => skuKey(p) === k);
      const total = have.reduce((a, p) => a + (left.get(`${p.manifestId}|${p.load}|${p.tag}`) ?? 0), 0);
      if (total < w.boxes) return { error: `Only ${total.toLocaleString()} boxes of ${w.product} ${w.size} on hand.` };
      let need = w.boxes;
      const picks: SalePick[] = [];
      for (const p of have) {
        if (!need) break;
        const pk = `${p.manifestId}|${p.load}|${p.tag}`, avail = left.get(pk) ?? 0;
        if (!avail) continue;
        const take = Math.min(avail, need);
        left.set(pk, avail - take); need -= take;
        picks.push({ manifestId: p.manifestId, load: p.load, tag: p.tag, boxes: take });
      }
      lines.push({ product: w.product, pack: have[0]?.pack ?? "", size: w.size, label: w.label, boxes: w.boxes, price: w.price, picks });
    }
    const ship = str(input.shipDate, 10);
    const sale: Sale = {
      id, no, at, by, rep: str(input.rep, 60) || by, customer,
      shipDate: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(ship) ? ship : "",
      po: str(input.po, 40), terms: str(input.terms, 40), notes: str(input.notes, 500),
      lines, total: lines.reduce((a, x) => a + x.boxes * x.price, 0), status: "open",
    };
    db.sales = [sale, ...(db.sales ?? [])];
    // write the picks onto each truck, then tell each grower once per truck
    const touched = new Map<string, { m: Manifest; load: number; boxes: number; amount: number }>();
    for (const ln of lines) for (const pk of ln.picks) {
      const m = db.manifests.find((x) => x.id === pk.manifestId)!, l = m.loads[pk.load];
      (l.sold ??= []).push({ saleId: id, saleNo: no, at, tag: pk.tag, product: ln.product, size: ln.size, label: ln.label, boxes: pk.boxes, price: ln.price });
      const tk = `${m.id}|${pk.load}`;
      const cur = touched.get(tk) ?? { m, load: pk.load, boxes: 0, amount: 0 };
      cur.boxes += pk.boxes; cur.amount += pk.boxes * ln.price; touched.set(tk, cur);
    }
    for (const t of touched.values()) {
      const l = t.m.loads[t.load], truck = l.manifestNo || String(t.load + 1);
      t.m.history.push({ at, who: sale.rep, what: `Sold ${t.boxes.toLocaleString()} boxes from truck #${truck} · ${money(t.amount / t.boxes)} average` });
      if (t.m.growerId) notify(db, "grower", t.m, `Venta de su camión #${truck}`, `${t.boxes.toLocaleString()} cajas vendidas · precio promedio ${money(t.amount / t.boxes)}.`);
    }
    return { sale };
  });
}

export async function setSaleStatus(id: string, status: SaleStatus) {
  return update((db) => {
    const s = (db.sales ?? []).find((x) => x.id === id);
    if (s) s.status = status;
    return s;
  });
}

/** René settles a lot. Consignment: once every box is sold; HM keeps its commission.
 *  Purchase (P.O.): once received; HM pays the agreed price for every box received. */
export async function settleLot(key: string, by: string, prices?: Record<string, number>) {
  return update((db) => {
    if ((db.settlements ?? []).some((x) => x.key === key)) return { error: "This lot is already settled." };
    const g = growerLots(db.manifests, db.settlements, db.terms).find((x) => x.key === key);
    if (!g) return { error: "Lot not found." };
    const at = now();
    let st: LotSettlement;
    if (g.deal === "purchase") {
      if (!g.received) return { error: "Nothing from this lot has been received yet." };
      const agreed: Record<string, number> = {};
      let amount = 0;
      for (const p of g.products) {
        if (!p.received) continue;
        const v = Number(prices?.[priceKey(p)]);
        if (!(v > 0)) return { error: `Enter the agreed price for ${p.product} ${p.size}.` };
        agreed[priceKey(p)] = v; amount += p.received * v;
      }
      amount = Math.round(amount * 100) / 100;
      st = { key, grower: g.grower, growerId: g.growerId, at, by, boxes: g.received, amount, commission: 0, net: amount, deal: "purchase", prices: agreed };
    } else {
      if (!g.sold) return { error: "Nothing from this lot has been sold yet." };
      st = { key, grower: g.grower, growerId: g.growerId, at, by, boxes: g.sold, amount: g.amount, commission: g.commission, net: g.net, deal: "consignment" };
    }
    db.settlements = [st, ...(db.settlements ?? [])];
    const m = db.manifests.find((x) => x.id === g.trucks[0]?.manifestId);
    if (m) {
      m.history.push({ at, who: by, what: `Settled lot ${g.name} · ${g.packDate} · ${money(st.net)} net` });
      if (m.growerId) notify(db, "grower", m, `Lote liquidado · ${g.name}`, st.deal === "purchase"
        ? `${st.boxes.toLocaleString()} cajas recibidas · a precio acordado · total ${money(st.net)}.`
        : `${st.boxes.toLocaleString()} cajas · venta ${money(st.amount)} · neto ${money(st.net)}.`);
    }
    return { settlement: st };
  });
}

/** René records how HM deals with a grower: consignment (default) or purchase at an agreed price. */
export async function setDeal(grower: string, deal: Deal) {
  return update((db) => {
    db.terms = (db.terms ?? []).filter((t) => t.grower !== grower);
    if (deal === "purchase") db.terms.push({ grower, deal });
    return db.terms;
  });
}
