import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { previewMode } from "@/lib/verificationMail";
import { localMode } from "@/lib/local";
import {
  accounts,
  localAdmin,
  localOwner,
  allowed,
  deliver,
  digest,
  matches,
  passwordHash,
  register,
  secret,
  type Account,
} from "@/lib/localAccounts";
export const runtime = "nodejs";
const cookie = "scene_local_sid";
const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error: string, status = 400) => reply({ error }, status);
const account = (u: Account) => ({
  id: u.id,
  email: u.email,
  name: u.email.split("@")[0],
  role: localAdmin(u) ? "admin" : "user",
});
const schema = z.object({
  op: z.enum([
    "members",
    "role",
    "session",
    "logout",
    "login",
    "signup",
    "resend",
    "magic",
    "verify",
    "reset",
    "change",
    "store",
  ]),
  email: z.string().trim().toLowerCase().max(254).optional(),
  password: z.string().max(256).optional(),
  code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  link: z
    .string()
    .regex(/^[\w-]{43}$/)
    .optional(),
  kind: z.enum(["projects", "images"]).optional(),
  action: z.enum(["get", "list", "put"]).optional(),
  id: z.string().max(300).optional(),
  value: z.unknown().optional(),
  role: z.enum(["admin", "user"]).optional(),
  uid: z.string().optional(),
});
export async function POST(r: NextRequest) {
  const host = r.headers.get("host") || "",
    origin = r.nextUrl.protocol + "//" + host;
  if (!localMode || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host))
    return fail("Local access only", 403);
  if (
    r.headers.get("origin") !== origin ||
    r.headers.get("x-scene") !== "local"
  )
    return fail("Invalid origin", 403);
  if (Number(r.headers.get("content-length")) > 16000000)
    return fail("Request too large", 413);
  const parsed = schema.safeParse(await r.json().catch(() => null));
  if (!parsed.success) return fail("Check your input");
  const { op, email, password, code, link, kind, action, id, value, uid } =
    parsed.data;
  const db = accounts(),
    now = Date.now(),
    hash = digest(r.cookies.get(cookie)?.value || "");
  const options = {
    httpOnly: true,
    secure: r.nextUrl.protocol === "https:",
    sameSite: "strict" as const,
    path: "/",
  };
  const current = db
    .prepare(
      "SELECT users.* FROM sessions JOIN users ON uid=users.id WHERE hash=? AND expires>?",
    )
    .get(hash, now) as Account | undefined;
  if (op === "session")
    return reply({ user: current ? account(current) : null });
  if (op === "members" || op === "role") {
    if (!current || !localAdmin(current))
      return fail("Admin access required", 403);
    if (op === "members") {
      const users = db
        .prepare(
          "SELECT id,email,verified FROM users WHERE verified=1 ORDER BY email",
        )
        .all();
      return reply({
        users: users.map((u) => ({
          ...account(u as Account),
          owner: localOwner(String(u.email)),
        })),
      });
    }
    const target = db
      .prepare("SELECT id,email FROM users WHERE id=? AND verified=1")
      .get(id || "");
    if (!target || !parsed.data.role || !id) return fail("Invalid member");
    if (id === current.id || localOwner(String(target.email)))
      return fail("Protected account", 403);
    db.prepare(
      parsed.data.role === "admin"
        ? "INSERT OR IGNORE INTO admins(uid) VALUES(?)"
        : "DELETE FROM admins WHERE uid=?",
    ).run(id);
    return reply({ ok: true });
  }
  if (op === "logout") {
    db.prepare("DELETE FROM sessions WHERE hash=?").run(hash);
    const res = reply({ user: null });
    res.cookies.set(cookie, "", { ...options, maxAge: 0 });
    return res;
  }
  if (op === "store") {
    if (!current || current.id !== uid)
      return fail("Session changed. Reload to continue.", 401);
    if (!kind || !action) return fail("Missing storage type");
    if (action === "list" && kind === "projects")
      return reply({
        value: db
          .prepare("SELECT value FROM items WHERE uid=? AND kind=?")
          .all(uid, kind)
          .map((row) => JSON.parse(String(row.value))),
      });
    if (!id) return fail("Missing key");
    if (action === "get") {
      const row = db
        .prepare("SELECT value FROM items WHERE uid=? AND kind=? AND id=?")
        .get(uid, kind, id);
      return row
        ? reply({ value: JSON.parse(String(row.value)) })
        : fail("Item not found", 404);
    }
    if (action !== "put" || value === undefined)
      return fail("Invalid operation");
    db.prepare(
      "INSERT INTO items VALUES(?,?,?,?) ON CONFLICT(uid,kind,id) DO UPDATE SET value=excluded.value",
    ).run(uid, kind, id, JSON.stringify(value));
    return reply({});
  }
  if (
    !allowed("global", 120) ||
    !allowed("email:" + (email || digest(link || "")), 20)
  )
    return fail("Too many attempts. Try again in ten minutes.", 429);
  function login(user: Account) {
    const token = secret(),
      ttl = 604800;
    db.prepare("DELETE FROM sessions WHERE hash=? OR expires<=?").run(
      hash,
      Date.now(),
    );
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
      digest(token),
      user.id,
      Date.now() + ttl * 1000,
    );
    const res = reply({ user: account(user) });
    res.cookies.set(cookie, token, {
      ...options,
      ...(r.cookies.get("scene_session")?.value === "1" ? {} : { maxAge: ttl }),
    });
    return res;
  }
  if (op === "verify" || op === "change") {
    if (!link && (!email || !code)) return fail("Enter the six-digit code");
    if (op === "change" && (!password || password.length < 12))
      return fail("Use at least 12 characters");
    const next = op === "change" ? await passwordHash(password!) : null;
    const user = db
      .prepare(
        "SELECT users.*,purpose,link,code FROM users JOIN challenges ON uid=users.id WHERE sent>? AND attempts<5 AND " +
          (link ? "link=?" : "email=?"),
      )
      .get(Date.now() - 1800000, link ? digest(link) : email!) as
      (Account & { purpose: string; link: string; code: string }) | undefined;
    const invalid = () =>
      fail("Invalid or expired link or code. Request another one.", 410);
    if (!user || (user.purpose === "reset") !== (op === "change"))
      return invalid();
    if (!link && user.code !== digest(user.id + code)) {
      db.prepare("UPDATE challenges SET attempts=attempts+1 WHERE uid=?").run(
        user.id,
      );
      return invalid();
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      if (
        !db.prepare("DELETE FROM challenges WHERE link=?").run(user.link)
          .changes
      ) {
        db.exec("ROLLBACK");
        return invalid();
      }
      db.prepare(
        "UPDATE users SET verified=1,password=coalesce(?,password) WHERE id=?",
      ).run(next, user.id);
      if (next) db.prepare("DELETE FROM sessions WHERE uid=?").run(user.id);
      const res = login({ ...user, verified: 1 });
      db.exec("COMMIT");
      return res;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (!email || !z.email().safeParse(email).success)
    return fail("Enter a valid email");
  if (op === "signup") {
    if (!password || password.length < 12)
      return fail("Use at least 12 characters");
    register(email, await passwordHash(password));
  }
  const user = db.prepare("SELECT * FROM users WHERE email=?").get(email) as
    Account | undefined;
  const sent = () => reply({ preview: previewMode() });
  try {
    if (op === "login" || op === "signup" || op === "resend") {
      const valid = await matches(password || "", user?.password);
      if (!user || !valid)
        return op === "signup"
          ? sent()
          : fail("Invalid email or password", 401);
      if (user.verified) return op === "login" ? login(user) : sent();
      await deliver(user, "verify", origin);
      if (op === "login")
        return fail(
          "Verify your email first. A verification link was requested.",
        );
    } else if (user?.verified) await deliver(user, op, origin);
    return sent();
  } catch {
    return fail("Unable to deliver verification email", 503);
  }
}
