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
