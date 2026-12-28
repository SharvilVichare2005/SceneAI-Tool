import {test,expect} from "@playwright/test";
test.skip(!process.env.SCENE_QWEN,"Requires the optional Qwen3.5 checkpoint");
test("local Qwen3.5 answers a question and captions the uploaded image",async({page})=>{
  test.setTimeout(240000);
  await page.goto("http://127.0.0.1:3000/analysis");
  await page.locator("input[type=file]").first().setInputFiles("../server/.venv/Lib/site-packages/ultralytics/assets/bus.jpg");
  await page.getByRole("button",{name:/^Query/i}).first().click();
  await page.getByLabel("Vision model").selectOption("qwen35");
  await page.locator("textarea").first().fill("What large vehicle is behind the people? Give one word.");
  await page.getByRole("button",{name:/Run QUERY Analysis/i}).click();
  await expect(page.getByText(/^bus[.!]?$/i).first()).toBeVisible({timeout:150000});
  await page.getByRole("button",{name:/^Caption/i}).first().click();
  await page.getByLabel("Vision model").selectOption("qwen35");
  await page.getByRole("button",{name:/Run CAPTION Analysis/i}).click();
  await expect(page.getByText("Generated Caption")).toBeVisible({timeout:80000});
  await expect(page.getByText(/\bbus\b/i).first()).toBeVisible();
});
