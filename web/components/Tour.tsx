"use client";
import { useState, useSyncExternalStore } from "react";
const subscribe = () => () => {};
export function Tour() {
  const first = useSyncExternalStore(
    subscribe,
    () => !localStorage.getItem("scene-tour"),
    () => false,
  );
  const [step, set] = useState(0);
  if (!first || step === 3) return null;
  const items = [
    [
      "Start a collection",
      "Name your project below, then drop images into it.",
    ],
    [
      "Review predictions",
      "Select a detector and choose Auto-label. Click two corners to draw a missing box.",
    ],
    [
      "Save your work",
      "Save labels before switching images. Export COCO or YOLO for training.",
    ],
  ];
  function close() {
    localStorage.setItem("scene-tour", "done");
    set(3);
  }
  return (
    <aside className="panel mb-5 flex flex-wrap gap-4 items-center">
      <div className="mr-auto">
        <b>
          {step + 1} / 3　{items[step][0]}
        </b>
        <p>{items[step][1]}</p>
      </div>
      <button onClick={close}>Dismiss</button>
      <button
        className="cta"
        onClick={() => (step === 2 ? close() : set(step + 1))}
      >
        {step === 2 ? "Finish" : "Next"}
      </button>
    </aside>
  );
}
