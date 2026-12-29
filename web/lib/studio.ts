import type { Asset, Box } from "./labels";

export type Run = {
  id: string;
  project_id: string;
  model: string;
  status: string;
  epochs: number;
  epoch: number;
  crop_accuracy?: number;
  validation_boxes?: number;
  map50?: number;
  created_at: string;
  error?: string;
  images?: number;
  validation?: number;
  batch?: number;
  resolution?: number;
  curve?: {
    epoch: number;
    loss: number;
    precision: number;
    recall: number;
    map: number;
  }[];
};
export async function post<T>(action: string, data: object): Promise<T> {
  const response = await fetch("/api/inference/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const json = await response.json();
  if (!response.ok) throw Error(json.error || "Unable to complete request");
  return json;
}
async function imageData(src: string): Promise<string> {
  const response = await fetch(src);
  if (!response.ok) throw Error("Could not load image");
  const file = await response.blob();
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(Error("Could not read image"));
    reader.readAsDataURL(file);
  });
}
export async function predictions(
  src: string,
  model: string,
  prompt: string,
  threshold: number,
) {
  const result = model.startsWith("run:")
    ? await post<{ objects: Box[] }>("checkpoint", {
        image_url: src.startsWith("data:") ? src : await imageData(src),
        model: model.slice(4),
        conf: threshold,
      })
    : await post<{objects:Box[]}>("detect", {
        image_url: src.startsWith("data:") ? src : await imageData(src),
        object: prompt, model, conf: threshold,
      });
  return result.objects.filter((b) => (b.confidence ?? 1) >= threshold);
}
export function flags(files: Asset[]) {
  const seen = new Set<string>();
  return files.map((f, i) => {
    const reasons: string[] = [];
    const q = f.quality;
    if (q) {
      if (seen.has(q.sha)) reasons.push("Duplicate");
      else if (
        files
          .slice(0, i)
          .some(
            (p) =>
              p.quality &&
              Math.abs(p.quality.brightness - q.brightness) < 18 &&
              (BigInt("0x" + q.hash) ^ BigInt("0x" + p.quality.hash))
                .toString(2)
                .replaceAll("0", "").length <= 4,
          )
      )
        reasons.push("Similar");
      seen.add(q.sha);
      if (q.sharpness < 40) reasons.push("Low detail");
      if (q.brightness < 35 || q.brightness > 225) reasons.push("Exposure");
    }
    if (f.boxes.some((b) => b.status === "uncertain"))
      reasons.push("Unverified");
    if (f.boxes.some((b) => (b.confidence ?? 1) < 0.5))
      reasons.push("Low confidence");
    if (
      f.boxes.some(
        (b) => !b.label?.trim() || b.x_min >= b.x_max || b.y_min >= b.y_max,
      )
    )
      reasons.push("Invalid label");
    return reasons;
  });
}
export function overlap(a: Box, b: Box) {
  const area = (r: Box) => (r.x_max - r.x_min) * (r.y_max - r.y_min);
  const intersection =
    Math.max(0, Math.min(a.x_max, b.x_max) - Math.max(a.x_min, b.x_min)) *
    Math.max(0, Math.min(a.y_max, b.y_max) - Math.max(a.y_min, b.y_min));
  return intersection / (area(a) + area(b) - intersection || 1);
}
export type Track = Box & { track: number };
export function associate(
  prev: Track[],
  current: Box[],
  next: () => number,
): Track[] {
  const available = new Set(prev);
  return current.map((b) => {
    const match = [...available]
      .filter((p) => p.label === b.label && overlap(p, b) >= 0.25)
      .sort((x, y) => overlap(y, b) - overlap(x, b))[0];
    if (match) available.delete(match);
    return { ...b, track: match?.track ?? next() };
  });
}
