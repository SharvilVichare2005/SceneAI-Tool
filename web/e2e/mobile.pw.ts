import { test, expect } from "@playwright/test";

test.skip(!process.env.SCENE_MOBILE, "Needs Expo on 8097 in standalone mode");
test("create, import and review on a phone viewport", async ({ browser }) => {
  test.setTimeout(210000);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto("http://127.0.0.1:8097/", { timeout: 150000 });
  await expect(page.getByPlaceholder("New project name")).toBeVisible({
    timeout: 50000,
  });
  await page.getByPlaceholder("New project name").fill("Street signs");
  await page.getByText("Create project", { exact: true }).click();
  const choose = page.waitForEvent("filechooser");
  await page.getByText("Add image", { exact: true }).click();
  await (
    await choose
  ).setFiles("../server/.venv/Lib/site-packages/ultralytics/assets/bus.jpg");
  await page.getByText("Approve", { exact: true }).click();
  await expect(page.getByText("Undo", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText("Street signs", { exact: true }).click();
  await expect(page.getByText("Undo", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByText("Analyze", { exact: true }).click();
  await page.waitForURL("**/analysis?assetPath=*");
  await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(
    page.getByText("Projects", { exact: true }).last(),
  ).toBeVisible();
  await page.close();
});
