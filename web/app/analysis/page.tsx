"use client";
import { ImageUploader } from "@/components/ImageUploader";
import { setSelectedImage } from "@/services/imageStore";
import { sampleImage, sceneCaption } from "@/lib/sceneCaption";
import { ScanVolume } from "@/components/ScanVolume";
import { Box, Eye, EyeOff, ScanLine, Layers3 } from "lucide-react";
import { Notebook, createTransfer } from "@/components/Notebook";
import { PredictionReview } from "@/components/PredictionReview";
import { localMode } from "@/lib/local";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  Loader2,
  Scissors,
  ArrowLeft,
  Type,
  HelpCircle,
  AlertTriangle,
  SquareDashed,
  MapPin,
  Zap,
  Target,
  Brain,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Layers,
  Copy,
  Check,
} from "lucide-react";
import { ModeSelector } from "@/components/ModeSelector";
import { ClassPicker } from "@/components/ClassPicker";
import { BoundingBoxOverlay } from "@/components/BoundingBoxOverlay";
import { PointMarkerOverlay } from "@/components/PointMarkerOverlay";
import { SegmentOverlay } from "@/components/SegmentOverlay";
import InferenceApi, { type CaptionLength } from "@/services/inferenceApi";
import type {
  AnalysisMode,
  Region,
  Point as PointType,
  SegmentResponse,
} from "@/types/api";
import {
  getRenderedImageLayout,
  createCutoutWithBbox,
} from "@/services/imageUtils";
import {
  getSelectedImage,
  setCutout,
  clearSelectedImage,
} from "@/services/imageStore";
import { useServer } from "@/context/ServerContext";
import Link from "next/link";

interface ResultType {
  caption?: string;
  answer?: string;
  objects?: Region[];
  points?: PointType[];
  segment?: { path: string; bbox: Region };
}

type ModelTier = "fast" | "balanced" | "high";

interface ModelOption {
  id: string;
  name: string;
  tier: ModelTier;
  latency: string;
  accuracy: string;
  description: string;
  badge: string;
}

function presets(tier: ModelTier, sizes: string[]): ModelOption[] {
  return ["yolo26", "yolo11", "yolov8"].flatMap((f) =>
    sizes.map((size) => ({
      id: f + size,
      name: f + size,
      tier,
      accuracy: "COCO",
      latency: tier,
      description: "Detection and segmentation",
      badge: tier,
    })),
  );
}
const MODEL_PRESETS = {
  fast: presets("fast", ["n"]),
  balanced: presets("balanced", ["s", "m"]),
  high: presets("high", ["l", "x"]),
};
export default function AnalysisPage() {
  const router = useRouter();
  const { baseUrl, status } = useServer();

  const [image, setImage] = useState<ReturnType<typeof getSelectedImage>>(null);
  const [selectedMode, setSelectedMode] = useState<AnalysisMode>("detect");
  const [vision, setVision] = useState("");
  const [engines, setEngines] = useState<{
    cuda: boolean;
    qwen35: boolean;
    sam3: boolean;
    compact?: boolean;
    paddle?: boolean;
    segment?: boolean;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/inference/model", {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.capabilities) setEngines(data.capabilities);
        if (data?.capabilities?.compact) setDetector("onnx");
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const compact = engines ? !!engines.compact : !localMode;
  const languageMode = selectedMode === "caption" || selectedMode === "query";
  const [code, setCode] = useState("");
  const notebook = vision === "sam3-colab" || vision === "qwen-colab";
  const cloud = vision.startsWith("cloud:") || vision === "paddle" || notebook;
  const unavailable =
    compact &&
    ((selectedMode === "segment" && !engines?.segment) ||
      (selectedMode === "query" && !cloud));
  const [selectedTier, setSelectedTier] = useState<ModelTier>("fast");
  const [detector, setDetector] = useState("");
  const [selectedModelId, setSelectedModelId] = useState<string>("yolo26n");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResultType>({});
  const [inputText, setInputText] = useState("");
  const [selectedClass, setSelectedClass] = useState("");
  useEffect(
    () => setCode(""),
    [vision, image?.dataUrl, inputText, selectedMode, selectedClass],
  );
  const [confidence, setConfidence] = useState(20);
  const [detectAll, setDetectAll] = useState(false);
  const [captionLength, setCaptionLength] = useState<CaptionLength>("normal");
  const [isProcessingCutout, setIsProcessingCutout] = useState(false);
  const [copied, setCopied] = useState(false);
  const [highlightedBoxIndex, setHighlightedBoxIndex] = useState<number | null>(
    null,
  );

  const [depth, setDepth] = useState(false);
  const [visible, setVisible] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const [measuredWidth, setMeasuredWidth] = useState(0);

  useEffect(() => {
    if (!containerRef.current) return;
    const el = containerRef.current;
    const ro = new ResizeObserver((entries) => {
      setMeasuredWidth(entries[0].contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [image?.dataUrl]);

  // Load image on mount
  useEffect(() => {
    setImage(getSelectedImage());
    const onFocus = () => setImage(getSelectedImage());
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // Clear results on mode change
  useEffect(() => {
    setResult({});
    setError(null);
    setSelectedClass("");
    setDetectAll(selectedMode === "detect");
  }, [selectedMode]);

  useEffect(() => {
    setResult({});
    setError(null);
    setVisible(true);
    setHighlightedBoxIndex(null);
  }, [
    selectedClass,
    detectAll,
    confidence,
    selectedModelId,
    image?.dataUrl,
    selectedMode,
    vision,
    detector,
    captionLength,
    inputText,
  ]);

  // When tier changes, update default selected model
  const handleTierChange = (tier: ModelTier) => {
    setSelectedTier(tier);
    setSelectedModelId(MODEL_PRESETS[tier][0].id);
  };

  const aspect = image ? image.width / image.height : 1;
  const containerWidth = measuredWidth || 1;
  const containerHeight = containerWidth / aspect;
  const imageLayout = getRenderedImageLayout(
    containerWidth,
    containerHeight,
    aspect,
  );

  const handleAnalyze = useCallback(async () => {
    if (unavailable) return;
    if (!image) {
      setError("No image selected");
      return;
    }
    setVisible(true);
    setResult({});
    setIsLoading(true);
    setError(null);
    try {
      if (notebook) {
        const prompt =
          selectedMode === "segment"
            ? selectedClass.trim()
            : selectedMode === "query"
              ? inputText.trim()
              : "Describe the image.";
        if (!prompt) throw Error("Enter a question or an object to segment.");
        setCode(
          await createTransfer({
            task: vision === "sam3-colab" ? "sam3" : "qwen",
            image_url: image.dataUrl,
            prompt,
          }),
        );
        return;
      }
      switch (selectedMode) {
        case "caption": {
          if (compact && !cloud) {
            const [detections, pixels] = await Promise.all([
              InferenceApi.detect(image.dataUrl, "", baseUrl, "onnx", "fast"),
              sampleImage(image.dataUrl),
            ]);
            setResult({
              caption: sceneCaption(detections.objects, pixels, captionLength),
            });
            break;
          }
          const r = await InferenceApi.caption(
            image.dataUrl,
            captionLength,
            baseUrl,
            ["caption", "query"].includes(selectedMode) && vision
              ? vision
              : selectedModelId,
            selectedTier,
          );
          setResult({ caption: r.caption });
          break;
        }
        case "query": {
          if (!inputText.trim()) {
            setError("Please enter a question about the image");
            break;
          }
          const r = await InferenceApi.query(
            image.dataUrl,
            inputText.trim(),
            baseUrl,
            ["caption", "query"].includes(selectedMode) && vision
              ? vision
              : selectedModelId,
            selectedTier,
          );
          setResult({ answer: r.answer });
          break;
        }
        case "detect": {
          if (!detectAll && !selectedClass) {
            setError("Please pick a class to detect, or toggle “All objects”");
            break;
          }
          const r = await InferenceApi.detect(
            image.dataUrl,
            detectAll ? "" : selectedClass,
            baseUrl,
            compact ? "onnx" : detector || selectedModelId,
            selectedTier,
            confidence / 100,
          );
          setResult({ objects: r.objects });
          break;
        }
        case "point": {
          if (!selectedClass) {
            setError("Please pick a class to locate");
            break;
          }
          const r = await InferenceApi.point(
            image.dataUrl,
            selectedClass,
            baseUrl,
            compact ? "onnx" : selectedModelId,
            selectedTier,
            confidence / 100,
          );
          setResult({ points: r.points });
          break;
        }
        case "segment": {
          if (!selectedClass) {
            setError("Please pick a class to segment");
            break;
          }
          const r = await InferenceApi.segment(
            image.dataUrl,
            selectedClass,
            baseUrl,
            ["caption", "query"].includes(selectedMode) && vision
              ? vision
              : selectedModelId,
            selectedTier,
          );
          if (!r.path) throw Error("No outline found. Try a different object.");
          setResult({ segment: { path: r.path, bbox: r.bbox } });
          break;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Inference error");
    } finally {
      setIsLoading(false);
    }
  }, [
    image,
    compact,
    cloud,
    notebook,
    unavailable,
    selectedMode,
    inputText,
    selectedClass,
    detectAll,
    confidence,
    captionLength,
    baseUrl,
    vision,
    selectedModelId,
    detector,
    selectedTier,
  ]);

  const handleCreateCutout = useCallback(async () => {
    if (!image || !result.segment) return;
    setIsProcessingCutout(true);
    try {
      const cutout = await createCutoutWithBbox(
        image.dataUrl,
        result.segment.path,
        result.segment.bbox,
      );
      setCutout(cutout, image.dataUrl);
      router.push("/editor");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create cutout");
    } finally {
      setIsProcessingCutout(false);
    }
  }, [image, result.segment, router]);

  const copyResultText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const renderInputArea = () => {
    if (selectedMode === "caption") {
      return (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500">Caption Length</p>
          <div className="flex gap-2">
            {(["short", "normal", "long"] as CaptionLength[]).map((len) => (
              <button
                key={len}
                onClick={() => setCaptionLength(len)}
                className={`flex-1 rounded-xl border py-2.5 text-xs font-bold capitalize transition ${
                  captionLength === len
                    ? "border-violet-600 bg-violet-600 text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                }`}
              >
                {len}
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (selectedMode === "query") {
      return (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
              Ask any question about the image:
            </p>
            <span className="text-[11px] font-medium text-slate-400">
              e.g. &ldquo;name of the soccer player in photo&rdquo;
            </span>
          </div>
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isLoading}
            rows={2}
            placeholder="e.g. name of the soccer player in photo, what team is he on, count the cars..."
            className="w-full resize-none rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-900 shadow-sm"
          />
        </div>
      );
    }

    const label =
      selectedMode === "detect"
        ? "Object class or colour and class"
        : selectedMode === "point"
          ? "Find an object"
          : "Object to segment";

    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
            {label}
          </p>
          <span className="text-[11px] text-slate-400">
            Try “blue car” or “person”
          </span>
        </div>

        {selectedMode === "detect" && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setDetectAll(true);
                setSelectedClass("");
              }}
              className={`flex-1 rounded-xl border py-2 text-xs font-bold transition ${
                detectAll && !selectedClass
                  ? "border-violet-600 bg-violet-600 text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              {detectAll && !selectedClass
                ? "✓ Detecting All Objects"
                : "Detect All Objects"}
            </button>
            {detectAll && !selectedClass && (
              <button
                type="button"
                onClick={() => setDetectAll(false)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
              >
                Specific Search
              </button>
            )}
          </div>
        )}

        <ClassPicker
          value={selectedClass}
          onChange={(val) => {
            setSelectedClass(val);
            setDetectAll(!val && selectedMode === "detect");
          }}
          disabled={isLoading}
          placeholder={
            selectedMode === "detect"
              ? "Type object name to search (e.g. player, car, dog, bottle, chair)..."
              : selectedMode === "segment"
                ? "Type object name to segment (e.g. player, person, ball, car)..."
                : "Type object name to locate points..."
          }
        />
      </div>
    );
  };

  const renderResult = () => {
    if (error) {
      return (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
          <AlertTriangle size={17} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      );
    }
    if (result.caption) {
      return (
        <ResultCard
          icon={<Type size={18} />}
          title={
            vision === "paddle"
              ? "Extracted text"
              : compact && !cloud
                ? "Scene summary"
                : "Generated Caption"
          }
          text={result.caption}
          onCopy={() => copyResultText(result.caption!)}
          copied={copied}
        />
      );
    }
    if (result.answer) {
      return (
        <ResultCard
          icon={<HelpCircle size={18} />}
          title="Visual Intelligence Answer"
          text={result.answer}
          onCopy={() => copyResultText(result.answer!)}
          copied={copied}
        />
      );
    }
    if (result.objects) {
      return (
        <div className="space-y-3">
          <ResultCard
            icon={<SquareDashed size={18} />}
            title="Detection Results"
            text={`${result.objects.length} object${result.objects.length === 1 ? "" : "s"} identified`}
          />
          {result.objects.some((box) => box.status) && (
            <div
              className="max-h-28 overflow-auto space-y-1 text-xs"
              aria-live="polite"
            >
              {result.objects.map((box, index) => (
                <p key={index}>
                  {box.label} ·{" "}
                  {box.status === "confirmed" ? "Two models agree" : "Not sure"}
                  {" · "}
                  {box.sources?.join(" + ")}
                </p>
              ))}
            </div>
          )}
          {result.objects.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <section className="w-full space-y-2 text-sm">
                <h3 className="font-bold">Class distribution</h3>
                {Array.from(
                  new Set(result.objects.map((b) => b.label || "Object")),
                ).map((label) => {
                  const count = result.objects!.filter(
                    (b) => (b.label || "Object") === label,
                  ).length;
                  return (
                    <div className="flex gap-3 items-center" key={label}>
                      {label}
                      <progress value={count} max={result.objects!.length} />
                      {count}
                    </div>
                  );
                })}
                <h3 className="font-bold">Confidence</h3>
                {[0, 0.2, 0.4, 0.6, 0.8].map((low, j) => {
                  const count = result.objects!.filter(
                    (b) =>
                      b.confidence !== undefined &&
                      b.confidence >= low &&
                      (j === 4 || b.confidence < (j + 1) / 5),
                  ).length;
                  return (
                    <div key={j} className="flex gap-3 items-center">
                      {j * 20}–{j * 20 + 20}%
                      <progress max={result.objects!.length} value={count} />
                      {count}
                    </div>
                  );
                })}
              </section>
              {result.objects.map((obj, i) => (
                <button
                  key={i}
                  type="button"
                  onMouseEnter={() => setHighlightedBoxIndex(i)}
                  onMouseLeave={() => setHighlightedBoxIndex(null)}
                  onClick={() =>
                    setHighlightedBoxIndex((prev) => (prev === i ? null : i))
                  }
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition shadow-sm ${
                    highlightedBoxIndex === i
                      ? "border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-500/50 dark:border-amber-500 dark:bg-amber-950/60 dark:text-amber-200"
                      : "border-slate-200 bg-white text-slate-700 hover:border-violet-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                  }`}
                >
                  <span className="capitalize">
                    {obj.label || selectedClass}
                  </span>
                  <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-extrabold text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                    {obj.confidence === undefined
                      ? "Manual"
                      : Math.round(obj.confidence * 100) + "%"}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }
    if (result.points) {
      return (
        <ResultCard
          icon={<MapPin size={18} />}
          title="Point Markers"
          text={
            result.points.length
              ? result.points.length +
                (result.points.length === 1 ? " match for " : " matches for ") +
                selectedClass +
                ". Hover or focus a marker for its coordinates."
              : "No confident matches for " +
                selectedClass +
                ". Try a broader search."
          }
        />
      );
    }
    if (result.segment) {
      return (
        <div className="space-y-3">
          <ResultCard
            icon={<Scissors size={18} />}
            title="Polygon Segmentation"
            text="Check the outline before creating a cutout."
          />
          <button
            onClick={handleCreateCutout}
            disabled={isProcessingCutout || isLoading}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3.5 text-xs font-bold text-white shadow-lg shadow-emerald-600/30 transition hover:bg-emerald-500 disabled:opacity-60"
          >
            {isProcessingCutout ? (
              <>
                <Loader2 size={16} className="animate-spin" /> Processing
                cutout…
              </>
            ) : (
              <>
                <Scissors size={16} /> Create Cutout &amp; Edit on Canvas
              </>
            )}
          </button>
        </div>
      );
    }
    return null;
  };

  const renderOverlays = () => {
    if (result.objects && result.objects.length > 0) {
      return (
        <BoundingBoxOverlay
          boxes={result.objects}
          imageLayout={imageLayout}
          objectName={selectedClass}
          highlightedIndex={highlightedBoxIndex}
        />
      );
    }
    if (result.points && result.points.length > 0) {
      return (
        <PointMarkerOverlay
          points={result.points}
          imageLayout={imageLayout}
          objectName={selectedClass}
        />
      );
    }
    if (result.segment) {
      return (
        <SegmentOverlay
          svgPath={result.segment.path}
          bbox={result.segment.bbox}
          imageWidth={containerWidth}
          imageHeight={containerHeight}
          imageLayout={imageLayout}
        />
      );
    }
    return null;
  };

  if (!image) {
    return (
      <div className="vision-lab lab-empty">
        <div className="empty-card">
          <ScanVolume />
          <span className="lab-tag">SceneAI / Vision studio</span>
          <h1>Analyze an image</h1>
          <p>Find objects, pinpoint details or generate a scene summary.</p>
          <ImageUploader
            onSelected={(img) => {
              setSelectedImage(img);
              setImage(img);
            }}
          />
          <Link
            href="/datasets"
            className="rounded-xl bg-violet-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-violet-500"
          >
            Open datasets
          </Link>
        </div>
      </div>
    );
  }

  const activeModelInfo =
    MODEL_PRESETS[selectedTier].find((m) => m.id === selectedModelId) ||
    MODEL_PRESETS[selectedTier][0];

  return (
    <div className="vision-lab">
      <div className="lab-shell">
        <div className="lab-title">
          <div>
            <ScanVolume />
            <div>
              <span className="lab-tag">Workspace / Computer vision</span>
              <h1>Vision studio</h1>
            </div>
          </div>
          <button
            disabled={isLoading}
            onClick={() => {
              setDepth(false);
              clearSelectedImage();
              setImage(null);
              setResult({});
            }}
            className="flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-violet-600"
          >
            <ArrowLeft size={15} /> Upload new image
          </button>
        </div>

        <div className="lab-grid">
          <section className="viewport">
            <header>
              <span>
                <ScanLine size={16} /> Viewport
              </span>
              <div>
                <button
                  aria-pressed={visible}
                  onClick={() => setVisible(!visible)}
                  title="Toggle annotations"
                >
                  {visible ? <Eye size={16} /> : <EyeOff size={16} />} Labels
                </button>
                <button aria-pressed={depth} onClick={() => setDepth(!depth)}>
                  <Box size={16} /> 3D view
                </button>
              </div>
            </header>
            <div className={depth ? "lab-stage raised" : "lab-stage"}>
              <div
                ref={containerRef}
                className="lab-plane"
                style={{
                  aspectRatio: image.width / image.height,
                  maxWidth: "calc(64vh * " + aspect + ")",
                }}
              >
                <img
                  src={image.dataUrl}
                  alt="analysis target"
                  className="h-full w-full object-contain"
                />
                <div className="depth-grid" />
                <div className="lab-marks">{visible && renderOverlays()}</div>
                {isLoading && <div aria-hidden className="sweep active-beam" />}
              </div>
            </div>
            <footer>
              <span>
                {image.width} × {image.height} PX
              </span>
              <span aria-live="polite">
                {isLoading
                  ? "Analyzing…"
                  : result.points
                    ? result.points.length + " points"
                    : result.objects
                      ? result.objects.length + " detections"
                      : depth
                        ? "Layer preview"
                        : "Fit to frame"}
              </span>
            </footer>
          </section>
          <aside className="lab-tools">
            <h2>
              <Layers3 size={18} /> Analysis tools
            </h2>

            <ModeSelector
              compact={compact}
              canSegment={engines?.segment}
              selectedMode={selectedMode}
              onModeChange={(mode) => {
                if (compact && mode !== selectedMode) setVision("");
                setSelectedMode(mode);
              }}
              disabled={isLoading}
            />

            {compact ? (
              <section className="lab-engine space-y-2 rounded-xl border border-violet-500/30 bg-violet-500/5 p-4 text-sm">
                {languageMode ? (
                  <>
                    <label className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                      Vision engine
                      <select
                        aria-label="Vision model"
                        className="rounded-lg border border-slate-500/40 bg-white p-2 dark:bg-slate-900"
                        disabled={isLoading}
                        value={cloud ? vision : ""}
                        onChange={(e) => {
                          setVision(e.target.value);
                          setResult({});
                          setError(null);
                        }}
                      >
                        <option value="">
                          {selectedMode === "caption"
                            ? "Scene summary · Free"
                            : "Select a provider"}
                        </option>
                        {selectedMode === "caption" && engines?.paddle && (
                          <option value="paddle">PaddleOCR · Read text</option>
                        )}
                        {!localMode && (
                          <option value="qwen-colab">Qwen3.5-2B · Colab</option>
                        )}
                        {!localMode &&
                          ["gemini", "openrouter", "groq", "huggingface"].map(
                            (p) => (
                              <option key={p} value={"cloud:" + p}>
                                Cloud · {p}
                              </option>
                            ),
                          )}
                      </select>
                    </label>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {notebook
                        ? "Interactive Colab session. Run the notebook to return your result."
                        : vision === "paddle"
                          ? "Read printed text with PP-OCRv4 on the cloud CPU."
                          : selectedMode === "caption" && !cloud
                            ? "Uses YOLO26n detections and image colors. If no objects are found, the summary describes colors and lighting."
                            : "Requires your own provider key in Settings. Running this sends the image to that provider and may incur charges."}
                    </p>
                  </>
                ) : (
                  <div>
                    {selectedMode === "segment" && !localMode ? (
                      <select
                        aria-label="Segmentation engine"
                        disabled={isLoading}
                        value={vision}
                        onChange={(e) => {
                          setVision(e.target.value);
                          setResult({});
                        }}
                      >
                        <option value="">YOLO26n + GrabCut · Cloud CPU</option>
                        <option value="sam3-colab">SAM 3 · Colab</option>
                      </select>
                    ) : (
                      <strong>YOLO26n · Cloud CPU</strong>
                    )}
                    <p className="mt-1 text-xs">
                      {notebook
                        ? "Interactive notebook. Requires approved Hugging Face access."
                        : selectedMode === "segment"
                          ? "Outlines the strongest match with GrabCut."
                          : "Car searches scan overlapping regions. Color is estimated from visible paint."}
                    </p>
                  </div>
                )}
              </section>
            ) : (
              <div className="rounded-2xl border border-violet-200 bg-white p-4 shadow-sm dark:border-violet-900/50 dark:bg-slate-900">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-2">
                    <Cpu
                      size={17}
                      className="text-violet-600 dark:text-violet-400"
                    />
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      Select Model Category:
                    </span>
                  </div>

                  {/* Performance Tier Tabs (Fast vs Balanced vs High Precision) */}
                  <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => handleTierChange("fast")}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                        selectedTier === "fast"
                          ? "bg-white text-violet-700 shadow-sm dark:bg-slate-700 dark:text-violet-300"
                          : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                      }`}
                    >
                      <Zap size={13} className="text-amber-500" />
                      <span>Fast</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTierChange("balanced")}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                        selectedTier === "balanced"
                          ? "bg-white text-violet-700 shadow-sm dark:bg-slate-700 dark:text-violet-300"
                          : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                      }`}
                    >
                      <Target size={13} className="text-cyan-500" />
                      <span>Balanced</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTierChange("high")}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                        selectedTier === "high"
                          ? "bg-white text-violet-700 shadow-sm dark:bg-slate-700 dark:text-violet-300"
                          : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                      }`}
                    >
                      <Brain size={13} className="text-emerald-500" />
                      <span>High Precision</span>
                    </button>
                  </div>
                </div>

                {/* Model Sub-Option Selector */}
                <div className="mt-3.5 flex flex-col justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800 sm:flex-row sm:items-center">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-400">
                      Active Engine:
                    </span>
                    {(selectedMode === "caption" ||
                      selectedMode === "query") && (
                      <select
                        className="p-2 bg-transparent"
                        aria-label="Vision model"
                        value={vision}
                        onChange={(e) => setVision(e.target.value)}
                      >
                        <option value="">BLIP</option>
                        <option value="smolvlm">SmolVLM</option>
                        {!localMode &&
                          ["gemini", "openrouter", "groq", "huggingface"].map(
                            (p) => (
                              <option key={p} value={"cloud:" + p}>
                                Cloud · {p}
                              </option>
                            ),
                          )}
                        <option value="qwen">Qwen3 VL</option>
                        <option value="paddle">PaddleOCR · read text</option>
                        <option
                          value="qwen35"
                          disabled={engines?.qwen35 === false}
                        >
                          Qwen3.5-2B
                          {engines?.qwen35 === false
                            ? " · weights missing"
                            : " · local"}
                        </option>
                        <option value="florence">
                          Florence 2 · caption / OCR
                        </option>
                      </select>
                    )}
                    {selectedMode === "detect" && (
                      <label className="flex items-center gap-2 text-xs font-semibold">
                        Detection engine
                        <select
                          className="rounded-lg border border-slate-500 p-2 bg-inherit"
                          value={detector}
                          disabled={isLoading || engines?.compact}
                          onChange={(e) => {
                            setDetector(e.target.value);
                            setResult({});
                          }}
                        >
                          <option value="">Manual</option>
                          <option value="auto">Auto · verify or search</option>
                          <option value="yoloe">YOLOE · open vocabulary</option>
                          <option value="rf">RF-DETR Nano · CPU</option>
                          <option
                            value="sam3"
                            disabled={engines?.sam3 === false}
                          >
                            SAM 3
                            {engines?.sam3
                              ? " · CUDA"
                              : engines?.cuda
                                ? " · access required"
                                : " · requires access and CUDA"}
                          </option>
                          <option value="onnx">ONNX · CPU</option>
                        </select>
                      </label>
                    )}
                    {!(selectedMode === "detect" && detector) &&
                      MODEL_PRESETS[selectedTier].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedModelId(m.id)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                            selectedModelId === m.id
                              ? "bg-violet-600 text-white shadow-sm"
                              : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {m.name}
                        </button>
                      ))}
                  </div>

                  <div className="flex items-center gap-2 text-[11px] text-slate-400">
                    <span>
                      {selectedMode === "detect" && detector
                        ? detector === "yoloe"
                          ? "Comma-separated objects or leave blank for suggestions"
                          : detector === "auto"
                            ? "YOLO26n + verification · YOLOE for unknown classes"
                            : detector === "rf"
                              ? "RF-DETR Nano · COCO"
                              : detector === "sam3"
                                ? "Enter an object phrase"
                                : "YOLO26n · ONNX Runtime"
                        : activeModelInfo.accuracy}
                    </span>
                    <span>&bull;</span>
                    <span className="text-emerald-600 font-bold dark:text-emerald-400">
                      {selectedMode === "detect" && detector
                        ? "Variable latency"
                        : activeModelInfo.latency}
                    </span>
                  </div>
                </div>
              </div>
            )}
            {/* Input Area (Prompt / Class) */}
            {!(
              selectedMode === "caption" &&
              (notebook || vision === "paddle")
            ) && <fieldset disabled={isLoading}>{renderInputArea()}</fieldset>}
            {code && <Notebook key={code} code={code} />}

            {/* Analyze Button */}
            {(selectedMode === "detect" || selectedMode === "point") && (
              <label className="grid gap-1 text-xs">
                <span>Minimum confidence · {confidence}%</span>
                <input
                  type="range"
                  min={5}
                  max={95}
                  step={5}
                  value={confidence}
                  disabled={isLoading}
                  onChange={(e) => setConfidence(Number(e.target.value))}
                />
                <span>
                  Lower to find more objects. Raise to reduce false matches.
                  Changing this clears the current result.
                </span>
              </label>
            )}
            <button
              onClick={handleAnalyze}
              disabled={isLoading || unavailable}
              className="lab-run flex w-full items-center justify-center gap-2 rounded-2xl bg-violet-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-violet-600/30 transition hover:bg-violet-500 disabled:opacity-60"
            >
              {isLoading ? (
                <>
                  <Loader2 size={18} className="animate-spin" /> Processing with{" "}
                  {compact
                    ? notebook
                      ? "Colab"
                      : vision === "paddle"
                        ? "PaddleOCR"
                        : languageMode && cloud
                          ? vision.slice(6)
                          : "YOLO26n"
                    : activeModelInfo.name}
                  …
                </>
              ) : (
                <>
                  <Sparkles size={18} />{" "}
                  {notebook
                    ? "Prepare Colab transfer"
                    : "Run " + selectedMode.toUpperCase() + " Analysis"}
                </>
              )}
            </button>

            {/* Results Container */}
            {!isLoading && !error && Object.keys(result).length > 0 && (
              <PredictionReview
                image={image}
                prompt={selectedMode === "query" ? inputText : selectedClass}
                result={result}
                apply={(next) => {
                  setHighlightedBoxIndex(null);
                  setResult(next);
                  setVisible(true);
                }}
              />
            )}
            <div aria-live="polite">{renderResult()}</div>
          </aside>
        </div>
      </div>
    </div>
  );
}

function ResultCard({
  icon,
  title,
  text,
  onCopy,
  copied,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  onCopy?: () => void;
  copied?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 animate-fadeIn">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-violet-600 dark:text-violet-400">{icon}</span>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {title}
          </h3>
        </div>
        {onCopy && (
          <button
            onClick={onCopy}
            className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {copied ? (
              <Check size={12} className="text-emerald-500" />
            ) : (
              <Copy size={12} />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        )}
      </div>
      <p className="mt-3 text-base font-semibold leading-relaxed text-slate-900 dark:text-white">
        {text}
      </p>
    </div>
  );
}
