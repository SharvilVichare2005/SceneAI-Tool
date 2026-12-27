import { test, expect } from "@playwright/test";
test.skip(!process.env.SCENE_LIVE, "Local app required");
test("two sessions share, assign, edit, reject stale writes and revoke access", async ({
  browser,
}) => {
  test.setTimeout(95000);
  const a = await browser.newPage(),
    b = await browser.newPage();
  const base = "http://127.0.0.1:3000";
  for (const page of [a, b])
    page.on("pageerror", (err) => console.log(err.message));
  await a.goto(base + "/datasets");
  await a.getByPlaceholder("New project name").fill("Team QA");
  await a.getByRole("button", { name: "Create project" }).click();
  await a
    .locator("input[type=file]")
    .setInputFiles(
      "../server/.venv/Lib/site-packages/ultralytics/assets/bus.jpg",
    );
  await expect(a.locator("canvas").first()).toBeVisible();
  a.once("dialog", (d) => d.accept());
  await a.getByText("Share project", { exact: true }).click();
  await a
    .getByText("New editor link", { exact: true })
    .click({ timeout: 20000 });
  const field = a.getByLabel("Invite link");
  await expect(field).toBeVisible();
  const link = await field.inputValue();
  await b.goto(link);
  await expect(b.getByText("2 online")).toBeVisible({ timeout: 12000 });
  await b.getByPlaceholder("Add a comment").fill("Review the bus");
  await b.getByLabel("Send comment").click();
  await expect(a.getByText("Review the bus")).toBeVisible({ timeout: 8000 });
  await a.getByLabel("Assigned to").fill("Taylor");
  await a.getByLabel("Assigned to").blur();
  await expect(b.getByLabel("Assigned to")).toHaveValue("Taylor", {
    timeout: 8000,
  });
  await b.getByRole("button", { name: "Approve", exact: true }).first().click();
  await expect(a.getByText("approved", { exact: true })).toBeVisible({
    timeout: 8000,
  });
  const send = (body: object, key = link) =>
    b.evaluate(
      async ({ link, body }) =>
        (
          await fetch("/api/team", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-team-key": link.split("#team=")[1],
            },
            body: JSON.stringify(body),
          })
        ).status,
      { link: key, body },
    );
  expect(await send({ op: "save", rev: 1, assets: [] })).toBe(409);
  await a.getByText("New viewer link", { exact: true }).click();
  await expect(field).not.toHaveValue(link);
  const viewer = await field.inputValue();
  expect(await send({ op: "read" }, viewer)).toBe(200);
  expect(await send({ op: "save", rev: 1, assets: [] }, viewer)).toBe(403);
  await a.getByRole("button", { name: "Revoke links" }).click();
  await expect(b.getByText(/Link expired or revoked/)).toBeVisible({
    timeout: 9000,
  });
  expect(await send({ op: "read" })).toBe(403);
  await a.getByText("Project controls").click();
  a.once("dialog", (d) => d.accept());
  await a.getByText("Delete shared copy").click();
  await expect(a.getByPlaceholder("New project name")).toBeVisible();
  await a.close();
  await b.close();
});
