"use client";
import { useWords } from "./Locale";
import { useEffect, useState, useRef } from "react";
import { Stage, Layer, Image as Picture, Rect, Line, Text } from "react-konva";
import type { Box } from "@/lib/labels";
export default function Canvas({
  src,
  initial,
  onDirty,
  save,
}: {
  src: string;
  initial: Box[];
  onDirty: (dirty: boolean) => void;
  save: (boxes: Box[]) => void;
}) {
  const t = useWords();
  const [img, show] = useState<HTMLImageElement>(),
    [history, set] = useState([initial]),
    [index, go] = useState(0),
    [tool, mode] = useState("Box"),
    [label, name] = useState("object"),
    [zoom, scale] = useState(1),
    [points, draw] = useState<number[]>([]),
    [error, say] = useState("");
  const host = useRef<HTMLDivElement>(null),
    [width, size] = useState(600);
  const boxes = history[index];
  const dirty = JSON.stringify(boxes) !== JSON.stringify(initial);
  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      onDirty(false);
    };
  }, [dirty, onDirty]);

  const [hidden, hide] = useState<Set<Box>>(new Set()),
    [locked, lock] = useState<Set<Box>>(new Set());
  const toggle = (values: Set<Box>, b: Box) => {
    const next = new Set(values);
    if (next.has(b)) next.delete(b);
    else next.add(b);
    return next;
  };
  function shift(i: number, dx: number, dy: number) {
    const b = boxes[i];
    if (locked.has(b)) return;
    const x = Math.max(-b.x_min, Math.min(dx, 1 - b.x_max)),
      y = Math.max(-b.y_min, Math.min(dy, 1 - b.y_max));
    const updated = {
      ...b,
      x_min: b.x_min + x,
      x_max: b.x_max + x,
      y_min: b.y_min + y,
      y_max: b.y_max + y,
      polygon: b.polygon?.map((p, j) => p + (j % 2 ? y : x)),
    };
    change(boxes.map((a, j) => (j === i ? updated : a)));
  }
  function reorder(i: number, delta: number) {
    const next = boxes.slice();
    next.splice(i + delta, 0, ...next.splice(i, 1));
    change(next);
  }
  const pan = useRef<number[] | null>(null);
  const [classes, setClasses] = useState<string[]>([]);
  const [viewport, view] = useState([0, 0, 1, 1]);
  const names = Array.from(
    new Set([...classes, ...boxes.map((b) => b.label || "object")]),
  );
  function measure() {
    const el = host.current;
    if (el && el.scrollWidth && el.scrollHeight)
      view([
        el.scrollLeft / el.scrollWidth,
        el.scrollTop / el.scrollHeight,
        el.clientWidth / el.scrollWidth,
        el.clientHeight / el.scrollHeight,
      ]);
  }
  useEffect(() => {
    const id = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(id);
  }, [width, zoom, img]);
  useEffect(() => {
    const image = new Image();
    image.onload = () => show(image);
    image.src = src;
    const obs = new ResizeObserver(([e]) => size(e.contentRect.width));
    obs.observe(host.current!);
    return () => obs.disconnect();
  }, [src]);
  function undo() {
    go(Math.max(0, index - 1));
  }
  function redo() {
    go(Math.min(history.length - 1, index + 1));
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
      if (!e.metaKey && !e.ctrlKey && ["b", "p", "h"].includes(e.key)) {
        mode(e.key === "b" ? "Box" : e.key === "p" ? "Polygon" : "Pan");
        draw([]);
      }
      if (e.key === "Escape") draw([]);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function change(next: Box[]) {
    set([...history.slice(0, index + 1), next]);
    go(index + 1);
    draw([]);
  }
  function finish(p: number[], poly: boolean) {
    const xs = p.filter((_, i) => i % 2 === 0),
      ys = p.filter((_, i) => i % 2 === 1);
    if (p.length < (poly ? 6 : 4)) return;
    if (
      !label.trim() ||
      Math.min(...xs) === Math.max(...xs) ||
      Math.min(...ys) === Math.max(...ys)
    ) {
      say("Enter a class and select a nonempty region.");
      draw([]);
      return;
    }
    say("");
    change([
      ...boxes,
      {
        x_min: Math.min(...xs),
        y_min: Math.min(...ys),
        x_max: Math.max(...xs),
        y_max: Math.max(...ys),
        label,
        ...(poly ? { polygon: p } : {}),
      },
    ]);
  }
  const w = width * zoom,
    h = img ? (w * img.height) / img.width : 1;
  const coords = (p: number[]) => p.map((v, i) => v * (i % 2 ? h : w));
  async function click(x: number, y: number) {
    if (tool === "SAM 2") {
      say("Generating mask…");
      try {
        const r = await fetch("/api/inference/mask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ x, y, image_url: src }),
        });
        if (!r.ok) throw Error();
        const { polygon } = await r.json();
        say(polygon.length ? "" : "No mask found");
        finish(
          polygon.flatMap(([a, b]: number[]) => [
            a / img!.width,
            b / img!.height,
          ]),
          true,
        );
      } catch {
        say("Mask unavailable. Try a manual polygon.");
      }
      return;
    }
    const next = [...points, x, y];
    if (tool === "Box" && next.length === 4) finish(next, false);
    else draw(next);
  }
  return (
    <section className="panel">
      <div className="flex flex-wrap items-center gap-4 mb-3">
        <select
          value={tool}
          onChange={(e) => {
            mode(e.target.value);
            draw([]);
          }}
        >
          <option>Box</option>
          <option>Polygon</option>
          <option>SAM 2</option>
          <option>Pan</option>
          <option>Move</option>
        </select>
        <input
          list="scene-classes"
          aria-label="Label class"
          value={label}
          onChange={(e) => name(e.target.value)}
        />
        <datalist id="scene-classes">
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <button
          onClick={() => {
            if (label.trim())
              setClasses([...new Set([...classes, label.trim()])]);
          }}
        >
          {t("Add class")}
        </button>
        <button onClick={undo}>{t("Undo")}</button>
        <button onClick={redo}>{t("Redo")}</button>
        <button onClick={() => scale(Math.min(3, zoom + 0.25))}>Zoom +</button>
        <button onClick={() => scale(Math.max(1, zoom - 0.25))}>−</button>
        {tool === "Polygon" && (
          <button onClick={() => finish(points, true)}>
            {t("Finish polygon")}
          </button>
        )}
        {dirty && (
          <>
            <span role="status" className="text-sm font-semibold">
              Unsaved labels
            </span>
            <button
              onClick={() => {
                set([initial]);
                go(0);
                draw([]);
              }}
            >
              Discard edits
            </button>
          </>
        )}
        <button
          disabled={boxes.some((b) => !b.label?.trim())}
          className="cta"
          onClick={() => save(boxes)}
        >
          {t("Save labels")}
        </button>
      </div>
      <p className="mb-4 text-sm">
        {error ||
          (tool === "Move"
            ? "Drag a box or polygon."
            : tool === "Pan"
              ? "Drag to move the view."
              : tool === "Box"
                ? "Click two opposite corners."
                : tool === "Polygon"
                  ? "Click each vertex, then finish."
                  : "Click an object.")}{" "}
        Save before switching images.
      </p>
      <div className="flex gap-3 items-center flex-wrap mb-3">
        <button
          className="relative w-28 overflow-hidden rounded-lg"
          aria-label="Minimap"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect(),
              el = host.current!;
            el.scrollTo(
              ((e.clientX - rect.left) / rect.width) * el.scrollWidth -
                el.clientWidth / 2,
              ((e.clientY - rect.top) / rect.height) * el.scrollHeight -
                el.clientHeight / 2,
            );
          }}
        >
          <img src={src} alt="" />
          <span
            className="absolute border-2 border-white bg-violet-400/20"
            style={{
              left: viewport[0] * 100 + "%",
              top: viewport[1] * 100 + "%",
              width: viewport[2] * 100 + "%",
              height: viewport[3] * 100 + "%",
            }}
          />
        </button>
        <small>B · Box　P · Polygon　H · Pan　Esc · Cancel</small>
        {names.map((n) => (
          <button
            key={n}
            className="rounded-xl border px-3 py-1"
            onClick={() => name(n)}
          >
            {n}
          </button>
        ))}
      </div>
      <div
        ref={host}
        onScroll={measure}
        className="overflow-auto max-h-[70vh]"
        style={{ cursor: tool === "Pan" ? "grab" : "crosshair" }}
        onPointerDownCapture={(e) => {
          if (tool === "Pan") {
            e.currentTarget.setPointerCapture(e.pointerId);
            pan.current = [
              e.clientX,
              e.clientY,
              e.currentTarget.scrollLeft,
              e.currentTarget.scrollTop,
            ];
          }
        }}
        onPointerUp={() => (pan.current = null)}
        onPointerCancel={() => (pan.current = null)}
        onPointerMove={(e) => {
          if (pan.current) {
            const [x, y, l, t] = pan.current;
            e.currentTarget.scrollTo(l + x - e.clientX, t + y - e.clientY);
          }
        }}
      >
        {img && (
          <Stage
            width={w}
            height={h}
            onPointerDown={(e) => {
              const p = e.target.getStage()?.getPointerPosition();
              if (p && tool !== "Pan" && tool !== "Move")
                click(p.x / w, p.y / h);
            }}
          >
            <Layer>
              <Picture image={img} width={w} height={h} />
              {boxes.map((b, i) =>
                hidden.has(b) ? null : b.polygon ? (
                  <Line
                    key={i}
                    draggable={tool === "Move" && !locked.has(b)}
                    onDragEnd={(e) => {
                      shift(i, e.target.x() / w, e.target.y() / h);
                      e.target.position({ x: 0, y: 0 });
                    }}
                    points={coords(b.polygon)}
                    stroke="#68ffbf"
                    fill="#68ffbf44"
                    closed
                  />
                ) : (
                  <Rect
                    key={i}
                    draggable={tool === "Move" && !locked.has(b)}
                    onDragEnd={(e) =>
                      shift(
                        i,
                        e.target.x() / w - b.x_min,
                        e.target.y() / h - b.y_min,
                      )
                    }
                    x={b.x_min * w}
                    y={b.y_min * h}
                    width={(b.x_max - b.x_min) * w}
                    height={(b.y_max - b.y_min) * h}
                    stroke="#68ffbf"
                    strokeWidth={2}
                  />
                ),
              )}
              {boxes.map((b, i) => (
                <Text
                  key={i}
                  x={b.x_min * w}
                  y={b.y_min * h}
                  listening={false}
                  visible={!hidden.has(b)}
                  text={b.label}
                  fill="white"
                  shadowColor="black"
                  shadowBlur={3}
                  fontSize={16}
                />
              ))}
              <Line points={coords(points)} stroke="yellow" />
              {points.map((v, i) =>
                i % 2 ? null : (
                  <Rect
                    key={i}
                    x={v * w - 3}
                    y={points[i + 1] * h - 3}
                    width={6}
                    height={6}
                    fill="yellow"
                  />
                ),
              )}
            </Layer>
          </Stage>
        )}
      </div>
      <h3 className="font-bold my-4">
        {t("Layers")} · {boxes.length}
      </h3>
      {boxes.map((b, i) => (
        <div key={i} className="flex flex-wrap items-center gap-3 mb-2">
          <input
            disabled={locked.has(b)}
            value={b.label || ""}
            onChange={(e) =>
              change(
                boxes.map((a, j) =>
                  i === j ? { ...a, label: e.target.value } : a,
                ),
              )
            }
          />
          {b.confidence !== undefined && Math.round(b.confidence * 100) + "%"}
          <button onClick={() => hide(toggle(hidden, b))}>
            {hidden.has(b) ? "Show" : "Hide"}
          </button>
          <button onClick={() => lock(toggle(locked, b))}>
            {locked.has(b) ? "Unlock" : "Lock"}
          </button>
          <button
            aria-label="Bring forward"
            disabled={locked.has(b) || i === boxes.length - 1}
            onClick={() => reorder(i, 1)}
          >
            ↑
          </button>
          <button
            aria-label="Send backward"
            disabled={locked.has(b) || !i}
            onClick={() => reorder(i, -1)}
          >
            ↓
          </button>
          <button
            disabled={locked.has(b)}
            onClick={() => change(boxes.filter((_, j) => i !== j))}
          >
            {t("Remove")}
          </button>
        </div>
      ))}
    </section>
  );
}
