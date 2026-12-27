"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  ArrowUpRight,
  Download,
  FlaskConical,
  Layers,
  Play,
  FileJson,
} from "lucide-react";
import { strToU8, zipSync } from "fflate";
import { type Asset, type Box, exportLabels } from "@/lib/labels";
import { partition, flipped, importCoco } from "@/lib/dataset";
import { predictions, post } from "@/lib/studio";
import { fileToDataUrl } from "@/services/imageUtils";

type Props = {
  files: Asset[];
  url: (f: Asset) => Promise<string>;
  run: (fn: () => Promise<void>) => Promise<void>;
  save: (files: Asset[]) => Promise<void>;
  models: string[];
  inspect: (i: number) => void;
  threshold: number;
  prompt: string;
};
type Metrics = {
  precision: number | null;
  recall: number | null;
  f1: number | null;
  tp: number;
  fp: number;
  fn: number;
};
type Report = {
  overall: Metrics;
  classes: (Metrics & { label: string })[];
  images: (Metrics & { index: number; missed: Box[]; extra: Box[] })[];
};
function Overlay({
  file,
  url,
  row,
}: {
  file: Asset;
  url: Props["url"];
  row: Report["images"][number];
}) {
  const preview = useQuery({
    queryKey: ["thumbnail", file.path],
    staleTime: 600000,
    queryFn: async () =>
      (await fileToDataUrl(await read(url, file), 400)).dataUrl,
  });
  return (
    <div className="relative grid place-items-center overflow-hidden rounded-lg bg-slate-950 aspect-video">
      {preview.data ? (
        <div className="absolute inset-0">
          <img
            src={preview.data}
            className="w-full h-full object-contain"
            alt=""
          />
          <svg
            viewBox={"0 0 " + file.width + " " + file.height}
            className="absolute inset-0 w-full h-full"
          >
            {[...row.extra, ...row.missed].map((b, i) => (
              <rect
                key={i}
                x={b.x_min * file.width}
                y={b.y_min * file.height}
                width={(b.x_max - b.x_min) * file.width}
                height={(b.y_max - b.y_min) * file.height}
                vectorEffect="non-scaling-stroke"
                strokeWidth={2}
                strokeDasharray={i >= row.extra.length ? "5 2" : undefined}
                fill="transparent"
                stroke={i < row.extra.length ? "#ff986e" : "#50edf9"}
              />
            ))}
          </svg>
        </div>
      ) : (
        <span className="text-white">
          {preview.isError ? "No preview" : "Loading…"}
        </span>
      )}
    </div>
  );
}
function percent(n: number | null) {
  return n === null ? "—" : (100 * n).toFixed(1) + "%";
}
function download(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function read(url: Props["url"], file: Asset) {
  const r = await fetch(await url(file));
  if (!r.ok) throw Error("Unable to retrieve " + file.name);
  return r.blob();
}
async function mirror(blob: Blob) {
  const img = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(img.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(img, 0, 0);
  img.close();
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(Error("Image encoding failed"))),
      "image/jpeg",
      0.95,
    ),
  );
}
export function Prepare({ files, run, url, save }: Props) {
  const [val, setVal] = useState(20),
    [test, setTest] = useState(10),
    [seed, setSeed] = useState("scene-1"),
    [approved, filter] = useState(true),
    [flip, toggle] = useState(false),
    [status, say] = useState("");
  const selected = files.filter((f) =>
    approved
      ? f.review === "approved"
      : f.boxes.length || f.review === "approved",
  );
  const sets = partition(selected, val, test, seed);
  const classes = [
    ...new Set(
      selected.flatMap((f) => f.boxes.map((b) => b.label?.trim() || "")),
    ),
  ].sort();
  const ready =
    sets.train.length &&
    sets.val.length &&
    classes.length &&
    !classes.includes("");
  async function build() {
    const entries: Record<string, Uint8Array> = {};
    const manifest: {
      name: string;
      source: string;
      split: string;
      flipped: boolean;
    }[] = [];
    let number = 0;
    for (const [part, group] of Object.entries(sets)) {
      for (const file of group) {
        const blob = await read(url, file);
        say("Preparing " + ++number + " / " + selected.length);
        for (const augment of flip && part === "train"
          ? [false, true]
          : [false]) {
          const stem =
            String(number).padStart(6, "0") + (augment ? "-flip" : "");
          const boxes = file.boxes
            .map((b) => ({ ...b, label: b.label?.trim(), polygon: undefined }))
            .map((b) => (augment ? flipped(b) : b));
          if (
            boxes.some(
              (b) =>
                !(
                  b.x_min >= 0 &&
                  b.y_min >= 0 &&
                  b.x_max <= 1 &&
                  b.y_max <= 1 &&
                  b.x_min < b.x_max &&
                  b.y_min < b.y_max
                ),
            )
          )
            throw Error("Correct invalid boxes before export.");
          entries["images/" + part + "/" + stem + ".jpg"] = new Uint8Array(
            await (augment ? await mirror(blob) : blob).arrayBuffer(),
          );
          entries["labels/" + part + "/" + stem + ".txt"] = strToU8(
            exportLabels([{ ...file, boxes }], true, classes),
          );
          manifest.push({
            name: stem,
            source: file.name || file.path,
            split: part,
            flipped: augment,
          });
        }
      }
    }
    entries["data.yaml"] = strToU8(
      JSON.stringify(
        {
          train: "images/train",
          val: "images/val",
          ...(sets.test.length ? { test: "images/test" } : {}),
          names: classes,
        },
        null,
        2,
      ),
    );
    entries["manifest.json"] = strToU8(
      JSON.stringify(
        { seed, validationPercent: val, testPercent: test, images: manifest },
        null,
        2,
      ),
    );
    download(
      "scene-detection.zip",
      new Blob([zipSync(entries, { level: 0 }).slice().buffer]),
    );
    say("Exported " + manifest.length + " images");
  }
  return (
    <div className="lab grid gap-5 lg:grid-cols-[1.6fr_1fr]">
      <section className="panel space-y-5">
        <header>
          <Layers />
          <h2>Prepare a dataset</h2>
        </header>
        <p>
          Build a YOLO detection archive. Polygons use their bounding boxes.
          Originals stay unchanged.
        </p>
        <label>
          <input
            type="checkbox"
            checked={approved}
            onChange={(e) => filter(e.target.checked)}
          />{" "}
          Approved images only
        </label>
        <div className="flex h-3 rounded-full overflow-hidden bg-slate-200">
          {Object.entries(sets).map(([key, group], i) => (
            <div
              key={key}
              style={{
                width: (100 * group.length) / (selected.length || 1) + "%",
                background: ["#7054e8", "#0f9b8c", "#e79435"][i],
              }}
            />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(sets).map(([key, group], i) => (
            <div key={key}>
              <b>{["Train", "Validation", "Test"][i]}</b>
              <strong>{group.length}</strong>
            </div>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label>
            Validation · {val}%
            <input
              type="range"
              min={5}
              max={40}
              step={5}
              value={val}
              onChange={(e) => setVal(+e.target.value)}
            />
          </label>
          <label>
            Test · {test}%
            <input
              type="range"
              min={0}
              max={40}
              step={5}
              value={test}
              onChange={(e) => setTest(+e.target.value)}
            />
          </label>
        </div>
        <label>
          Split seed{" "}
          <input
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
            maxLength={64}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={flip}
            onChange={(e) => toggle(e.target.checked)}
          />{" "}
          Add mirrored training images (+{sets.train.length})
        </label>
        <p>
          {selected.some((f) => !f.quality)
            ? "Scan images in Health to group exact duplicates before splitting."
            : "Scanned duplicates stay together."}{" "}
          Small datasets may differ from the requested percentages.
        </p>
        {!ready && (
          <p>
            Include labeled images for each split. For two images, set test to
            0%.
          </p>
        )}
        <button className="cta" disabled={!ready} onClick={() => run(build)}>
          <Download size={16} />
          Download training ZIP
        </button>
      </section>
      <div className="space-y-4">
        <section className="panel space-y-3">
          <header>
            <FileJson />
            <h2>Import COCO</h2>
          </header>
          <p>
            Match a JSON file to uploaded images by filename. Add boxes or
            single polygons, skipping identical annotations.
          </p>
          <input
            type="file"
            aria-label="COCO annotations"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file)
                run(async () => {
                  say("");
                  if (file.size > 10000000) throw Error("Use JSON under 10 MB");
                  const out = importCoco(files, JSON.parse(await file.text()));
                  if (
                    out.added &&
                    confirm(
                      "Add " +
                        out.added +
                        " annotations and mark changed images pending?",
                    )
                  )
                    await save(out.files);
                  else if (out.added) return;
                  say(
                    out.added +
                      " added · " +
                      out.skipped +
                      " duplicates skipped",
                  );
                });
            }}
          />
        </section>
        <section className="panel">
          <h2>Classes · {classes.length}</h2>
          {classes.map((c, i) => (
            <p key={c}>
              {i}　{c}
            </p>
          ))}
        </section>
        <p role="status">{status}</p>
      </div>
    </div>
  );
}
export function Evaluate({
  files,
  url,
  run,
  models,
  inspect,
  threshold,
  prompt,
}: Props) {
  const [limit, expand] = useState(12);
  const [category, pick] = useState("");
  const [model, set] = useState(models[0]),
    [iou, adjust] = useState(0.5),
    [all, include] = useState(false),
    [progress, say] = useState(""),
    [result, show] = useState<{ report: Report; options: string }>(),
    [errors, only] = useState(true);
  const frames = files.flatMap((f, index) =>
    f.review === "approved" || (all && f.boxes.length) ? [{ f, index }] : [],
  );
  const options = JSON.stringify({ model, iou, threshold, all, prompt });
  const report = result?.options === options ? result.report : undefined;
  async function evaluate() {
    show(undefined);
    pick("");
    expand(12);
    const inputs = [];
    try {
      for (const { f, index } of frames) {
        say("Evaluating " + (inputs.length + 1) + " / " + frames.length);
        const image = await fileToDataUrl(await read(url, f));
        const boxes = await predictions(
          image.dataUrl,
          model,
          prompt,
          threshold,
        );
        inputs.push({ index, truth: f.boxes, predictions: boxes });
      }
      show({
        report: await post<Report>("evaluate", { frames: inputs, iou }),
        options,
      });
    } finally {
      say("");
    }
  }
  return (
    <div className="lab space-y-5">
      <section className="panel space-y-4">
        <header>
          <FlaskConical />
          <h2>Evaluate a detector</h2>
        </header>
        <p>
          Match predictions to saved boxes once per object, by exact class name
          and intersection over union (IoU). Use independently reviewed labels
          for meaningful scores.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <select
            aria-label="Detector to evaluate"
            value={model}
            onChange={(e) => set(e.target.value)}
          >
            {models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <label>
            IoU · {iou.toFixed(2)}{" "}
            <input
              type="range"
              min=".1"
              max="1"
              step=".05"
              value={iou}
              onChange={(e) => adjust(+e.target.value)}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => include(e.target.checked)}
            />{" "}
            Include unapproved labels
          </label>
          <button
            className="cta"
            disabled={!frames.length || frames.length > 1000}
            onClick={() => run(evaluate)}
          >
            <Play size={15} />
            Run evaluation
          </button>
        </div>
        <p role="status">
          {progress ||
            frames.length +
              " images · confidence ≥ " +
              Math.round(threshold * 100) +
              "%"}
        </p>
        {!frames.length && (
          <p>Approve images in Review or include unapproved labels.</p>
        )}
      </section>
      {report && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 stats">
            {[
              ["Precision", percent(report.overall.precision)],
              ["Recall", percent(report.overall.recall)],
              ["F1 score", percent(report.overall.f1)],
              ["Errors", report.overall.fp + report.overall.fn],
            ].map(([k, v]) => (
              <article key={k} className="panel">
                {k}
                <strong>{v}</strong>
              </article>
            ))}
          </div>
          <section className="panel overflow-auto">
            <header>
              <h2>Class performance</h2>
              <button
                className="subtle"
                onClick={() =>
                  download(
                    "evaluation.json",
                    new Blob([
                      JSON.stringify(
                        { options: JSON.parse(options), ...report },
                        null,
                        2,
                      ),
                    ]),
                  )
                }
              >
                Export report
              </button>
            </header>
            <table>
              <thead>
                <tr>
                  {[
                    "Class",
                    "Matched",
                    "Extra",
                    "Missed",
                    "Precision",
                    "Recall",
                    "F1",
                  ].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.classes.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td>{row.tp}</td>
                    <td>{row.fp}</td>
                    <td>{row.fn}</td>
                    <td>{percent(row.precision)}</td>
                    <td>{percent(row.recall)}</td>
                    <td>
                      <div className="flex items-center justify-end gap-2">
                        <progress
                          className="w-16 h-2 accent-teal-600"
                          value={row.f1 ?? 0}
                          max={1}
                        />
                        {percent(row.f1)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="panel">
            <header>
              <h2>Inspect images</h2>
              <select
                aria-label="Filter errors by class"
                value={category}
                onChange={(e) => {
                  pick(e.target.value);
                  expand(12);
                }}
              >
                <option value="">All classes</option>
                {report.classes
                  .filter((c) => c.fn + c.fp)
                  .map((c) => (
                    <option key={c.label}>{c.label}</option>
                  ))}
              </select>
              <label>
                <input
                  type="checkbox"
                  checked={errors}
                  onChange={(e) => only(e.target.checked)}
                />{" "}
                Errors only
              </label>
            </header>
            {errors && !report.overall.fn && !report.overall.fp && (
              <p>No unmatched boxes at this threshold.</p>
            )}
            <p className="my-4">
              Orange outlines show extra detections. Dashed cyan outlines show
              missed labels. Select an image to edit it.
            </p>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {report.images
                .filter(
                  (r) =>
                    (!errors || r.fp + r.fn) &&
                    (!category ||
                      [...r.missed, ...r.extra].some(
                        (b) => b.label === category,
                      )),
                )
                .sort((a, b) => b.fp + b.fn - a.fp - a.fn)
                .slice(0, limit)
                .map((r) => (
                  <button
                    key={r.index}
                    className="p-2 rounded-xl text-left border border-[var(--line)] min-w-0 hover:border-violet-500"
                    onClick={() => inspect(r.index)}
                  >
                    <Overlay file={files[r.index]} url={url} row={r} />
                    <div className="flex justify-between gap-2 mt-2">
                      <b className="truncate">
                        {files[r.index].name || "Image " + (r.index + 1)}
                      </b>
                      <ArrowUpRight size={18} />
                    </div>
                    <p>
                      {r.fp} extra · {r.fn} missed
                    </p>
                  </button>
                ))}
            </div>
            {limit <
              report.images.filter(
                (r) =>
                  (!errors || r.fp + r.fn) &&
                  (!category ||
                    [...r.missed, ...r.extra].some(
                      (b) => b.label === category,
                    )),
              ).length && (
              <button className="subtle" onClick={() => expand(limit + 12)}>
                Load more images
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
