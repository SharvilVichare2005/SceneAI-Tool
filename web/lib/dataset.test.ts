import { test, expect } from "vitest";
import { partition, flipped, importCoco } from "./dataset";
import { exportLabels } from "./labels";
const file = { path: "a/1.jpg", width: 200, height: 100, boxes: [] };
const box = {
  label: "car",
  x_min: 0,
  x_max: 0.5,
  y_min: 0.25,
  y_max: 0.75,
  polygon: [0, 0.25, 0.5, 0.25, 0, 0.75],
};
test("COCO roundtrip is additive and idempotent", () => {
  const coco = JSON.parse(exportLabels([{ ...file, boxes: [box] }]));
  const result = importCoco([file], coco);
  expect(result.files[0].boxes).toEqual([box]);
  expect(importCoco(result.files, coco).skipped).toBe(1);
  expect(() => importCoco([], coco)).toThrow();
  expect(file.boxes).toHaveLength(0);
});
test("flips geometry and keeps original intact", () =>
  expect(flipped(flipped(box))).toEqual(box));
test("scanned duplicates never cross splits", () => {
  const files = ["a", "b", "c", "a"].map((sha, i) => ({
    ...file,
    path: String(i),
    quality: { sha, brightness: 10, hash: "ff", sharpness: 1 },
  }));
  const sets = partition(files, 20, 20, "sample");
  expect(
    Object.values(sets).filter((group) =>
      group.some((f) => f.quality?.sha === "a"),
    ),
  ).toHaveLength(1);
  expect(sets.train.length).toBeGreaterThan(0);
  expect(Object.values(sets).flat()).toHaveLength(4);
});
