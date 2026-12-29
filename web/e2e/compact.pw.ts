import { test, expect } from "@playwright/test";

test("compact caption uses ONNX and handles an empty detection list", async ({
  page,
}) => {
  let runs = 0;
  const unsupported: string[] = [];
  await page.route("**/api/inference/model", (route) =>
    route.fulfill({ json: { model: "onnx", capabilities: { compact: true } } }),
  );
  await page.route("**/api/inference/caption", (route) => {
    unsupported.push(route.request().url());
    return route.abort();
  });
  await page.route("**/api/inference/detect", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      model: "onnx",
      object: "",
    });
    return route.fulfill({
      json: {
        objects: runs++
          ? [{ label: "car", x_min: 0.1, x_max: 0.2, y_min: 0.4, y_max: 0.6 }]
          : [],
      },
    });
  });
  await page.goto("/analysis");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles("public/alpine.webp");
  await page.getByRole("button", { name: "Caption", exact: true }).click();
  await expect(page.getByText(/Uses YOLO26n detections/)).toBeVisible();
  await expect(page.getByText("BLIP")).toHaveCount(0);
  const run = page.getByRole("button", { name: /Run CAPTION Analysis/i });
  await run.click();
  await expect(page.getByText(/The image is mostly/)).toBeVisible();
  await page.getByRole("button", { name: "long", exact: true }).click();
  await run.click();
  await expect(page.getByText(/a car.*on the left/)).toBeVisible();
  expect(unsupported).toEqual([]);
  await page.getByRole("button", { name: "Query", exact: true }).click();
  await expect(page.getByRole("button", { name: /Run QUERY/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Segment/ })).toBeDisabled();
});

test("point markers follow the displayed image and reset on a new search", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1360, height: 820 });
  await page.route("**/api/inference/model", (route) =>
    route.fulfill({ json: { capabilities: { compact: true } } }),
  );
  await page.route("**/api/inference/point", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      object: "blue car",
      model: "onnx",
    });
    return route.fulfill({
      json: {
        points: [
          { x: 0.35, y: 0.68, label: "car" },
          { x: 0.7, y: 0.52, label: "car" },
        ],
      },
    });
  });
  await page.goto("/analysis");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles("public/alpine.webp");
  await page.getByRole("button", { name: "Point", exact: true }).click();
  const search = page.getByPlaceholder(/locate points/);
  await search.fill("bicycle");
  await expect(page.getByText("Suggested Matching Classes")).toHaveCount(0);
  await search.fill("blue car");
  await page.getByRole("button", { name: /Run POINT/ }).click();
  const pins = page.locator(".scene-pin");
  await expect(pins).toHaveCount(2);
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: 820 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect
      .poll(async () => {
        const box = await page.getByAltText("analysis target").boundingBox();
        const pin = await pins.first().boundingBox();
        return Math.max(
          Math.abs(pin!.x + pin!.width / 2 - box!.x - box!.width * 0.35),
          Math.abs(pin!.y + pin!.height / 2 - box!.y - box!.height * 0.68),
        );
      })
      .toBeLessThan(2);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: testInfo.outputPath("studio" + width + ".jpg"),
    });
  }
  await page.getByRole("button", { name: "3D view" }).click();
  await expect(page.locator(".lab-stage")).toHaveClass(/raised/);
  await page.getByRole("button", { name: "Labels", exact: true }).click();
  await expect(pins).toHaveCount(0);
  await page.getByRole("button", { name: "Labels", exact: true }).click();
  await expect(pins).toHaveCount(2);
  await search.fill("red car");
  await expect(pins).toHaveCount(0);
});
