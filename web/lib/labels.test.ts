import { test, expect } from "vitest";
import { exportLabels } from "./labels";
const file = {
  path: "owner/a.jpg",
  width: 100,
  height: 50,
  boxes: [{ label: "bird", x_min: 0, x_max: 0.5, y_min: 0, y_max: 1 }],
};
test("COCO uses pixels", () =>
  expect(JSON.parse(exportLabels([file])).annotations[0].bbox).toEqual([
    0, 0, 50, 50,
  ]));
test("YOLO uses shared class ids", () =>
  expect(exportLabels([file], true, ["dog", "bird"])).toBe("1 0.25 0.5 0.5 1"));
test("empty image", () =>
  expect(exportLabels([{ ...file, boxes: [] }], true)).toBe(""));
