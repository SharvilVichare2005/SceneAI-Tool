import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("review, export and restore results without repeating inference", async ({
  page,
}) => {
  await page.route("**/api/inference/model", (r) =>
    r.fulfill({
      json: { capabilities: { compact: true, segment: true, paddle: true } },
    }),
  );
  const box = {
    label: "car",
    confidence: 0.75,
    x_min: 0.15,
    x_max: 0.3,
    y_min: 0.25,
    y_max: 0.45,
  };
  const scores: number[] = [];
  await page.route("**/api/inference/detect", (r) => {
    scores.push(r.request().postDataJSON().conf);
    return r.fulfill({ json: { objects: [box] } });
  });
  await page.route("**/api/inference/point", (r) =>
    r.fulfill({ json: { points: [{ x: 0.2, y: 0.2, label: "car" }] } }),
  );
  await page.route("**/api/inference/segment", (r) =>
    r.fulfill({ json: { path: "M 0 0 L 1 0 L 1 1 Z", bbox: box } }),
  );
  await page.goto("/analysis");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles("public/alpine.webp");
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const edit = () => click("Correct result");
  const apply = () => click("Apply corrections");
  const mark = (x: number, y: number) =>
    page.getByLabel("Correction canvas").click({ position: { x, y } });
  await page.getByRole("slider").press("ArrowRight");
  await click("Run DETECT Analysis");
  await edit();
  expect(scores).toEqual([0.25]);
  await page.getByLabel("Label 1", { exact: true }).fill("bike");
  await page.getByLabel("New label").fill("person");
  await mark(40, 40);
  await mark(100, 140);
  await apply();
  const dl = page.waitForEvent("download");
  await click("Export review");
  const json = JSON.parse(await readFile(await (await dl).path(), "utf8"));
  expect(json.original.objects[0].label).toBe("car");
  expect(json.reviewed.objects.map((b: { label: string }) => b.label)).toEqual([
    "bike",
    "person",
  ]);
  expect(json.reviewed.objects[0].confidence).toBeUndefined();
  await edit();
  await click("Restore original");
  await apply();
  await expect(page.getByText("1 object identified")).toBeVisible();
  expect(scores).toHaveLength(1);
  await click("Point");
  await page.getByPlaceholder(/locate points/).fill("car");
  await click("Run POINT Analysis");
  await edit();
  await click("Remove 1");
  await mark(100, 70);
  await apply();
  await expect(page.locator(".scene-pin")).toHaveCount(1);
  await click("Segment");
  await page.getByPlaceholder(/to segment/).fill("car");
  await click("Run SEGMENT Analysis");
  await edit();
  await mark(40, 40);
  await mark(100, 40);
  await mark(65, 100);
  await apply();
  await expect(page.getByText(/Edited for this image/)).toBeVisible();
  await click("Caption");
  await click("Run CAPTION Analysis");
  await edit();
  await page.getByLabel("Corrected text").fill("Two cyclists.");
  await apply();
  await expect(page.getByText("Two cyclists.", { exact: true })).toBeVisible();
});
