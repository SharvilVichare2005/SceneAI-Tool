"use client";
export default function Models() {
  return (
    <div className="flex">
      <main className="flex-1 p-6">
        <h1 className="text-4xl font-bold my-8">Model library</h1>
        <section className="grid gap-5 md:grid-cols-2">
          {[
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
          ].map(([name, task, size, path], i) => (
            <a href={"/" + path} key={name} className="panel">
              <p>{size}</p>
              <h2 className="text-2xl font-bold my-3">{name}</h2>
              {task} →
              <p className="text-sm mt-6">
                {i < 4
                  ? "Ultralytics runtime · AGPL-3.0 or commercial"
                  : "Transformers · see model license"}
              </p>
            </a>
          ))}
        </section>
      </main>
    </div>
  );
}
