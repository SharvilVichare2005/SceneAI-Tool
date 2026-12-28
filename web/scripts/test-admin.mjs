import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { once } from "node:events";
const dir = mkdtempSync(join(tmpdir(), "scene-access-"));
const owner = "owner@example.com",
  password = randomUUID();
const baseURL = "http://127.0.0.1:3179";
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3179"],
  {
    env: {
      ...process.env,
      ADMIN_EMAIL: owner,
      SCENE_AUTH_DIR: dir,
      SCENE_MAIL_MODE: "preview",
      NEXT_PUBLIC_SCENE_LOCAL: "1",
    },
    stdio: "inherit",
  },
);
let browser;
try {
  for (let n = 0; n < 50; n++) {
    if (server.exitCode !== null) throw Error("Test server failed");
    if (
      await fetch(baseURL + "/api/health")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  browser = await chromium.launch({
    channel: process.env.CI ? undefined : "chrome",
  });
  const page = await browser.newPage({ baseURL });
  page.setDefaultTimeout(8000);
  const call = (p, data) =>
    p.request.post("/api/local-auth", {
      headers: { Origin: baseURL, "x-scene": "local" },
      data,
    });
  await page.goto("/admin");
  await page.waitForURL("**/login/admin");
  assert.equal((await call(page, { op: "members" })).status(), 403);
  await page.goto("/login");
  await page.getByRole("link", { name: /Open admin portal/ }).click();
  await page.waitForURL("**/login/admin");
  assert(
    await page
      .getByRole("button", { name: "Continue with Google" })
      .isDisabled(),
  );
  async function register(email) {
    const p = await browser.newPage({ baseURL });
    const r = await call(p, { op: "signup", email, password });
    assert.equal(r.status(), 200);
    const mail = readFileSync(
      join(
        dir,
        "mail",
        createHash("sha256").update(email).digest("hex") + ".txt",
      ),
      "utf8",
    );
    const link = mail.match(/#verify=([\w-]{43})/)[1];
    const result = await call(p, { op: "verify", link });
    assert.equal(result.status(), 200);
    return [p, (await result.json()).user];
  }
  const [other, user] = await register("member@example.com");
  assert.equal((await call(other, { op: "members" })).status(), 403);
  await other.goto("/admin");
  assert(other.url().includes("denied=1"));
  const [admin, root] = await register(owner);
  assert.equal(root.role, "admin");
  assert.equal(
    (await call(admin, { op: "role", id: root.id, role: "user" })).status(),
    403,
  );
  await page.getByPlaceholder("Email address").fill(owner);
  await page.getByPlaceholder("Password", { exact: true }).fill(password);
  await page.locator("form button.cta").click();
  await page.waitForURL("**/admin");
  await page.getByText("Elevate to Admin").click();
  await page.getByText("Demote to Annotator").waitFor();
  assert.equal((await call(other, { op: "members" })).status(), 200);
  assert.equal(
    (await call(other, { op: "role", id: root.id, role: "user" })).status(),
    403,
  );
  await page.getByText("Demote to Annotator").click();
  await page.getByText("Elevate to Admin").waitFor();
  assert.equal((await call(other, { op: "members" })).status(), 403);
  console.log(
    "Admin access, sign-in, role transitions and local Google state passed",
  );
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    const ended = once(server, "exit");
    server.kill();
    await ended;
  }
  rmSync(dir, { recursive: true, force: true });
}
