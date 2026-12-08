// The workspace API, shared by the local dev routes (app/api/**/route.dev.ts)
// and the live Netlify function (netlify/functions/ws-api.mts). Relative imports
// only, so it can be copied into the HM site's netlify/ folder as is.
import { approve, arrive, createSale, dbVersion, decideDraft, fileFor, findTag, intake, listDrafts, markRead, readDb, receive, reject, reopen, reread, runGrowerDemo, saveEdits, setDeal, setSaleStatus, settleLot, type IncomingFile, type ReceiveOp } from "./store";
import type { Asker, NoticeTo, Role } from "./types";
import { fillSale } from "./sale-fill";
import { handleWorkspaceAsk } from "./solvenza-ws";

/* ---------- incoming ---------- */
// Local only (route.dev.ts runs under `next dev`, never in the static export).
// The Incoming board: list, René's edits/approval, notices, pallet-tag lookup.

const isRole_incoming = (r: unknown): r is Role => r === "rene" || r === "bert";
const isWho_incoming = (r: unknown): r is NoticeTo => isRole_incoming(r) || r === "warehouse" || r === "grower";

export async function incomingHandler(req: Request) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b.action !== "string") return Response.json({ error: "bad_request" }, { status: 400 });
  const role = isRole_incoming(b.role) ? b.role : null;
  const who = isWho_incoming(b.role) ? b.role : null;
  const growerId = typeof b.growerId === "string" ? b.growerId : "";
  const id = typeof b.id === "string" ? b.id : "";
  switch (b.action) {
    case "list": {
      const db = await readDb();
      // a grower sees only their own shipments and notices
      if (who === "grower") {
        const mine = db.manifests.filter((m) => m.growerId && m.growerId === growerId);
        const ids = new Set(mine.map((m) => m.id));
        return Response.json({ manifests: mine, notices: db.notices.filter((n) => n.to === "grower" && ids.has(n.manifestId)).slice(0, 60),
          settlements: (db.settlements ?? []).filter((x) => x.growerId && x.growerId === growerId),
          terms: (db.terms ?? []).filter((t) => mine.some((m) => m.grower === t.grower)) });
      }
      // sales (with customers) are for HM staff; a grower sees only the boxes and prices on their own trucks
      return Response.json({ manifests: db.manifests, notices: who ? db.notices.filter((n) => n.to === who).slice(0, 60) : [], sales: role ? db.sales ?? [] : [], settlements: db.settlements ?? [], terms: role ? db.terms ?? [] : [] });
    }
    case "version":
      return Response.json({ v: await dbVersion() });
    case "demo-run": {
      if (who !== "grower" || growerId !== "spv") return Response.json({ error: "Only SPV's portal runs the demo." }, { status: 403 });
      const r = await runGrowerDemo(growerId);
      return Response.json(r, { status: "error" in r ? 400 : 200 });
    }
    case "arrive":
      if (role !== "bert") return Response.json({ error: "Only Bert marks trucks arrived." }, { status: 403 });
      return Response.json({ manifest: await arrive(id, role, b.undo === true) });
    case "receive": {
      if (who !== "warehouse") return Response.json({ error: "Only the warehouse team receives trucks." }, { status: 403 });
      const r = await receive(id, Number(b.load) || 0, b.act as ReceiveOp, "Warehouse team");
      return Response.json(r, { status: "error" in r ? 400 : 200 });
    }
    case "sale": {
      if (role !== "bert") return Response.json({ error: "Sales are logged from Bert's Sales Desk." }, { status: 403 });
      const r = await createSale(b.sale as never, "Bert");
      return Response.json(r, { status: r.error ? 400 : 200 });
    }
    case "sale-fill": {
      if (role !== "bert") return Response.json({ error: "Only Bert's desk fills sales." }, { status: 403 });
      const db = await readDb();
      const f = b.fill as { text?: string; images?: { type: string; data: string }[] } | undefined;
      const reps = [...new Set(["Bert", ...(db.sales ?? []).map((x) => x.rep)])];
      const r = await fillSale({ text: String(f?.text ?? ""), images: Array.isArray(f?.images) ? f!.images : [], reps }, db.manifests);
      return Response.json(r, { status: r.error ? 400 : 200 });
    }
    case "sale-status": {
      if (role !== "bert") return Response.json({ error: "Only Bert's desk changes a sale." }, { status: 403 });
      const st = b.status === "shipped" || b.status === "invoiced" || b.status === "open" ? b.status : null;
      if (!st) break;
      return Response.json({ sale: await setSaleStatus(id, st) });
    }
    case "settle": {
      if (role !== "rene") return Response.json({ error: "Only René settles lots." }, { status: 403 });
      const prices = b.prices && typeof b.prices === "object" ? (b.prices as Record<string, number>) : undefined;
      const r = await settleLot(typeof b.key === "string" ? b.key : "", "René", prices);
      return Response.json(r, { status: "error" in r ? 400 : 200 });
    }
    case "deal": {
      if (role !== "rene") return Response.json({ error: "Only René sets a grower's terms." }, { status: 403 });
      const g = typeof b.grower === "string" ? b.grower : "";
      if (!g || (b.deal !== "consignment" && b.deal !== "purchase")) break;
      return Response.json({ terms: await setDeal(g, b.deal) });
    }
    case "tag":
      return Response.json({ match: await findTag(typeof b.code === "string" ? b.code : "") });
    case "save":
      if (!role) break;
      return Response.json({ manifest: await saveEdits(id, b.edits as never, role === "rene" ? "René" : "Bert") });
    case "approve":
      if (role !== "rene") return Response.json({ error: "Only René approves manifests." }, { status: 403 });
      return Response.json({ manifest: await approve(id, role) });
    case "reject":
      if (role !== "rene") return Response.json({ error: "Only René can set a manifest aside." }, { status: 403 });
      return Response.json({ manifest: await reject(id, role, typeof b.reason === "string" ? b.reason.slice(0, 300) : "") });
    case "reopen":
      if (role !== "rene") return Response.json({ error: "Only René can reopen a manifest." }, { status: 403 });
      return Response.json({ manifest: await reopen(id, role) });
    case "reread":
      await reread(id);
      return Response.json({ ok: true });
    case "read":
      if (!who) break;
      await markRead(who, Array.isArray(b.ids) ? (b.ids as string[]) : "all");
      return Response.json({ ok: true });
  }
  return Response.json({ error: "bad_request" }, { status: 400 });
}

/* ---------- file ---------- */
// Local only. Serves a manifest's attached file so René can see it while approving.

// POST (the static export allows no GET routes); the page turns the bytes into a blob URL.
export async function fileHandler(req: Request) {
  const b = (await req.json().catch(() => null)) as { id?: string; name?: string } | null;
  const hit = await fileFor(b?.id ?? "", b?.name ?? "");
  if (!hit) return new Response("Not found", { status: 404 });
  const inline = /^(application\/pdf|image\/|text\/)/.test(hit.file.type);
  const type = hit.file.type.startsWith("text/") ? `${hit.file.type}; charset=iso-8859-1` : hit.file.type;
  return new Response(new Uint8Array(hit.data), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${hit.file.original.replace(/"/g, "")}"`,
      "Cache-Control": "private, max-age=60",
    },
  });
}

/* ---------- upload ---------- */
// Local only. The grower upload link (and René's "add a manifest" drop)
// post here: the files are stored with the record, then read.

const MAX_upload = 25 * 1024 * 1024;

export async function uploadHandler(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "bad_request" }, { status: 400 });
  const files: IncomingFile[] = [];
  for (const v of form.getAll("files")) {
    if (typeof v === "string" || !v.size) continue;
    if (v.size > MAX_upload) return Response.json({ error: `${v.name} is larger than 25 MB.` }, { status: 413 });
    files.push({ name: v.name, type: v.type, data: Buffer.from(await v.arrayBuffer()) });
  }
  if (!files.length) return Response.json({ error: "Attach the manifest (PDF, photo or TXT)." }, { status: 400 });
  const s = (k: string) => String(form.get(k) ?? "").slice(0, 2000);
  const m = await intake({ source: "upload", from: s("from") || s("grower"), grower: s("grower"), growerId: s("growerId") || undefined, subject: s("subject"), message: s("message"), files });
  return Response.json({ id: m.id });
}

/* ---------- email ---------- */
// Local only. Stand-in for the manifest inbox (e.g. manifestos@hmdistributors.com).
// Live, the inbound-email webhook posts the message here: sender, subject,
// body and attachments (base64). Locally the board's "Simulate an email"
// sends the same thing as a form.

interface Att_email { filename?: string; content_type?: string; contentType?: string; content?: string }

export async function emailHandler(req: Request) {
  const ct = req.headers.get("content-type") ?? "";
  let from = "", subject = "", text = "", grower = "";
  const files: IncomingFile[] = [];
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    from = String(form.get("from") ?? ""); subject = String(form.get("subject") ?? ""); text = String(form.get("text") ?? ""); grower = String(form.get("grower") ?? "");
    for (const v of form.getAll("attachments")) {
      if (typeof v === "string" || !v.size) continue;
      files.push({ name: v.name, type: v.type, data: Buffer.from(await v.arrayBuffer()) });
    }
  } else {
    const b = (await req.json().catch(() => null)) as { from?: string; subject?: string; text?: string; grower?: string; attachments?: Att_email[] } | null;
    if (!b) return Response.json({ error: "bad_request" }, { status: 400 });
    from = b.from ?? ""; subject = b.subject ?? ""; text = b.text ?? ""; grower = b.grower ?? "";
    for (const a of b.attachments ?? []) {
      if (!a.content) continue;
      files.push({ name: a.filename ?? "attachment", type: a.content_type ?? a.contentType ?? "", data: Buffer.from(a.content, "base64") });
    }
  }
  if (!files.length) return Response.json({ error: "The email had no attachment." }, { status: 400 });
  // grower: who the inbox knows the sender as (a TXT export carries no grower name)
  const m = await intake({ source: "email", from, subject, message: text.slice(0, 4000), grower: grower.slice(0, 120) || undefined, files });
  return Response.json({ id: m.id });
}

/* ---------- solvenza ---------- */
// Local only (route.dev.ts runs under `next dev`, never in the static export).
// Solvenza for René, Bert, the warehouse team and growers, from the manifests on record.
// A grower is only ever shown their own shipments. Solvenza can prepare actions
// (drafts); they only run when the person presses Approve ("decide").

const isAsker_solvenza = (r: unknown): r is Asker => r === "rene" || r === "bert" || r === "warehouse" || r === "grower";

export async function solvenzaHandler(req: Request) {
  const body = await req.json().catch(() => null);
  const b = (body ?? {}) as { action?: string; role?: string; growerId?: string; id?: string; ok?: boolean };
  if (!isAsker_solvenza(b.role)) return Response.json({ error: "bad_request" }, { status: 400 });
  const growerId = b.role === "grower" ? b.growerId : undefined;
  if (b.role === "grower" && !growerId) return Response.json({ error: "bad_request" }, { status: 400 });

  if (b.action === "drafts") return Response.json({ drafts: await listDrafts(b.role, growerId) });
  if (b.action === "decide") {
    const r = await decideDraft(String(b.id ?? ""), b.ok === true, b.role, growerId);
    return Response.json(r, { status: r.error ? 400 : 200 });
  }

  const db = await readDb();
  const manifests = b.role === "grower"
    ? db.manifests.filter((m) => m.growerId && m.growerId === growerId && m.status !== "rejected")
    : db.manifests;
  const ids = new Set(manifests.map((m) => m.id));
  const notices = db.notices.filter((n) => n.to === b.role && (b.role !== "grower" || ids.has(n.manifestId)));
  const r = await handleWorkspaceAsk(body, manifests, notices, b.role === "rene" || b.role === "bert" ? db.sales ?? [] : []);
  return Response.json(r, { status: r.error ? 400 : 200 });
}
