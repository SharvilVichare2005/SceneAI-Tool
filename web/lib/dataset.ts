import { z } from "zod";
import type { Asset, Box } from "./labels";

const id = z.number().int().nonnegative();
const coco = z.object({
  categories: z.array(z.object({ id, name: z.string().trim().min(1).max(80) })),
  images: z.array(
    z.object({
      id,
      file_name: z.string().min(1),
      width: z.number().positive(),
      height: z.number().positive(),
    }),
  ),
  annotations: z.array(
    z.object({
      image_id: id,
      category_id: id,
      bbox: z.tuple([
        z.number(),
        z.number(),
        z.number().positive(),
        z.number().positive(),
      ]),
      segmentation: z.unknown().optional(),
    }),
  ),
});
export function importCoco(files: Asset[], input: unknown) {
  const parsed = coco.safeParse(input);
  if (!parsed.success)
    throw Error(
      "Expected COCO images, categories and bounding-box annotations.",
    );
  const { images, annotations, categories } = parsed.data;
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const byId = new Map(images.map((i) => [i.id, i]));
  if (names.size !== categories.length || byId.size !== images.length)
    throw Error("Repeated category or image ID");
  const matches = new Map<number, number>();
  const used = new Set<number>();
  for (const image of images) {
    const base = image.file_name.replaceAll("\\", "/").split("/").pop();
    const candidates = files.flatMap((f, i) =>
      [f.name, f.path.split("/").pop()].includes(base) ? [i] : [],
    );
    if (candidates.length !== 1 || used.has(candidates[0]))
      throw Error("Missing or ambiguous image: " + base);
    const index = candidates[0],
      f = files[index];
    if (
      Math.abs((image.width * f.height) / (image.height * f.width) - 1) > 0.01
    )
      throw Error("Aspect ratio mismatch: " + base);
    matches.set(image.id, index);
    used.add(index);
  }
  let added = 0,
    skipped = 0;
  const next = files.map((f) => ({ ...f, boxes: [...f.boxes] }));
  for (const a of annotations) {
    const image = byId.get(a.image_id),
      label = names.get(a.category_id),
      index = matches.get(a.image_id);
    if (!image || !label || index === undefined)
      throw Error("Unknown category or image reference");
    const [x, y, w, h] = a.bbox;
    const b: Box = {
      label,
      x_min: x / image.width,
      y_min: y / image.height,
      x_max: (x + w) / image.width,
      y_max: (y + h) / image.height,
    };
    if (x < 0 || y < 0 || b.x_max > 1.000001 || b.y_max > 1.000001)
      throw Error("Out-of-bounds annotation on " + image.file_name);
    b.x_max = Math.min(1, b.x_max);
    b.y_max = Math.min(1, b.y_max);
    const seg = a.segmentation;
    if (seg && !(Array.isArray(seg) && !seg.length)) {
      if (
        !Array.isArray(seg) ||
        seg.length !== 1 ||
        !Array.isArray(seg[0]) ||
        seg[0].length < 6 ||
        seg[0].length % 2
      )
        throw Error(
          "Use single polygons or boxes. RLE and multipart masks are unsupported.",
        );
      b.polygon = seg[0].map((v: unknown, i: number) => {
        if (
          typeof v !== "number" ||
          !Number.isFinite(v) ||
          v < 0 ||
          v > (i % 2 ? image.height : image.width)
        )
          throw Error("Invalid polygon");
        return v / (i % 2 ? image.height : image.width);
      });
    }
    const f = next[index];
    if (
      f.boxes.some(
        (p) =>
          p.label === label &&
          Math.abs(p.x_min - b.x_min) +
            Math.abs(p.x_max - b.x_max) +
            Math.abs(p.y_min - b.y_min) +
            Math.abs(p.y_max - b.y_max) <
            1e-6 &&
          JSON.stringify(p.polygon) === JSON.stringify(b.polygon),
      )
    ) {
      skipped++;
      continue;
    }
    f.boxes.push(b);
    f.review = "pending";
    added++;
  }
  return { files: next, added, skipped };
}

export function partition(
  files: Asset[],
  validation: number,
  test: number,
  seed: string,
) {
  const groups = new Map<string, Asset[]>();
  for (const f of files) {
    const key = f.quality?.sha || f.path;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(f);
  }
  const rank = (key: string) =>
    Array.from(seed + ":" + key).reduce(
      (n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0,
      2166136261,
    );
  const keys = [...groups.keys()].sort(
    (a, b) => rank(a) - rank(b) || a.localeCompare(b),
  );
  const count = (pct: number) =>
    pct ? Math.max(1, Math.round((keys.length * pct) / 100)) : 0;
  const v = count(validation),
    t = count(test);
  const sets: { train: Asset[]; val: Asset[]; test: Asset[] } = {
    train: [],
    val: [],
    test: [],
  };
  keys.forEach((k, i) =>
    sets[i < v ? "val" : i < v + t ? "test" : "train"].push(...groups.get(k)!),
  );
  return sets;
}
export function flipped(b: Box): Box {
  return {
    ...b,
    x_min: 1 - b.x_max,
    x_max: 1 - b.x_min,
    polygon: b.polygon?.map((v, i) => (i % 2 ? v : 1 - v)),
  };
}
