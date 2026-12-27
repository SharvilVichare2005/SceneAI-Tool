import { test, expect } from "@playwright/test";
test.skip(!process.env.SCENE_LIVE, "Requires a local inference server");
test("upload, select an object and export its SAM polygon", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("http://127.0.0.1:3000/");
  await page.locator("input[type=file]").setInputFiles("public/alpine.webp");
  await expect(page.getByText(/detections · YOLO/)).toBeVisible({
    timeout: 30000,
  });
  await page.getByRole("button", { name: "Segment", exact: true }).click();
  const el = page.locator(".photo");
  const r = await el.boundingBox();
  await el.click({ position: { x: r!.width * 0.69, y: r!.height * 0.29 } });
  await expect(page.locator(".photo polygon")).toBeVisible({ timeout: 40000 });
  const download = page.waitForEvent("download");
  await page.getByLabel("Export predictions").click();
  const { readFile } = await import("node:fs/promises");
  const data = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  expect(data.normalizedPolygon.length).toBeGreaterThan(3);
});
