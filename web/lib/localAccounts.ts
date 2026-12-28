import { DatabaseSync } from "node:sqlite";
import {
  randomBytes,
  createHash,
  scrypt,
  timingSafeEqual,
  randomInt,
  randomUUID,
} from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  previewMode,
  renderMail,
  sendVerification,
  type Purpose,
} from "./verificationMail";

const folder =
  process.env.SCENE_AUTH_DIR || join(process.cwd(), "..", ".scene-auth");
let connection: DatabaseSync | undefined;
export function accounts() {
  if (connection) return connection;
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(folder, "accounts.db"));
  db.exec(`
 PRAGMA journal_mode=WAL;
 PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,verified INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS admins(uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,uid TEXT REFERENCES users(id),expires INTEGER);
 CREATE TABLE IF NOT EXISTS challenges(uid TEXT PRIMARY KEY REFERENCES users(id),purpose TEXT,link TEXT UNIQUE,code TEXT,sent INTEGER,attempts INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS limits(key TEXT PRIMARY KEY,expires INTEGER,hits INTEGER);
 CREATE TABLE IF NOT EXISTS items(uid TEXT REFERENCES users(id),kind TEXT,id TEXT,value TEXT,PRIMARY KEY(uid,kind,id));
 `);
  connection = db;
  return db;
}
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const secret = () => randomBytes(32).toString("base64url");
export function passwordHash(password: string, salt = randomBytes(16)) {
  return new Promise<string>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else
        resolve(
          [
            "scrypt",
            16384,
            8,
            1,
            salt.toString("base64url"),
            key.toString("base64url"),
          ].join("$"),
        );
    }),
  );
}
export async function matches(password: string, stored?: string) {
  const salt = stored?.split("$")[4];
  const actual = await passwordHash(
    password,
    salt ? Buffer.from(salt, "base64url") : undefined,
  );
  return (
    !!stored &&
    actual.length === stored.length &&
    timingSafeEqual(Buffer.from(actual), Buffer.from(stored))
  );
}
export function allowed(key: string, max: number) {
  const db = accounts(),
    now = Date.now();
  db.prepare("DELETE FROM limits WHERE expires<=?").run(now);
  const row = db
    .prepare(
      "INSERT INTO limits VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET hits=hits+1 RETURNING hits",
    )
    .get(digest(key), now + 600000);
  return Number(row?.hits) <= max;
}
export type Account = {
  id: string;
  email: string;
  password: string;
  verified: number;
};
export async function deliver(user: Account, purpose: Purpose, origin: string) {
  const db = accounts(),
    link = secret(),
    code = randomInt(100000, 1000000).toString(),
    now = Date.now();
  if (
    !db
      .prepare(
        "INSERT INTO challenges VALUES(?,?,?,?,?,0) ON CONFLICT(uid) DO UPDATE SET purpose=excluded.purpose,link=excluded.link,code=excluded.code,sent=excluded.sent,attempts=0 WHERE challenges.sent<=? OR challenges.purpose<>excluded.purpose",
      )
      .run(
        user.id,
        purpose,
        digest(link),
        digest(user.id + code),
        now,
        now - 60000,
      ).changes
  )
    return;
  const message = renderMail(origin, purpose, link, code);
  try {
    if (!previewMode()) {
      await sendVerification(user.email, message);
    } else {
      mkdirSync(join(folder, "mail"), { recursive: true, mode: 0o700 });
      writeFileSync(
        join(folder, "mail", digest(user.email) + ".txt"),
        "To: " + user.email + "\n" + message.text,
        { mode: 0o600 },
      );
    }
  } catch {
    db.prepare("DELETE FROM challenges WHERE link=?").run(digest(link));
    throw Error("Mail delivery failed");
  }
}
export function register(email: string, password: string) {
  const db = accounts();
  db.prepare(
    "INSERT INTO users(id,email,password) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING",
  ).run(randomUUID(), email, password);
}

export function localOwner(email: string) {
  return email.toLowerCase() === process.env.ADMIN_EMAIL?.trim().toLowerCase();
}
export function localAdmin(u: Pick<Account, "id" | "email" | "verified">) {
  return Boolean(
    u.verified &&
    (localOwner(u.email) ||
      accounts().prepare("SELECT 1 FROM admins WHERE uid=?").get(u.id)),
  );
}
