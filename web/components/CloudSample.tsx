"use client";

import { useState } from "react";
import { createTransfer, Notebook } from "./Notebook";

type Task = "yolo" | "sam3" | "qwen";

// The two bicycles occupy separate regions of the bundled cycling photograph.
// Use different regions for train and validation to exercise the full pipeline.
async function sample(task: Task) {
  const img = new Image();
  img.src = "/alpine.webp";
  await img.decode();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Canvas unavailable.");
  function crop(left: number, right: number) {
    canvas.width = Math.round((right - left) * 640);
    canvas.height = Math.round((640 * img.height) / img.width);
    ctx!.drawImage(img, -left * 640, 0, 640, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.9);
  }
  if (task !== "yolo")
    return {
      task,
      image_url: crop(0, 1),
      prompt:
        task === "sam3"
          ? "bicycle"
          : "What are the people riding in this image?",
    };
  return {
    task,
    epochs: 1,
    validation: 0.5,
    samples: [
      {
        image_url: crop(0.34, 1),
        boxes: [
          {
            label: "bicycle",
            x_min: 0.08,
            y_min: 0.53,
            x_max: 0.96,
            y_max: 0.96,
          },
        ],
      },
      {
        image_url: crop(0, 0.34),
        boxes: [
          {
            label: "bicycle",
            x_min: 0.05,
            y_min: 0.55,
            x_max: 0.95,
            y_max: 0.81,
          },
        ],
      },
    ],
  };
}

export function CloudSample() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function prepare(task: Task) {
    setBusy(true);
    setCode("");
    setError("");
    try {
      setCode(await createTransfer(await sample(task)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Transfer failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="panel mb-5">
      <summary className="cursor-pointer font-bold">
        Test a cloud model with the cycling sample
      </summary>
      <p className="my-3 text-sm">
        Uses a public sample without creating a project. The one-epoch YOLO test
        uses two crops of the same photo and cannot measure real-world accuracy.
        Preparing a sample replaces your pending transfer.
      </p>
      <div className="flex flex-wrap gap-2 mb-4">
        <button disabled={busy} className="cta" onClick={() => prepare("yolo")}>
          Test YOLO training
        </button>
        <button disabled={busy} className="cta" onClick={() => prepare("qwen")}>
          Test Qwen3.5
        </button>
        <button disabled={busy} className="cta" onClick={() => prepare("sam3")}>
          Test SAM 3
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {code && <Notebook key={code} code={code} />}
    </details>
  );
}
