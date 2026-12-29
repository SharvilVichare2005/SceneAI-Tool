"use client";
import { useState, useEffect } from "react";
import { CloudSample } from "@/components/CloudSample";
import { localMode } from "@/lib/local";
export default function Models() {
  const [hosted, setHosted] = useState(!localMode);
  useEffect(() => {
    const c = new AbortController();
    fetch("/api/inference/model", { signal: c.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (info?.capabilities) setHosted(!!info.capabilities.compact);
      })
      .catch(() => {});
    return () => c.abort();
  }, []);
  return (
    <div className="flex">
      <main className="flex-1 p-6">
        <h1 className="text-4xl font-bold my-8">Model library</h1>
        {hosted && !localMode && <CloudSample/>}
        <section className="grid gap-5 md:grid-cols-2">
          {(hosted
            ? [
                [
                  "YOLO26n",
                  "Object detection and point searches",
                  "ONNX · Multi-scale vehicle scans",
                  "analysis",
                ],
                [
                  "GrabCut",
                  "Object outlines and cutouts",
                  "CPU · Detector-guided",
                  "analysis",
                ],
                ["PaddleOCR","Read printed text","PP-OCRv4 / Cloud CPU","analysis"],
                  ["SAM 3","Prompted segmentation","Interactive Colab / Access required","analysis"],
                  ["Qwen3.5-2B","Caption and visual questions","Interactive Colab","analysis"],
                  ["YOLO26n training","Full fine-tuning and ONNX export","Interactive Colab","datasets"],
                  [
                  "Scene Fast",
                  "Train a crop classifier",
                  "Fixed YOLO proposals · Cloud CPU",
                  "datasets",
                ],
                [
                  "Scene summary",
                  "Describe detections and colors",
                  "No provider key needed",
                  "analysis",
                ],
                [
                  "Cloud vision",
                  "Configure a provider for image questions",
                  "Requires your own key",
                  "settings",
                ],
              ]
            : [
                [
                  "YOLO26 · 11 · v8",
                  "Detection and segmentation",
                  "n → x · speed to precision",
                  "datasets",
                ],
                ["YOLO-World", "Text-prompt detection", "Small", "datasets"],
                ["RT-DETR", "Transformer detection", "Large", "datasets"],
                ["SAM 2.1", "Click segmentation", "Tiny", "datasets"],
                ["Florence 2", "Caption and OCR", "Base", "analysis"],
                ["SmolVLM", "Visual questions", "500M", "analysis"],
                ["Qwen3 VL", "Visual questions and OCR", "2B", "analysis"],
                ["BLIP", "Caption and visual questions", "Base", "analysis"],
              ]
          ).map(([name, task, size, path], i) => (
            <a href={"/" + path} key={name} className="panel">
              <p>{size}</p>
              <h2 className="text-2xl font-bold my-3">{name}</h2>
              {task} →
              {!hosted && (
                <p className="text-sm mt-6">
                  {i < 4
                    ? "Ultralytics runtime · AGPL-3.0 or commercial"
                    : "Transformers · see model license"}
                </p>
              )}
            </a>
          ))}
        </section>
      </main>
    </div>
  );
}
