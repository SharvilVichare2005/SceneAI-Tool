import { test, expect } from "@playwright/test";
test.skip(
  !process.env.SCENE_LIVE,
  "Requires a running local API and local workspace",
);
test("create, upload, detect, review, export and reopen", async ({
  browser,
}) => {
  test.setTimeout(90000);
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto("http://127.0.0.1:3000/");
  await page
    .locator("input[type=file]")
    .setInputFiles(
      "../server/.venv/Lib/site-packages/ultralytics/assets/bus.jpg",
    );
  await expect(
    page.getByRole("status").filter({ hasText: /[1-9]\d* detections/ }),
  ).toBeVisible({ timeout: 20000 });
  await page.getByText("Open workspace").click();
  await page.getByPlaceholder("New project name").fill("Smoke");
  await page.getByRole("button", { name: "Create project" }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles(
      "../server/.venv/Lib/site-packages/ultralytics/assets/bus.jpg",
    );
  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Auto-label empty images" }).click();
  await expect(
    page.getByRole("button", { name: "Remove" }).first(),
  ).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Remove" }).first().click();
  await expect(page.getByText("Unsaved labels")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Versions", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Save labels" }).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).first();
  await button("Lock").click();
  await expect(button("Remove")).toBeDisabled();
  await button("Unlock").click();
  await button("Approve").click();
  await button("Review").click();
  await expect(page.getByText(/approved ·/i)).toBeVisible();
  await button("Health").click();
  await button("Scan images").click();
  await expect(page.getByText(/1 \/ 1 scanned/)).toBeVisible({
    timeout: 15000,
  });
  await button("Versions").click();
  await page.getByPlaceholder("Version name").fill("Reviewed");
  await button("Save version").click();
  await expect(button("Restore")).toBeVisible();
  await button("Annotate").click();
  await button("Flag").click();
  await button("Versions").click();
  page.once("dialog", (d) => d.accept());
  await button("Restore").click();
  await button("Annotate").click();
  await expect(page.getByText("approved", { exact: true })).toBeVisible();
  await button("Compare").click();
  await button("Run comparison").click();
  await expect(button("Apply prediction")).toBeVisible({ timeout: 30000 });
  await button("Annotate").click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "COCO", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("coco.zip");
  await page.reload();
  await page.getByRole("button", { name: /Smoke/ }).click();
  await expect(
    page.getByRole("button", { name: "Remove" }).first(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Open in analysis", exact: false })
    .click();
  await expect(page.getByRole("heading", { name: /AI Vision/ })).toBeVisible({
    timeout: 20000,
  });
  await page.close();
});

test("track video samples and export linked detections", async ({
  browser,
}) => {
  test.setTimeout(90000);
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:3000/video");
  const { readFile } = await import("node:fs/promises");
  const { execFileSync } = await import("node:child_process");
  const python =
    process.platform === "win32"
      ? "../server/.venv/Scripts/python.exe"
      : "../server/.venv/bin/python";
  const data = execFileSync(python, [
    "-c",
    `import tempfile,cv2,sys
from pathlib import Path
import ultralytics
with tempfile.TemporaryDirectory() as folder:
    path=Path(folder)/'sample.webm'
    photo=cv2.imread(str(Path(ultralytics.__file__).parent/'assets'/'bus.jpg'))
    writer=cv2.VideoWriter(str(path),cv2.VideoWriter_fourcc(*'VP80'),8,(360,480))
    for i in range(16):
        writer.write(cv2.resize(photo[:,i:i+780],(360,480)))
    writer.release()
    sys.stdout.buffer.write(path.read_bytes())`,
  ]);
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({ name: "bus.webm", mimeType: "video/webm", buffer: data });
  await page.waitForFunction(
    () => document.querySelector("video")?.readyState! >= 2,
    null,
    { timeout: 10000 },
  );
  await page
    .locator("select")
    .filter({ hasText: "30" })
    .first()
    .selectOption("5");
  await page.getByRole("button", { name: "Track frames" }).click();
  await expect(page.getByRole("button", { name: "Export tracks" })).toBeVisible(
    { timeout: 30000 },
  );
  await expect(page.getByRole("button", { name: "Track frames" })).toBeVisible({
    timeout: 30000,
  });
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export tracks" }).click();
  const frames = JSON.parse(
    await readFile(await (await downloaded).path(), "utf8"),
  );
  expect(frames.length).toBeGreaterThan(1);
  expect(
    frames[0].boxes.some((b: { track: number }) =>
      frames[1].boxes.some((a: { track: number }) => a.track === b.track),
    ),
  ).toBeTruthy();
  await page.close();
});
