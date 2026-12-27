"use client";
import { useEffect, useRef, useState } from "react";
import {
  Pause,
  Play,
  Eye,
  EyeOff,
  Download,
  Scan,
  Layers,
  ZoomIn,
  Upload,
  RotateCcw,
} from "lucide-react";
import samples from "@/constants/alpine.json";
import type { Region } from "@/types/api";
import { localMode } from "@/lib/local";

function Waves({ paused }: { paused: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext("2d")!;
    let frame = 0,
      last = -100,
      t = 0;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    function draw(now: number) {
      if (!paused && !media.matches) frame = requestAnimationFrame(draw);
      if (
        now - last < 40 ||
        document.hidden ||
        canvas.getBoundingClientRect().bottom < 0
      )
        return;
      last = now;
      t += 0.017;
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);
      for (let j = 0; j < 34; j++) {
        ctx.fillStyle =
          "rgba(64,224,190," + (0.12 + 0.22 * Math.sin(j * 0.09)) + ")";
        for (let x = 0; x < w; x += 8) {
          const y =
            h * 0.54 +
            Math.sin(x * 0.005 + t + j * 0.044) * 62 +
            Math.cos(x * 0.007 - t * 0.8) * 30 +
            j * 3;
          ctx.fillRect(x, y, 1.6, 1.6);
        }
      }
    }
    function start() {
      cancelAnimationFrame(frame);
      last = -100;
      draw(0);
    }
    start();
    media.addEventListener("change", start);
    window.addEventListener("resize", start);
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener("change", start);
      window.removeEventListener("resize", start);
    };
  }, [paused]);
  return <canvas ref={ref} className="wave-field" aria-hidden />;
}
type Prediction = Region & { points?: string };
export function VisionScene({
  preview,
  boxes,
  pending,
  notice,
  demo,
  reset,
}: {
  preview: string;
  boxes: Region[];
  pending: boolean;
  notice: string;
  demo: (f: File) => Promise<void>;
  reset: () => void;
}) {
  const [mode, set] = useState("Detect"),
    [labels, toggle] = useState(true),
    [paused, pause] = useState(false),
    [min, filter] = useState(25);
  const [mask, setMask] = useState<number[][]>([]);
  const [working, busy] = useState(false);
  const [feedback, message] = useState("");
  const segmenting = !!preview && mode === "Segment";
  const photo = useRef<HTMLImageElement>(null);
  async function segment(x: number, y: number) {
    if (!segmenting || pending || working) return;
    busy(true);
    message("Tracing mask…");
    toggle(true);
    try {
      const r = await fetch("/api/inference/mask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_url: preview, x, y }),
      });
      if (!r.ok) throw Error("SAM 2 unavailable. Try another image.");
      const { polygon } = await r.json();
      if (!Array.isArray(polygon) || polygon.length < 3)
        throw Error("Select a point inside an object.");
      const img = photo.current!;
      setMask(
        polygon.map(([x, y]) => [x / img.naturalWidth, y / img.naturalHeight]),
      );
      message("Mask ready · Select another point to replace");
    } catch (e) {
      message((e as Error).message);
    } finally {
      busy(false);
    }
  }
  const input = useRef<HTMLInputElement>(null);
  const data: Prediction[] = preview ? boxes : samples;
  const visible = data.filter((b) => (b.confidence ?? 1) * 100 >= min);
  const load = (file?: File) => {
    if (!file || pending || working || !localMode) return;
    setMask([]);
    message("");
    set("Detect");
    toggle(true);
    filter(25);
    void demo(file);
  };
  const src = preview || "/alpine.webp";
  return (
    <>
      <Waves paused={paused} />
      <div
        id="playground"
        className={"lens " + (paused ? "frozen" : "")}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          load(e.dataTransfer.files[0]);
        }}
      >
        <div className="lens-head">
          <span className="signal" />
          <b>{segmenting ? "SAM 2" : preview ? "YOLO26n" : "YOLO26n-seg"}</b>
          <span className="sample">
            {preview ? "Your image" : "Sample output"}
          </span>
          <button
            className="ml-auto"
            aria-label={labels ? "Hide labels" : "Show labels"}
            title="Toggle labels"
            onClick={() => toggle(!labels)}
          >
            {labels ? <Eye /> : <EyeOff />}
          </button>
          <button
            aria-label={paused ? "Play animation" : "Pause animation"}
            onClick={() => {
              pause(!paused);
            }}
          >
            {paused ? <Play /> : <Pause />}
          </button>
        </div>
        <div
          role={segmenting ? "button" : undefined}
          tabIndex={segmenting ? 0 : undefined}
          aria-label={
            segmenting
              ? "Select object to segment. Enter selects the center."
              : undefined
          }
          onKeyDown={(e) => {
            if (e.key === "Enter") void segment(0.5, 0.5);
          }}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            void segment(
              (e.clientX - r.left) / r.width,
              (e.clientY - r.top) / r.height,
            );
          }}
          className={"photo " + (mode === "Inspect" ? "zoom" : "")}
          onPointerMove={(e) => {
            const el = e.currentTarget,
              r = el.getBoundingClientRect();
            el.style.setProperty(
              "--zx",
              (100 * (e.clientX - r.x)) / r.width + "%",
            );
            el.style.setProperty(
              "--zy",
              (100 * (e.clientY - r.y)) / r.height + "%",
            );
          }}
        >
          <div className="plane">
            <img
              ref={photo}
              src={src}
              alt={
                preview
                  ? "Uploaded photo"
                  : "AI-generated cyclists on a mountain road"
              }
              fetchPriority="high"
              width={preview ? undefined : 1536}
              height={preview ? undefined : 1024}
            />
            {labels && segmenting && mask.length > 0 && (
              <svg
                className="absolute inset-0 w-full h-full"
                viewBox="0 0 1 1"
                preserveAspectRatio="none"
              >
                <polygon
                  points={mask.map((p) => p.join(",")).join(" ")}
                  stroke="white"
                  vectorEffect="non-scaling-stroke"
                  fill="#56ffd374"
                />
              </svg>
            )}
            {labels && !preview && mode === "Segment" && (
              <svg
                className="absolute inset-0 w-full h-full"
                viewBox="0 0 1536 1024"
              >
                {visible.map((b, i) => (
                  <polygon
                    key={i}
                    points={b.points}
                    fill={b.label === "person" ? "#44ffc2" : "#ffae47"}
                    fillOpacity=".42"
                    stroke="white"
                    strokeWidth="3"
                  />
                ))}
              </svg>
            )}
            {labels &&
              !segmenting &&
              visible.map((b, i) => (
                <div
                  key={mode + i}
                  className={
                    "prediction " +
                    (b.label === "bicycle" ? "bike " : "") +
                    (mode === "Segment" ? "mask" : "")
                  }
                  style={{
                    left: b.x_min * 100 + "%",
                    top: b.y_min * 100 + "%",
                    width: (b.x_max - b.x_min) * 100 + "%",
                    height: (b.y_max - b.y_min) * 100 + "%",
                    animationDelay: i * 0.1 + "s",
                  }}
                >
                  <span
                    style={{
                      top: b.y_min < 0.09 ? "0" : "auto",
                      bottom: b.y_min < 0.09 ? "auto" : "100%",
                      right: b.x_min > 0.7 ? 0 : "auto",
                    }}
                  >
                    {b.label}{" "}
                    {b.confidence != null &&
                      Math.round(b.confidence * 100) + "%"}
                  </span>
                </div>
              ))}
          </div>
          <div className="sweep" />
        </div>
        <div className="lens-controls">
          {(
            [
              ["Detect", Scan],
              ["Segment", Layers],
              ["Inspect", ZoomIn],
            ] as const
          ).map(([m, Icon]) => (
            <button
              key={m}
              aria-pressed={mode === m}
              disabled={working || pending}
              onClick={() => {
                set(m);
                toggle(true);
              }}
            >
              <Icon />
              {m}
            </button>
          ))}
          <a
            className="ml-auto"
            aria-label="Export predictions"
            title="Download normalized predictions as JSON"
            download="sceneai-predictions.json"
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(
                JSON.stringify(
                  segmenting ? { normalizedPolygon: mask } : visible,
                  null,
                  2,
                ),
              )
            }
          >
            <Download />
          </a>
        </div>
        <div className="tune" hidden={segmenting}>
          <label>
            Confidence{" "}
            <input
              type="range"
              min="0"
              max="100"
              value={min}
              onChange={(e) => filter(+e.target.value)}
            />{" "}
            {min}%
          </label>
          <span>{visible.length} objects</span>
        </div>
        <div className="lens-note">
          {localMode && (
            <>
              <button
                disabled={pending || working}
                onClick={() => input.current?.click()}
              >
                <Upload />
                Upload photo
              </button>
              <input
                hidden
                ref={input}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  load(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </>
          )}
          <small role="status">
            {segmenting
              ? feedback || "Click an object to trace its outline"
              : notice ||
                (mode === "Inspect"
                  ? "Move over the image to zoom"
                  : "AI-generated scene · Precomputed results")}
          </small>
          {preview && !pending && !working && (
            <button
              onClick={() => {
                reset();
                filter(25);
                set("Detect");
              }}
            >
              <RotateCcw /> Reset
            </button>
          )}
        </div>
      </div>
    </>
  );
}
