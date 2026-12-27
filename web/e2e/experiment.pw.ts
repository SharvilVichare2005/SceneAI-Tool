import { test, expect } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";
import { readFile } from "node:fs/promises";
test.skip(!process.env.SCENE_LIVE, "Requires the local running API");
test("prepare and evaluate reviewed images", async ({ page }) => {
  test.setTimeout(100000);
  const c = (name: string) =>
    page.getByRole("button", { name, exact: true }).first();
  await page.goto("http://127.0.0.1:3000/datasets");
  await page.getByPlaceholder("New project name").fill("Street scenes");
  await c("Create project").click();
  const files = ["bus.jpg", "zidane.jpg"];
  await page
    .locator("input[type=file]")
    .setInputFiles(
      files.map(
        (f) => "../server/.venv/Lib/site-packages/ultralytics/assets/" + f,
      ),
    );
  await c("Prepare").click();
  const coco = {
    images: files.map((file_name, id) => ({
      file_name,
      id,
      width: id ? 1280 : 810,
      height: id ? 720 : 1080,
    })),
    categories: [{ id: 1, name: "person" }],
    annotations: files.map((_, image_id) => ({
      image_id,
      category_id: 1,
      bbox: [100, 100, 120, 230],
    })),
  };
  page.once("dialog", (d) => d.accept());
  await page
    .getByLabel("COCO annotations")
    .setInputFiles({
      name: "labels.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(coco)),
    });
  await expect(page.getByText(/2 added/)).toBeVisible();
  await page.getByLabel("Approved images only").uncheck();
  await page.getByLabel(/Test ·/).press("Home");
  await page.getByLabel(/Add mirrored/).check();
  const zip = page.waitForEvent("download");
  await c("Download training ZIP").click();
  const archive = unzipSync(await readFile(await (await zip).path()));
  expect(JSON.parse(strFromU8(archive["manifest.json"])).images).toHaveLength(
    3,
  );
  expect(Object.keys(archive).filter((n) => n.includes("-flip"))).toHaveLength(
    2,
  );
  await c("Evaluate").click();
  await page.getByLabel("Include unapproved labels").check();
  await c("Run evaluation").click();
  await expect(page.getByText("Class performance")).toBeVisible({
    timeout: 30000,
  });
  await page.locator(".lab img").first().waitFor();
  await page.setViewportSize({ width: 1460, height: 1040 });
  await page.getByText("Inspect images").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "../images/evaluation.png" });
  await page
    .getByRole("button", { name: /extra.*missed/ })
    .first()
    .click();
  await expect(page.locator("canvas").first()).toBeVisible();
});
