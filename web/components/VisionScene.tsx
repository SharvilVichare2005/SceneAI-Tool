"use client";
import dynamic from "next/dynamic";
import { detect } from "@/services/inferenceApi";
import { Box, Columns2, Command, Volume2, VolumeX } from "lucide-react";
import { useEffectEvent } from "react";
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

const PhotonField = dynamic(() => import("./PhotonField"), { ssr: false });
function Score({ value, paused }: { value: number; paused: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (paused || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.textContent = value + "%";
      return;
    }
    const start = performance.now();
    let frame = 0;
    function step(now: number) {
      const t = Math.min(1, Math.max(0, (now - start) / 550));
      el.textContent = Math.round(value * (1 - (1 - t) ** 3)) + "%";
      if (t < 1) frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, paused]);
  return <b ref={ref}>{value}%</b>;
}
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
    compare([]);
    setMask([]);
    message("");
    set("Detect");
    toggle(true);
    filter(25);
    void demo(file);
  };
  const src = preview || "/alpine.webp";

  const [split, slide] = useState(50);
  const [pair, compare] = useState<Region[][]>([]);
  const [sound, mute] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const racing = mode === "Compare",
    layers = mode === "Layers";
  const commands = [
    "Detect",
    "Segment",
    "Inspect",
    "Layers",
    ...(localMode ? ["Compare"] : []),
  ];
  const drop = useEffectEvent((file: File) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return;
    load(file);
    document.getElementById("playground")?.scrollIntoView({ block: "center" });
  });
  useEffect(() => {
    function drag(e: DragEvent) {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    }
    function receive(e: DragEvent) {
      drag(e);
      const file = e.dataTransfer?.files[0];
      if (file) drop(file);
    }
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        dialog.current?.showModal();
      }
    }
    window.addEventListener("dragover", drag);
    window.addEventListener("drop", receive);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("dragover", drag);
      window.removeEventListener("drop", receive);
      window.removeEventListener("keydown", key);
    };
  }, []);
  async function choose(next: string) {
    dialog.current?.close();
    if (working || pending) return;
    set(next);
    toggle(true);
    if (sound && window.AudioContext) {
      const ctx = new AudioContext(),
        osc = ctx.createOscillator(),
        gain = ctx.createGain();
      gain.gain.value = 0.025;
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.1);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.11);
      osc.onended = () => void ctx.close();
    }
    if (next !== "Compare" || pair.length) return;
    busy(true);
    message("Running YOLO26n and Auto…");
    try {
      const image = preview || new URL(src, location.href).href;
      const both = await Promise.all(
        ["yolo26n", "auto"].map((model) => detect(image, "", undefined, model)),
      );
      compare(both.map((r) => r.objects));
      message("");
    } catch (e) {
      message((e as Error).message);
    } finally {
      busy(false);
    }
  }
  return (
    <>
      <Waves paused={paused} />
      <dialog ref={dialog} className="commands" aria-label="Vision commands">
        <form method="dialog">
          <button className="float-right">Close ×</button>
        </form>
        <h2>Vision commands</h2>
        {commands.map((m) => (
          <button
            key={m}
            disabled={working || pending}
            onClick={() => void choose(m)}
          >
            {m}
            <span>↵</span>
          </button>
        ))}
        {localMode && (
          <button
            disabled={working || pending}
            onClick={() => {
              dialog.current?.close();
              input.current?.click();
            }}
          >
            Upload photo <Upload size={16} />
          </button>
        )}
      </dialog>
      <div
        id="playground"
        className={"lens " + (paused ? "frozen" : "")}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          load(e.dataTransfer.files[0]);
        }}
      >
        <div className="lens-head">
          <span className="signal" />
          <b>
            {racing
              ? "Model race"
              : layers
                ? "Scene layers"
                : segmenting
                  ? "SAM 2"
                  : preview
                    ? "YOLO26n"
                    : "YOLO26n-seg"}
          </b>
          <span className="sample">
            {racing
              ? "Live comparison"
              : preview
                ? "Your image"
                : "Sample output"}
          </span>
          <button
            className="ml-auto"
            aria-label="Vision commands"
            title="Commands (Ctrl K)"
            onClick={() => dialog.current?.showModal()}
          >
            <Command />
          </button>
          <button
            aria-label="Sound effects"
            aria-pressed={sound}
            onClick={() => mute(!sound)}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <button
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
          className={
            "photo " +
            (layers ? "exploded " : "") +
            (mode === "Inspect" ? "zoom" : "")
          }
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
            {!paused && !racing && !layers && mode === "Detect" && (
              <PhotonField key={src} src={src} />
            )}
            {layers && <div className="mesh" aria-hidden />}
            {racing &&
              pair.map((group, index) => (
                <div
                  className={"race-plane side" + index}
                  key={index}
                  style={{
                    clipPath: index
                      ? "inset(0 0 0 " + split + "%)"
                      : "inset(0 " + (100 - split) + "% 0 0)",
                  }}
                >
                  {labels &&
                    group
                      .filter((b) => (b.confidence ?? 1) * 100 >= min)
                      .map((b, k) => (
                        <div
                          key={k}
                          className={"prediction " + (index ? "bike" : "")}
                          style={{
                            left: b.x_min * 100 + "%",
                            top: b.y_min * 100 + "%",
                            width: (b.x_max - b.x_min) * 100 + "%",
                            height: (b.y_max - b.y_min) * 100 + "%",
                          }}
                        >
                          <span>
                            {b.label}{" "}
                            {b.confidence != null
                              ? Math.round(b.confidence * 100) + "%"
                              : ""}
                          </span>
                        </div>
                      ))}
                </div>
              ))}
            {labels && (segmenting || layers) && mask.length > 0 && (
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
            {labels && !preview && (mode === "Segment" || layers) && (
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
              !racing &&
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
                    animationDelay: Math.min(i, 8) * 0.065 + "s",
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
                    {b.confidence != null && (
                      <Score
                        value={Math.round(b.confidence * 100)}
                        paused={paused}
                      />
                    )}
                  </span>
                </div>
              ))}
          </div>
          {racing && pair.length === 2 && (
            <>
              <div className="divider" style={{ left: split + "%" }}>
                <i>↔</i>
              </div>
              <input
                aria-label="Compare detections"
                className="split"
                type="range"
                value={split}
                onChange={(e) => slide(+e.target.value)}
              />
              <div className="race-tags">
                <b>YOLO26n · {pair[0].length}</b>
                <b>Auto · {pair[1].length}</b>
              </div>
            </>
          )}
          <div
            className="sweep"
            hidden={
              (!!preview && !working && !pending) ||
              (racing && !working) ||
              layers
            }
          />
          {(pending || working) && (
            <span className="processing">
              {pending ? "Detecting" : racing ? "Comparing" : "Tracing"}
            </span>
          )}
        </div>
        <div className="lens-controls">
          {(
            [
              ["Detect", Scan],
              ["Segment", Layers],
              ["Inspect", ZoomIn],
              ["Layers", Box],
              ["Compare", Columns2],
            ] as const
          )
            .filter(([m]) => localMode || m !== "Compare")
            .map(([m, Icon]) => (
              <button
                key={m}
                aria-pressed={mode === m}
                disabled={working || pending}
                onClick={() => void choose(m)}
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
                  racing
                    ? { yolo26n: pair[0], auto: pair[1] }
                    : segmenting
                      ? { normalizedPolygon: mask }
                      : visible,
                  null,
                  2,
                ),
              )
            }
          >
            <Download />
          </a>
        </div>
        <div className="tune" hidden={segmenting || racing}>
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
            {racing
              ? feedback || "Drag to compare · YOLO26n / Auto"
              : layers
                ? "Image · spatial grid · annotations"
                : segmenting
                  ? feedback || "Click an object to trace its outline"
                  : notice ||
                    (mode === "Inspect"
                      ? "Move over the image to zoom"
                      : "AI-generated scene · Precomputed results")}
          </small>
          {preview && !pending && !working && (
            <button
              onClick={() => {
                compare([]);
                setMask([]);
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
