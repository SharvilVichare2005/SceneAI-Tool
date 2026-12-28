"use client";
import { Prepare, Evaluate } from "./Experiment";
import { Layers, FlaskConical } from "lucide-react";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  Flag,
  Search,
  ScanLine,
  GitBranch,
  ChevronLeft,
  ChevronRight,
  ChartColumn,
  LayoutGrid,
  History,
  SquareMousePointer,
  Columns2,
} from "lucide-react";
import { flags, post, predictions } from "@/lib/studio";
import type { Asset, Box } from "@/lib/labels";
import { fileToDataUrl } from "@/services/imageUtils";

export const tabs = [
  "Annotate",
  "Review",
  "Health",
  "Versions",
  "Compare",
  "Prepare",
  "Evaluate",
] as const;
export type Tab = (typeof tabs)[number];
type Version = { id: string; name: string; images: number; created: string };
type Props = {
  files: Asset[];
  project: string;
  index: number;
  choose: (n: number) => void;
  tab: Tab;
  open: (t: Tab) => void;
  save: (assets: Asset[]) => Promise<void>;
  run: (fn: () => Promise<void>) => Promise<void>;
  url: (f: Asset) => Promise<string>;
  src?: string;
  models: string[];
  prompt: string;
  threshold: number;
};
function Preview({ src, boxes }: { src: string; boxes: Box[] }) {
  return (
    <div className="relative overflow-hidden rounded-xl bg-slate-950">
      <img className="w-full block" alt="" src={src} />
      {boxes.map((box, j) => (
        <span
          key={j}
          className="absolute border-2 border-teal-300 bg-teal-300/10"
          style={{
            top: box.y_min * 100 + "%",
            left: box.x_min * 100 + "%",
            width: (box.x_max - box.x_min) * 100 + "%",
            height: (box.y_max - box.y_min) * 100 + "%",
          }}
          title={
            box.label + " " + Math.round((box.confidence ?? 1) * 100) + "%"
          }
        />
      ))}
    </div>
  );
}
export function Thumb({ file, url }: { file: Asset; url: Props["url"] }) {
  const query = useQuery({
    queryKey: ["thumbnail", file.path],
    staleTime: 600000,
    queryFn: async () => {
      const res = await fetch(await url(file));
      if (!res.ok) throw Error();
      return (await fileToDataUrl(await res.blob(), 400)).dataUrl;
    },
  });
  return query.data ? (
    <Preview src={query.data} boxes={file.boxes} />
  ) : (
    <div className="bg-slate-200 aspect-video rounded-xl">
      {query.error ? "Preview unavailable" : ""}
    </div>
  );
}
function Comparison({
  src,
  models,
  prompt,
  threshold,
  run,
  accept,
}: {
  src: string;
  models: string[];
  prompt: string;
  threshold: number;
  run: Props["run"];
  accept: (boxes: Box[], model: string) => Promise<void>;
}) {
  const [pair, set] = useState([
    models[0],
    models.find((m) => m.startsWith("run:")) || models[1],
  ]);
  const [results, show] = useState<
    { model: string; boxes: Box[]; ms: number }[]
  >([]);
  return (
    <section className="panel space-y-4">
      <h2>Compare detectors</h2>
      <p className="text-sm">
        Elapsed time includes loading weights. Apply a prediction to replace the
        selected image’s saved labels.
      </p>
      <div className="grid sm:grid-cols-2 gap-4">
        {pair.map((model, j) => (
          <div className="grid gap-3" key={j}>
            <select
              aria-label={"Detector " + (j + 1)}
              value={model}
              onChange={(e) => {
                show([]);
                set(pair.map((m, k) => (j === k ? e.target.value : m)));
              }}
            >
              {models.map((m) => (
                <option key={m} value={m}>
                  {m.startsWith("run:") ? "Trained · " + m.slice(4, 12) : m}
                </option>
              ))}
            </select>
            {results[j] && (
              <>
                <Preview src={src} boxes={results[j].boxes} />
                <p>
                  {results[j].boxes.length} objects · {results[j].ms} ms
                </p>
                <p className="text-sm">
                  {results[j].boxes
                    .map(
                      (b) =>
                        b.label +
                        " " +
                        Math.round((b.confidence ?? 1) * 100) +
                        "%",
                    )
                    .join(" · ")}
                </p>
                <button
                  className="subtle"
                  onClick={() => {
                    if (confirm("Replace saved labels on this image?"))
                      run(() => accept(results[j].boxes, model));
                  }}
                >
                  Apply prediction
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      <button
        className="cta"
        disabled={pair[0] === pair[1]}
        onClick={() =>
          run(async () => {
            show([]);
            const out = [];
            for (const model of pair) {
              const start = performance.now();
              const boxes = await predictions(src, model, prompt, threshold);
              out.push({
                boxes,
                model,
                ms: Math.round(performance.now() - start),
              });
              show([...out]);
            }
          })
        }
      >
        Run comparison
      </button>
    </section>
  );
}
export default function Review({
  files,
  index,
  choose,
  project,
  tab,
  open,
  run,
  save,
  url,
  src,
  models,
  prompt,
  threshold,
}: Props) {
  const f = files[index];
  const [query, search] = useState(""),
    [status, filter] = useState("All"),
    [page, move] = useState(0),
    [version, title] = useState(""),
    [progress, report] = useState(""),
    [selected, mark] = useState<number[]>([]);
  const issues = useMemo(() => flags(files), [files]);
  const classes = new Map<string, number>();
  files.forEach((asset) =>
    asset.boxes.forEach((b) =>
      classes.set(
        b.label || "Unnamed",
        (classes.get(b.label || "Unnamed") || 0) + 1,
      ),
    ),
  );
  const list = files
    .map((file, i) => ({ file, i }))
    .filter(
      ({ file, i }) =>
        [
          file.name,
          file.note,
          ...(file.tags || []),
          ...file.boxes.map((b) => b.label),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()) &&
        (status === "All" ||
          (status === "Unlabeled" && !file.boxes.length) ||
          (status === "Issues" && issues[i].length) ||
          (status === "Uncertain" && file.review !== "approved" && issues[i].some(reason=>reason==="Low confidence"||reason==="Unverified")) ||
          (file.review || "pending") === status.toLowerCase()),
    );
  if (status === "Uncertain")
    list.sort(
      (a, b) =>
        Math.min(...a.file.boxes.map((o) => o.confidence ?? 1)) -
        Math.min(...b.file.boxes.map((o) => o.confidence ?? 1)),
    );
  const revisions = useQuery({
    queryKey: ["versions", project],
    enabled: tab === "Versions",
    queryFn: () => post<{ items: Version[] }>("versions", { project }),
  });
  function change(ids: number[], patch: Partial<Asset>) {
    return run(async () => {
      await save(
        files.map((file, i) =>
          ids.includes(i) ? { ...file, ...patch } : file,
        ),
      );
      mark([]);
    });
  }
  const tools = {
    files,
    url,
    run,
    save,
    models,
    threshold,
    prompt,
    inspect: (i: number) => {
      choose(i);
      open("Annotate");
    },
  };
  const icons = [
    SquareMousePointer,
    LayoutGrid,
    ChartColumn,
    History,
    Columns2,
    Layers,
    FlaskConical,
  ];
  return (
    <div className="review">
      <nav className="flex gap-1 overflow-auto mb-5">
        {tabs.map((item, j) => {
          const Icon = icons[j];
          return (
            <button
              key={item}
              aria-pressed={tab === item}
              onClick={() => open(item)}
            >
              <Icon size={16} />
              {item}
            </button>
          );
        })}
      </nav>
      {tab === "Prepare" && <Prepare {...tools} />}
      {tab === "Evaluate" && (
        <Evaluate
          key={JSON.stringify(files.map((f) => [f.review, f.boxes]))}
          {...tools}
        />
      )}
      {tab === "Annotate" && (
        <div className="flex flex-wrap items-center gap-3 mb-4 text-sm">
          <button
            aria-label="Previous image"
            className="subtle"
            disabled={!index}
            onClick={() => choose(index - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <strong className="truncate max-w-56">
            {f.name || "Image " + (index + 1)}
          </strong>{" "}
          {index + 1} / {files.length}
          <button
            aria-label="Next image"
            className="subtle"
            disabled={index === files.length - 1}
            onClick={() => choose(index + 1)}
          >
            <ChevronRight size={16} />
          </button>
          <span className="mr-auto capitalize">{f.review || "pending"}</span>
          <button
            className="subtle"
            onClick={() => change([index], { review: "approved" })}
          >
            <Check size={15} />
            Approve
          </button>
          <button
            className="subtle"
            onClick={() => change([index], { review: "flagged" })}
          >
            <Flag size={15} />
            Flag
          </button>
          <details className="w-full" key={f.path}>
            <summary>Tags and review notes {f.tags?.join(" · ")}</summary>
            <form
              className="flex gap-2 flex-wrap mt-3"
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                change([index], {
                  tags: String(data.get("tags"))
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                  note: String(data.get("note")),
                });
              }}
            >
              <input
                name="tags"
                defaultValue={f.tags?.join(", ")}
                placeholder="Tags, comma separated"
              />
              <input
                name="note"
                className="grow"
                defaultValue={f.note}
                placeholder="Review note"
              />
              <button className="subtle">Save notes</button>
            </form>
          </details>
        </div>
      )}
      {tab === "Review" && (
        <section>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <Search size={18} />
            <input
              value={query}
              className="grow"
              placeholder="Search names, tags, notes or classes"
              onChange={(e) => {
                search(e.target.value);
                move(0);
                mark([]);
              }}
            />
            <select
              value={status}
              onChange={(e) => {
                filter(e.target.value);
                move(0);
                mark([]);
              }}
            >
              {[
                "All",
                "Pending",
                "Flagged",
                "Approved",
                "Unlabeled",
                "Issues",
                "Uncertain",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            {list.length} images
          </div>
          <div className="flex gap-3 mb-4 flex-wrap">
            <button
              className="subtle"
              onClick={() => mark(list.map((x) => x.i))}
            >
              Select results
            </button>
            {selected.length > 0 && (
              <>
                <button onClick={() => mark([])}>
                  Clear {selected.length}
                </button>
                <button
                  onClick={() => change(selected, { review: "approved" })}
                >
                  Approve selected
                </button>
                <button onClick={() => change(selected, { review: "flagged" })}>
                  Flag selected
                </button>
              </>
            )}
          </div>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {list.slice(page * 12, page * 12 + 12).map(({ file, i }) => (
              <article className="panel !p-3 min-w-0" key={file.path}>
                <button
                  className="w-full text-left"
                  onClick={() => {
                    choose(i);
                    open("Annotate");
                  }}
                >
                  <Thumb file={file} url={url} />
                  <b className="block truncate my-2">
                    {file.name || "Image " + (i + 1)}
                  </b>
                </button>
                <label className="flex gap-2 items-center text-sm capitalize">
                  <input
                    type="checkbox"
                    checked={selected.includes(i)}
                    onChange={() =>
                      mark(
                        selected.includes(i)
                          ? selected.filter((j) => j !== i)
                          : [...selected, i],
                      )
                    }
                  />
                  {file.review || "pending"} · {file.boxes.length} labels
                </label>
                <p className="text-xs mt-2 break-words">
                  {[...issues[i], ...(file.tags || []), file.note]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </article>
            ))}
          </div>
          <div className="flex gap-4 mt-4">
            <button disabled={!page} onClick={() => move(page - 1)}>
              Previous
            </button>
            <button
              disabled={(page + 1) * 12 >= list.length}
              onClick={() => move(page + 1)}
            >
              Next page
            </button>
          </div>
        </section>
      )}
      {tab === "Health" && (
        <section className="panel space-y-4">
          <h2>Dataset health</h2>
          <p>
            {files.filter((a) => a.quality).length} / {files.length} scanned ·{" "}
            {files.filter((a) => a.review === "approved").length} approved ·{" "}
            {issues.filter((r) => r.length).length} with issues
          </p>
          <button
            className="cta"
            onClick={() =>
              run(async () => {
                try {
                  const next = [...files];
                  for (const [i, file] of files.entries()) {
                    if (file.quality) continue;
                    report("Checking " + (i + 1) + " / " + files.length);
                    const r = await fetch(await url(file));
                    if (!r.ok) throw Error("Cannot load photo");
                    const image = await fileToDataUrl(await r.blob(), 1024);
                    next[i] = {
                      ...file,
                      quality: await post("quality", {
                        image_url: image.dataUrl,
                      }),
                    };
                  }
                  await save(next);
                } finally {
                  report("");
                }
              })
            }
          >
            <ScanLine size={17} />
            {progress || "Scan images"}
          </button>
          <p className="text-sm">
            Scans compare normalized previews. Similarity, lighting and low
            detail are review hints. No image is removed.
          </p>
          {issues.map(
            (reasons, i) =>
              reasons.length > 0 && (
                <button
                  key={i}
                  className="block text-left"
                  onClick={() => {
                    choose(i);
                    open("Annotate");
                  }}
                >
                  {files[i].name || "Image " + (i + 1)} · {reasons.join(", ")} →
                </button>
              ),
          )}
          <h2>Class distribution</h2>
          {classes.size > 0 && (
            <form
              className="flex flex-wrap gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget),
                  from = String(form.get("from")),
                  to = String(form.get("to")).trim();
                if (
                  !to ||
                  from === to ||
                  !confirm(
                    "Rename " +
                      from +
                      " to " +
                      to +
                      " across this project? A backup version will be created.",
                  )
                )
                  return;
                run(async () => {
                  await post("versions", {
                    project,
                    name: "Before class rename · " + new Date().toISOString(),
                    assets: files,
                  });
                  await save(
                    files.map((file) =>
                      file.boxes.some((b) => (b.label || "Unnamed") === from)
                        ? {
                            ...file,
                            review: "pending",
                            boxes: file.boxes.map((b) =>
                              (b.label || "Unnamed") === from
                                ? { ...b, label: to }
                                : b,
                            ),
                          }
                        : file,
                    ),
                  );
                });
              }}
            >
              <select name="from" aria-label="Class to rename">
                {[...classes.keys()].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <input
                name="to"
                placeholder="New class name"
                maxLength={80}
                required
              />
              <button className="subtle">Rename across project</button>
            </form>
          )}

          {[...classes]
            .sort((a, b) => b[1] - a[1])
            .map(([name, n]) => (
              <div key={name} className="flex gap-4 items-center">
                <span className="w-32 truncate">{name}</span>
                <progress
                  className="grow accent-violet-600"
                  max={Math.max(...classes.values())}
                  value={n}
                />
                {n}
              </div>
            ))}
        </section>
      )}
      {tab === "Versions" && (
        <section className="panel space-y-4">
          <h2>Saved versions</h2>
          <p>
            Store saved labels, tags and review decisions on the API server.
            Images stay in project storage.
          </p>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await post("versions", {
                  project,
                  name: version,
                  assets: files,
                });
                title("");
                await revisions.refetch();
              });
            }}
          >
            <input
              required
              maxLength={100}
              value={version}
              onChange={(e) => title(e.target.value)}
              placeholder="Version name"
            />
            <button className="cta">
              <GitBranch size={16} />
              Save version
            </button>
          </form>
          {revisions.error && <p>{revisions.error.message}</p>}
          {revisions.data?.items.map((v) => (
            <div className="flex gap-3 flex-wrap" key={v.id}>
              <b>{v.name}</b>
              {v.images} images · {new Date(v.created).toLocaleString()}
              <button
                className="ml-auto subtle"
                onClick={() => {
                  if (
                    confirm(
                      "Restore labels and review data for matching images? Newer uploads will remain.",
                    )
                  )
                    run(async () => {
                      const { assets } = await post<{ assets: Asset[] }>(
                        "versions",
                        { project, revision: v.id },
                      );
                      const previous = new Map(assets.map((a) => [a.path, a]));
                      await post("versions", {
                        project,
                        name: "Before restore · " + new Date().toISOString(),
                        assets: files,
                      });
                      await save(files.map((a) => previous.get(a.path) ?? a));
                      await revisions.refetch();
                    });
                }}
              >
                Restore
              </button>
            </div>
          ))}
        </section>
      )}
      {tab === "Compare" && src && (
        <Comparison
          key={f.path + prompt + threshold}
          src={src}
          models={models}
          prompt={prompt}
          threshold={threshold}
          run={run}
          accept={async (boxes, model) => {
            await save(
              files.map((a, j) =>
                j === index
                  ? { ...a, boxes, source: model, review: "pending" }
                  : a,
              ),
            );
            open("Annotate");
          }}
        />
      )}
    </div>
  );
}
