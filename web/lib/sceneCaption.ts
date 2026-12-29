import type { CaptionLength, Region } from "@/types/api";

function color(r: number, g: number, b: number) {
  const max = Math.max(r, g, b),
    delta = max - Math.min(r, g, b);
  if (max < 32) return "black";
  if (delta < 18 || delta / max < 0.14)
    return max > 225 ? "white" : max < 95 ? "dark gray" : "gray";
  const hue =
    (360 +
      60 *
        (max === r
          ? (g - b) / delta
          : max === g
            ? 2 + (b - r) / delta
            : 4 + (r - g) / delta)) %
    360;
  if (hue < 15 || hue >= 345) return "red";
  if (hue < 45) return max < 165 ? "brown" : "orange";
  if (hue < 70) return max < 170 ? "olive" : "yellow";
  if (hue < 165) return "green";
  if (hue < 195) return "teal";
  return hue < 255 ? "blue" : hue < 300 ? "purple" : "pink";
}

export async function sampleImage(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 48;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not read image colors.");
  ctx.drawImage(img, 0, 0, 48, 48);
  return ctx.getImageData(0, 0, 48, 48).data;
}

function band(pixels: Uint8ClampedArray) {
  const counts = new Map<string, number>();
  let light = 0,
    n = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 64) continue;
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    const name = color(r, g, b);
    counts.set(name, (counts.get(name) ?? 0) + 1);
    light += 0.213 * r + 0.715 * g + 0.072 * b;
    n++;
  }
  const colors = [...counts.keys()].sort(
    (a, b) => counts.get(b)! - counts.get(a)!,
  );
  return {
    colors: n ? colors : ["transparent"],
    light: light / Math.max(n, 1),
  };
}

const plurals: Record<string, string> = {
  person: "people",
  sheep: "sheep",
  mouse: "mice",
  bus: "buses",
  bench: "benches",
  knife: "knives",
  "wine glass": "wine glasses",
  sandwich: "sandwiches",
  "teddy bear": "teddy bears",
  skis: "sets of skis",
  scissors: "pairs of scissors",
  "sports ball": "sports balls",
  broccoli: "pieces of broccoli",
};

export function sceneCaption(
  objects: Region[],
  pixels: Uint8ClampedArray,
  length: CaptionLength,
) {
  const counts = new Map<string, number>();
  for (const { label } of objects)
    if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
  const list = new Intl.ListFormat("en");
  const subjects = [...counts]
    .slice(0, 5)
    .map(([name, n]) =>
      n === 1
        ? /^(skis|scissors|broccoli)$/.test(name)
          ? name
          : (/^[aeiou]/.test(name) ? "an " : "a ") + name
        : n + " " + (plurals[name] ?? name + "s"),
    );
  const palette = list.format(band(pixels).colors.slice(0, 2));
  const sentences = [
    subjects.length
      ? "The image appears to show " + list.format(subjects) + "."
      : "The image is mostly " + palette + ".",
  ];
  if (length === "short") return sentences[0];
  const mid = pixels.length / 2;
  const upper = band(pixels.subarray(0, mid)),
    lower = band(pixels.subarray(mid));
  const top = upper.colors[0],
    bottom = lower.colors[0];
  sentences.push(
    top === bottom
      ? "Both halves are predominantly " + top + "."
      : "The upper half is mostly " + top + ", with more " + bottom + " below.",
  );
  const subject = objects.find((o) => o.label);
  if (subject?.label) {
    const x = (subject.x_min + subject.x_max) / 2;
    sentences.push(
      (/^(skis|scissors|broccoli)$/.test(subject.label)
        ? "The first detection is "
        : (counts.get(subject.label) === 1 ? "The " : "One ") +
          subject.label +
          " is ") +
        (x < 0.33
          ? "on the left."
          : x > 0.67
            ? "on the right."
            : "near the center."),
    );
  }
  if (length === "long") {
    const diff = upper.light - lower.light;
    sentences.push(
      Math.abs(diff) < 20
        ? "The two halves have similar brightness."
        : "The " + (diff > 0 ? "upper" : "lower") + " half is brighter.",
    );
    if (!subjects.length)
      sentences.push(
        "No objects from the detector's categories were identified.",
      );
  }
  return sentences.join(" ");
}
