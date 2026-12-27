import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { z } from "zod";
import { localMode } from "@/lib/local";
import { server } from "@/lib/server";
const unit = z.number().min(0).max(1);
const asset = z.object({
  path: z.uuid(),
  name: z.string().max(300).optional(),
  width: z.number().positive(),
  height: z.number().positive(),
  boxes: z.array(
    z.object({
      label: z.string().max(200).optional(),
      confidence: unit.optional(),
      polygon: z.array(unit).optional(),
      x_min: unit,
      x_max: unit,
      y_min: unit,
      y_max: unit,
    }),
  ),
  review: z.enum(["approved", "pending", "flagged"]).optional(),
  tags: z.array(z.string()).optional(),
  note: z.string().optional(),
  source: z.string().optional(),
  quality: z
    .object({
      sha: z.string(),
      hash: z.string().regex(/^[a-f0-9]+$/i),
      brightness: z.number(),
      sharpness: z.number(),
    })
    .optional(),
});
const payload = z.object({
  op: z.string(),
  name: z.string().trim().min(1).max(100).optional(),
  id: z.uuid().optional(),
  role: z.enum(["editor", "viewer"]).optional(),
  text: z.string().trim().max(2000).optional(),
  rev: z.number().int().optional(),
  assets: z.array(asset).max(5000).optional(),
});
let db: DatabaseSync;
function init() {
  if (db) return;
  const folder =
    process.env.SCENE_TEAM_DIR || join(process.cwd(), "..", ".scene-team");
  mkdirSync(folder, { recursive: true });
  db = new DatabaseSync(join(folder, "rooms.db"));
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,owner TEXT UNIQUE,editor TEXT UNIQUE,viewer TEXT UNIQUE,name TEXT,revision INTEGER,assets TEXT,updated TEXT,activity INTEGER); CREATE TABLE IF NOT EXISTS images(room TEXT,id TEXT,bytes BLOB,PRIMARY KEY(room,id)); CREATE TABLE IF NOT EXISTS notes(room TEXT,id TEXT PRIMARY KEY,asset TEXT,author TEXT,body TEXT,created TEXT,resolved INTEGER); CREATE TABLE IF NOT EXISTS tasks(room TEXT,asset TEXT,person TEXT,PRIMARY KEY(room,asset)); CREATE TABLE IF NOT EXISTS presence(room TEXT,client TEXT,name TEXT,seen INTEGER,PRIMARY KEY(room,client))",
  );
}
const token = () => randomBytes(32).toString("hex");
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const fail = (error: string, status = 400) =>
  Response.json({ error }, { status });
const ok = (data: unknown) =>
  Response.json(data, { headers: { "Cache-Control": "private,no-store" } });
export async function POST(r: NextRequest) {
  const host = r.headers.get("host") || "";
  if (
    r.headers.get("origin") !==
    (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
      ? r.nextUrl.protocol
      : "https:") +
      "//" +
      host
  )
    return fail("Invalid origin", 403);
  if (localMode) {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host))
      return fail("Local access only", 403);
  } else if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !(await (await server()).auth.getUser()).data.user
  )
    return fail("Sign in required", 401);
  if (Number(r.headers.get("content-length")) > 12582912)
    return fail("Request larger than 12 MB", 413);
  const upload = r.headers.get("content-type") === "image/jpeg";
  const parsed = payload.safeParse(
    upload ? { op: "upload" } : await r.json().catch(() => null),
  );
  if (!parsed.success) return fail("Invalid project data");
  init();
  const p = parsed.data,
    now = new Date().toISOString();
  if (p.op === "create" && p.name) {
    const secret = token(),
      id = randomUUID();
    db.prepare("INSERT INTO rooms VALUES(?,?,?,?,?,1,'[]',?,0)").run(
      id,
      hash(secret),
      token(),
      token(),
      p.name,
      now,
    );
    return ok({ id, secret });
  }
  const key = hash(r.headers.get("x-team-key") || "");
  const lookup = () =>
    db
      .prepare(
        "SELECT id,name,revision,updated,owner,editor,activity FROM rooms WHERE owner=? OR editor=? OR viewer=?",
      )
      .get(key, key, key);
  const room = lookup();
  if (!room) return fail("Link expired or revoked", 403);
  const id = String(room.id),
    role =
      room.owner === key ? "owner" : room.editor === key ? "editor" : "viewer";
  const author =
    (r.headers.get("x-team-name") || "Guest")
      .replace(/[^a-zA-Z0-9 ._-]/g, "")
      .trim()
      .slice(0, 40) || "Guest";
  if (p.op === "watch") {
    const client = randomUUID();
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let last = "",
          closed = false;
        cleanup = () => {
          if (closed) return;
          closed = true;
          clearInterval(timer);
          clearTimeout(end);
          db.prepare("DELETE FROM presence WHERE client=?").run(client);
          try {
            controller.close();
          } catch {}
        };
        function tick() {
          if (r.signal.aborted) return cleanup();
          const current = lookup();
          if (!current) return cleanup();
          const t = Date.now();
          db.prepare("INSERT OR REPLACE INTO presence VALUES(?,?,?,?)").run(
            id,
            client,
            author,
            t,
          );
          db.prepare("DELETE FROM presence WHERE seen<?").run(t - 6000);
          const people = db
            .prepare("SELECT name FROM presence WHERE room=? ORDER BY client")
            .all(id)
            .map((p) => p.name);
          const data = JSON.stringify({
            revision: current.revision,
            activity: current.activity,
            people,
          });
          if (data !== last || t % 5000 < 1000) {
            controller.enqueue(new TextEncoder().encode(data + "\n"));
            last = data;
          }
        }
        const timer = setInterval(tick, 900),
          end = setTimeout(cleanup, 25000);
        r.signal.addEventListener("abort", cleanup, { once: true });
        tick();
      },
      cancel() {
        cleanup();
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-store,no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  }
  if (p.op === "read") {
    const assets = JSON.parse(
      String(db.prepare("SELECT assets FROM rooms WHERE id=?").get(id)!.assets),
    );
    return ok({
      role,
      project: {
        id,
        name: room.name,
        revision: room.revision,
        updated_at: room.updated,
        assets,
      },
      notes: db
        .prepare("SELECT * FROM notes WHERE room=? ORDER BY created")
        .all(id),
      tasks: db.prepare("SELECT * FROM tasks WHERE room=?").all(id),
    });
  }
  if (p.op === "image" && p.id) {
    const item = db
      .prepare("SELECT bytes FROM images WHERE room=? AND id=?")
      .get(id, p.id);
    if (!item) return fail("Missing image", 404);
    return new Response(new Uint8Array(item.bytes as Uint8Array), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private,no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (role === "viewer") return fail("Read only", 403);
  if (upload) {
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (
      bytes.length > 10485760 ||
      bytes[0] !== 255 ||
      bytes[1] !== 216 ||
      bytes[2] !== 255
    )
      return fail("JPEG up to 10 MB required");
    const path = randomUUID();
    db.prepare("INSERT INTO images VALUES(?,?,?)").run(id, path, bytes);
    return ok({ path });
  }
  if (p.op === "save" && p.assets && p.rev) {
    const paths = new Set(
      db
        .prepare("SELECT id FROM images WHERE room=?")
        .all(id)
        .map((f) => f.id),
    );
    if (p.assets.some((f) => !paths.has(f.path)))
      return fail("Image unavailable");
    const result = db
      .prepare(
        "UPDATE rooms SET revision=revision+1,assets=?,updated=? WHERE id=? AND revision=?",
      )
      .run(JSON.stringify(p.assets), now, id, p.rev);
    if (!result.changes)
      return fail(
        "A teammate saved first. Your draft remains open. Download it before reloading.",
        409,
      );
    return ok({ revision: p.rev + 1, updated_at: now });
  }
  if (p.op === "invite" && role === "owner" && p.role) {
    const secret = token();
    db.prepare(
      p.role === "editor"
        ? "UPDATE rooms SET editor=? WHERE id=?"
        : "UPDATE rooms SET viewer=? WHERE id=?",
    ).run(hash(secret), id);
    return ok({ secret });
  }
  if (p.op === "rotate" && role === "owner") {
    db.prepare("UPDATE rooms SET editor=?,viewer=? WHERE id=?").run(
      token(),
      token(),
      id,
    );
    return ok({ ok: true });
  }
  if (p.op === "remove" && role === "owner") {
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const table of ["notes", "tasks", "presence", "images"])
        db.prepare("DELETE FROM " + table + " WHERE room=?").run(id);
      db.prepare("DELETE FROM rooms WHERE id=?").run(id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return ok({ ok: true });
  }
  if (p.op === "comment" && p.text)
    db.prepare("INSERT INTO notes VALUES(?,?,?,?,?,?,0)").run(
      id,
      randomUUID(),
      p.id || "",
      author,
      p.text,
      now,
    );
  else if (p.op === "resolve" && p.id)
    db.prepare(
      "UPDATE notes SET resolved=1-resolved WHERE id=? AND room=?",
    ).run(p.id, id);
  else if (p.op === "assign" && p.id)
    db.prepare("INSERT OR REPLACE INTO tasks VALUES(?,?,?)").run(
      id,
      p.id,
      (p.text || "").slice(0, 40),
    );
  else return fail("Action unavailable", 403);
  db.prepare("UPDATE rooms SET activity=activity+1 WHERE id=?").run(id);
  return ok({ ok: true });
}
