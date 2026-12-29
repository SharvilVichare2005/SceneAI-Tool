"use client";
import { useRef, useState } from "react";
import type { Region, Point } from "@/types/api";
import { exportLabels } from "@/lib/labels";

type Result = {
  caption?: string;
  answer?: string;
  objects?: Region[];
  points?: Point[];
  segment?: { bbox: Region; path: string };
};
type Props = {
  result: Result;
  image: { width: number; height: number; dataUrl: string };
  prompt: string;
  apply: (result: Result) => void;
};
type XY = { x: number; y: number };

function bounds(points: XY[]) {
  const x = points.map((p) => p.x),
    y = points.map((p) => p.y);
  return {
    x_min: Math.min(...x),
    y_min: Math.min(...y),
    x_max: Math.max(...x),
    y_max: Math.max(...y),
  };
}

function download(file: string, data: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export function PredictionReview({ result, image, prompt, apply }: Props) {
  const original = useRef(result);
  const [editing, edit] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, set] = useState(result);
  const [pending, draw] = useState<XY[]>([]);
  const [label, name] = useState(prompt || "object");
  const [active, select] = useState<number>();
  const [warning, warn] = useState("");
  const visual = draft.points || draft.objects || draft.segment;
  const b = draft.segment?.bbox;
  const textKey = draft.answer !== undefined ? "answer" : "caption";
  function mark(p: XY) {
    warn("");
    if (draft.segment) {
      draw([...pending, p]);
      return;
    }
    const tag = label.trim();
    if (!tag) {
      warn("Enter a label before adding an object.");
      return;
    }
    if (draft.points) {
      set({ ...draft, points: [...draft.points, { ...p, label: tag }] });
      return;
    }
    if (!pending.length) {
      draw([p]);
      return;
    }
    const box = bounds([pending[0], p]);
    if (box.x_max === box.x_min || box.y_max === box.y_min) {
      warn("Choose the opposite corner.");
      return;
    }
    set({
      ...draft,
      objects: [
        ...(draft.objects || []),
        { ...box, label: tag, sources: ["review"] },
      ],
    });
    draw([]);
  }
  function save() {
    let next = draft;
    if (draft.segment && pending.length) {
      const bbox = bounds(pending),
        w = bbox.x_max - bbox.x_min,
        h = bbox.y_max - bbox.y_min;
      if (pending.length < 3 || !w || !h) {
        warn("Choose at least three corners around the object.");
        return;
      }
      const path =
        "M " +
        pending
          .map((p) => (p.x - bbox.x_min) / w + " " + (p.y - bbox.y_min) / h)
          .join(" L ") +
        " Z";
      next = { segment: { bbox, path } };
    } else if (pending.length) {
      warn("Finish the box or undo the first corner.");
      return;
    }
    if (!visual && !draft[textKey]?.trim()) {
      warn("Enter the corrected text.");
      return;
    }
    apply(next);
    dialog.current?.close();
  }
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-2">
        <button
          className="cta"
          onClick={() => {
            set(result);
            draw([]);
            warn("");
            select(undefined);
            edit(true);
            dialog.current?.showModal();
          }}
        >
          Correct result
        </button>
        <button
          className="subtle"
          onClick={() =>
            download(
              "sceneai-review.json",
              JSON.stringify(
                {
                  width: image.width,
                  height: image.height,
                  prompt,
                  original: original.current,
                  reviewed: result,
                },
                null,
                2,
              ),
            )
          }
        >
          Export review
        </button>
        {result.objects && (
          <button
            className="subtle"
            onClick={() =>
              download(
                "annotations.json",
                exportLabels([
                  {
                    width: image.width,
                    height: image.height,
                    path: "image.jpg",
                    boxes: result.objects!,
                  },
                ]),
              )
            }
          >
            Export COCO
          </button>
        )}
      </div>
      {original.current !== result && (
        <p>Edited for this image. Export before leaving or running again.</p>
      )}
      <dialog
        ref={dialog}
        onClose={() => edit(false)}
        className="review-dialog"
        aria-label="Correct result"
      >
        {editing && (
          <>
            <h2>Correct result</h2>
            {visual ? (
              <>
                <p>
                  {draft.segment
                    ? "Tap the outline in order to replace it."
                    : draft.objects
                      ? "Tap opposite corners to add a missing box."
                      : "Tap the image to add a missing point."}{" "}
                  Changes apply to this image only.
                </p>
                <div className="review-layout">
                  <div className="relative">
                    <img
                      src={image.dataUrl}
                      alt="Review target"
                      className="block w-full"
                    />
                    <svg
                      aria-label="Correction canvas"
                      className="absolute inset-0 w-full h-full cursor-crosshair"
                      viewBox="0 0 1000 1000"
                      preserveAspectRatio="none"
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        mark({
                          x: (e.clientX - r.left) / r.width,
                          y: (e.clientY - r.top) / r.height,
                        });
                      }}
                    >
                      {draft.objects?.map((o, i) => (
                        <rect
                          key={i}
                          x={o.x_min * 1000}
                          y={o.y_min * 1000}
                          width={(o.x_max - o.x_min) * 1000}
                          height={(o.y_max - o.y_min) * 1000}
                          strokeWidth={3}
                          stroke={active === i ? "orange" : "#bdf974"}
                          fill="none"
                        />
                      ))}
                      {draft.points?.map((o, i) => (
                        <circle
                          key={i}
                          cx={o.x * 1000}
                          cy={o.y * 1000}
                          r={10}
                          stroke="black"
                          fill={active === i ? "orange" : "#bdf974"}
                        />
                      ))}
                      {b && !pending.length && (
                        <path
                          d={draft.segment!.path}
                          transform={
                            "translate(" +
                            b.x_min * 1000 +
                            " " +
                            b.y_min * 1000 +
                            ") scale(" +
                            (b.x_max - b.x_min) * 1000 +
                            " " +
                            (b.y_max - b.y_min) * 1000 +
                            ")"
                          }
                          fill="#bdf97466"
                          stroke="#bdf974"
                          vectorEffect="non-scaling-stroke"
                        />
                      )}
                      <polyline
                        points={pending
                          .map((p) => [p.x * 1000, p.y * 1000].join(","))
                          .join(" ")}
                        stroke="orange"
                        strokeWidth={4}
                        fill="none"
                      />
                      {pending.map((p, i) => (
                        <circle
                          key={i}
                          cx={p.x * 1000}
                          cy={p.y * 1000}
                          r={7}
                          fill="orange"
                        />
                      ))}
                    </svg>
                  </div>
                  <div>
                    {!draft.segment && (
                      <label>
                        New label
                        <input
                          value={label}
                          maxLength={80}
                          onChange={(e) => name(e.target.value)}
                        />
                      </label>
                    )}
                    {pending.length > 0 && (
                      <button
                        className="subtle"
                        onClick={() => draw(pending.slice(0, -1))}
                      >
                        Undo corner
                      </button>
                    )}
                    <div className="review-rows">
                      {(draft.objects || draft.points)?.map((o, i) => (
                        <div
                          key={i}
                          onMouseEnter={() => select(i)}
                          onFocus={() => select(i)}
                        >
                          {i + 1}
                          <input
                            aria-label={"Label " + (i + 1)}
                            maxLength={80}
                            value={o.label ?? prompt}
                            onChange={(e) => {
                              const label = e.target.value;
                              if (draft.objects)
                                set({
                                  ...draft,
                                  objects: draft.objects.map((v, j) =>
                                    i === j
                                      ? {
                                          ...v,
                                          label,
                                          confidence: undefined,
                                          status: undefined,
                                          sources: ["review"],
                                        }
                                      : v,
                                  ),
                                });
                              else
                                set({
                                  ...draft,
                                  points: draft.points!.map((v, j) =>
                                    i === j ? { ...v, label } : v,
                                  ),
                                });
                            }}
                          />
                          <button
                            aria-label={"Remove " + (i + 1)}
                            onClick={() =>
                              set(
                                draft.objects
                                  ? {
                                      objects: draft.objects.filter(
                                        (_, j) => j !== i,
                                      ),
                                    }
                                  : {
                                      points: draft.points!.filter(
                                        (_, j) => j !== i,
                                      ),
                                    },
                              )
                            }
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <textarea
                className="w-full"
                aria-label="Corrected text"
                rows={6}
                value={draft[textKey]}
                onChange={(e) => set({ [textKey]: e.target.value })}
              />
            )}
            {warning && <p role="alert">{warning}</p>}
            <div className="flex flex-wrap gap-3">
              <button
                className="cta"
                disabled={(draft.objects || draft.points)?.some(
                  (o) => !(o.label ?? prompt).trim(),
                )}
                onClick={save}
              >
                Apply corrections
              </button>
              <button
                onClick={() => {
                  set(original.current);
                  draw([]);
                  warn("");
                }}
              >
                Restore original
              </button>
              <button onClick={() => dialog.current?.close()}>Cancel</button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
