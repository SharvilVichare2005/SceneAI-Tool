import {test,expect} from "@playwright/test";
test.skip(!process.env.SCENE_EXTENDED, "Requires local YOLOE and ONNX artifacts");
test("open vocabulary masks and CPU export",async({page})=>{
  test.setTimeout(90000);
  await page.goto("http://127.0.0.1:3000/analysis");
  await page.locator("input[type=file]").first().setInputFiles("public/alpine.webp",{timeout:12000});
  await page.getByRole("button",{name:/^Detect/i}).first().click({timeout:12000});
  const picker=page.getByLabel("Detection engine");
  await picker.selectOption("yoloe",{timeout:8000});
  const run=page.getByRole("button",{name:/Run DETECT Analysis/i});
  await run.click({timeout:8000});
  await expect(page.locator("polygon").first()).toBeVisible({timeout:30000});
  await expect(page.getByText(/Not sure/).first()).toBeVisible();
  await picker.selectOption("onnx");
  await run.click();
  await expect(page.getByText("Detection Results")).toBeVisible({timeout:20000});
});
test("RF-DETR and PaddleOCR in Analysis",async({page})=>{
  test.setTimeout(90000);
  await page.goto("http://127.0.0.1:3000/analysis");
  const png=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=650;canvas.height=180;
    const ctx=canvas.getContext("2d")!;
    ctx.fillStyle="white";ctx.fillRect(0,0,650,180);
    ctx.font="65px Arial";ctx.fillStyle="black";ctx.fillText("SCENE 2026",35,100);
    return canvas.toDataURL().split(",")[1];
  });
  await page.locator("input[type=file]").first().setInputFiles({name:"type.png",mimeType:"image/png",buffer:Buffer.from(png,"base64")});
  await page.getByRole("button",{name:/^Caption/i}).first().click();
  await page.getByLabel("Vision model").selectOption("paddle");
  await page.getByRole("button",{name:/Run CAPTION Analysis/i}).click();
  await expect(page.getByText("SCENE 2026",{exact:true}).first()).toBeVisible({timeout:20000});
  await page.getByRole("button",{name:/^Detect/i}).first().click();
  await page.getByLabel("Detection engine").selectOption("rf");
  await page.getByRole("button",{name:/Run DETECT Analysis/i}).click();
  await expect(page.getByText("Detection Results")).toBeVisible({timeout:20000});
});
