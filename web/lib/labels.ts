import type { Region } from "@/types/api";
export type Box = Region & { polygon?: number[] };
export type Asset = {
  name?:string
  tags?:string[]
  note?:string
  review?:"approved"|"flagged"|"pending"
  quality?:{sha:string;hash:string;brightness:number;sharpness:number}
  source?:string
  path: string;
  width: number;
  height: number;
  boxes: Box[];
};
export function exportLabels(files: Asset[], yolo = false, classes?: string[]) {
  const names = classes || [
    ...new Set(files.flatMap((f) => f.boxes.map((b) => b.label || "object"))),
  ];
  let id = 0;
  const categories = names.map((name, i) => ({ id: i + 1, name }));
  const images = files.map(({ path, width, height }, i) => ({
    id: i + 1,
    width,
    height,
    file_name: path.split("/").pop()!,
  }));
  const annotations = files.flatMap(({ boxes, width: w, height: h }, i) =>
    boxes.map((b) => {
      const x = b.x_min,
        y = b.y_min,
        width = b.x_max - x,
        height = b.y_max - y,
        c = names.indexOf(b.label || "object");
      if (yolo)
        return [
          c,
          ...(b.polygon || [x + width / 2, y + height / 2, width, height]),
        ].join(" ");
      return {
        id: ++id,
        image_id: i + 1,
        category_id: c + 1,
        bbox: [x * w, y * h, width * w, height * h],
        area: width * w * height * h,
        iscrowd: 0,
        segmentation: b.polygon
          ? [b.polygon.map((v, j) => v * (j % 2 ? h : w))]
          : [],
      };
    }),
  );
  return yolo
    ? annotations.join("\n")
    : JSON.stringify({ categories, images, annotations });
}
