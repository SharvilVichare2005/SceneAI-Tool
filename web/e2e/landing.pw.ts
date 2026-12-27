import { test, expect } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
let server: ChildProcess;
test.beforeAll(async () => {
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "3148",
    ],
    { windowsHide: true, stdio: "inherit" },
  );
  await expect
    .poll(
      async () =>
        fetch("http://127.0.0.1:3148/")
          .then((r) => r.status)
          .catch(() => 0),
      { timeout: 15000 },
    )
    .toBe(200);
});
test.afterAll(() => {
  server?.kill();
});
test("preview, mobile layout and login", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/login/);
  await page.goto("/");
  await page.getByRole("button", { name: "Hide labels" }).click();
  await expect(page.getByRole("button", { name: "Show labels" })).toBeVisible();
  await page.getByRole("button", { name: "Show labels" }).click();
  for (const mode of ["Segment", "Inspect", "Detect"]) {
    const control = page.getByRole("button", { name: mode, exact: true });
    await control.click();
    await expect(control).toHaveAttribute("aria-pressed", "true");
  }
  await page.getByRole("button", { name: "Pause animation" }).click();
  await expect(page.locator(".sweep").first()).toHaveCSS(
    "animation-play-state",
    "paused",
  );
  await page.getByRole("button", { name: "Play animation" }).click();
  await expect(page.locator("#tools article a")).toHaveCount(6);
  await page.locator(".tune input").fill("90");
  await expect(page.locator(".prediction")).toHaveCount(0);
  await page.locator(".tune input").fill("25");
  await expect(page.locator(".prediction")).toHaveCount(4);
  await page.locator("#tools").scrollIntoViewIfNeeded();
  await expect(page.locator("article").last()).toHaveCSS("opacity", "1");
  await page.screenshot({ path: "../images/scene-studio.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByText("Sign in", { exact: true }).click();
  await expect(page.getByPlaceholder("Email address")).toBeVisible();
  await page.getByText("Forgot password?").click();
  await expect(
    page.getByRole("heading", { name: "Reset password" }),
  ).toBeVisible();
});
