import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { readFileSync, readdirSync } from "node:fs";
test.skip(!process.env.SCENE_ACCOUNTS, "Requires a local-mode build");
test("Axiom accounts verify once, isolate projects, reset and revoke sessions", async ({
  browser,
}, info) => {
  test.setTimeout(90000);
  const root = info.outputPath("accounts"),
    mail = join(root, "mail");
  const origin = "http://127.0.0.1:3157";
  const server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "3157",
    ],
    {
      windowsHide: true,
      env: {
        ...process.env,
        SCENE_AUTH_DIR: root,
        SCENE_MAIL_MODE: "preview",
        SCENE_SMTP_URL: "",
      },
    },
  );
  try {
    await expect
      .poll(
        () =>
          fetch(origin)
            .then((r) => r.status)
            .catch(() => 0),
        { timeout: 15000 },
      )
      .toBe(200);
    const a = await browser.newPage(),
      b = await browser.newPage();
    const email = "sample@example.test",
      password = "local-test-password";
    const preview = () =>
      readFileSync(join(mail, readdirSync(mail)[0]), "utf8");
    const link = () =>
      preview()
        .split("\n")
        .find((x) => x.startsWith(origin))!;
    const call = (page: typeof a, body: object) =>
      page.evaluate(async (body) => {
        const r = await fetch("/api/local-auth", {
          method: "POST",
          headers: { "x-scene": "local", "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        return { status: r.status, ...(await r.json()) };
      }, body);
    await a.goto(origin + "/login");
    await a.getByRole("button", { name: "Sign up", exact: true }).click();
    await a.getByPlaceholder("Email address").fill(email);
    await a.getByPlaceholder("Password", { exact: true }).fill(password);
    await a.locator("form .cta").click();
    await expect(a.getByRole("status")).toContainText("preview");
    const verify = link();
    await b.goto(origin + "/login");
    expect((await call(b, { op: "login", email, password })).status).toBe(400);
    await a.goto(verify);
    await expect(a.getByPlaceholder("New project name")).toBeVisible();
    expect(
      (await call(b, { op: "verify", link: verify.split("=")[1] })).status,
    ).toBe(410);
    const uid = (await call(a, { op: "session" })).user.id;
    const store = { op: "store", uid, kind: "projects", action: "list" };
    await a.getByPlaceholder("New project name").fill("Private project");
    await a.getByRole("button", { name: "Create project" }).click();
    await expect(
      a.getByRole("heading", { name: "Private project" }),
    ).toBeVisible();
    expect((await call(a, store)).value[0].name).toBe("Private project");
    expect((await call(b, store)).status).toBe(401);
    expect((await call(b, { op: "login", email, password })).status).toBe(200);
    const sid = (await b.context().cookies()).find(
      (c) => c.name === "scene_local_sid",
    );
    expect(sid?.httpOnly).toBe(true);
    await call(b, { op: "logout" });
    await call(b, { op: "reset", email });
    await b.goto(link());
    await b.getByPlaceholder("New password").fill(password + "2");
    await b.locator("form .cta").click();
    await expect(b.getByPlaceholder("New project name")).toBeVisible();
    expect((await call(a, store)).status).toBe(401);
    expect((await call(a, { op: "login", email, password })).status).toBe(401);
    await call(a, { op: "magic", email });
    const code = preview().match(/code: (\d{6})/)![1];
    await a.goto(origin + "/login#code");
    await a.getByPlaceholder("Email address").fill(email);
    await a.getByPlaceholder("6 digits").fill(code);
    await a.locator("form .cta").click();
    await expect(a.getByPlaceholder("New project name")).toBeVisible();
    expect((await call(a, { op: "verify", email, code })).status).toBe(410);
    const other = "second@example.test";
    await call(a, { op: "signup", email: other, password });
    const second = readdirSync(mail)
      .map((file) => readFileSync(join(mail, file), "utf8"))
      .find((body) => body.includes(other))!;
    const session = await call(a, {
      op: "verify",
      email: other,
      code: second.match(/code: (\d{6})/)![1],
    });
    expect(session.user.id).not.toBe(uid);
    expect((await call(a, store)).status).toBe(401);
    expect((await call(a, { ...store, uid: session.user.id })).value).toEqual(
      [],
    );
    await a.close();
    await b.close();
  } finally {
    server.kill();
  }
});
