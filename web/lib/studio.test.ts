import { expect, test } from "vitest";
import { flags, associate, overlap } from "./studio";
const box = { x_min: 0.1, y_min: 0.1, x_max: 0.6, y_max: 0.6, label: "bus" };
test("one-to-one association retains IDs without crossing classes", () => {
  let id = 1;
  const tracks = associate(
    [{ ...box, track: 1 }],
    [{ ...box, x_min: 0.14 }, box, { ...box, label: "car" }],
    () => ++id,
  );
  expect(tracks.map((t) => t.track)).toEqual([1, 2, 3]);
  expect(overlap(box, box)).toBe(1);
});
test("quality review flags duplicates and uncertainty", () => {
  const file = {
    path: "a",
    width: 800,
    height: 400,
    quality: { sha: "a", hash: "ef", brightness: 130, sharpness: 300 },
    boxes: [{ ...box, confidence: 0.42 }],
  };
  expect(flags([file, { ...file, path: "b" }])).toEqual([
    ["Low confidence"],
    ["Duplicate", "Low confidence"],
  ]);
});
