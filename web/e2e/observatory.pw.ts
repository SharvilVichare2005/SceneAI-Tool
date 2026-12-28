import { test, expect } from "@playwright/test";
test.skip(!process.env.SCENE_LIVE, "Local API required");
test("Observatory layers, keyboard and live split comparison", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:3000/");
  await expect(page.locator(".photons")).toBeAttached({ timeout: 15000 });
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Layers/ })
    .click();
  await expect(page.locator(".exploded .prediction")).toHaveCount(4);
  await page.screenshot({ path: "../images/observatory-layers.png" });
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const split = page.getByLabel("Compare detections");
  await expect(split).toBeVisible({ timeout: 55000 });
  await split.fill("68");
  await expect(page.locator(".side1 .prediction").first()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator(".photo").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "../images/observatory-mobile.png" });
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});
