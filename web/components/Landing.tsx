"use client";
import { detect } from "@/services/inferenceApi";
import { fileToDataUrl } from "@/services/imageUtils";
import type { Region } from "@/types/api";
import { setLanguage } from "./Locale";
import { localMode } from "@/lib/local";
import { useState } from "react";
import { Scan, ArrowUpRight, Layers, Focus, Shapes } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { motion } from "motion/react";
export function Landing() {
  const [preview, show] = useState(""),
    [boxes, mark] = useState<Region[]>([]),
    [notice, say] = useState(""),
    [pending, setPending] = useState(false);
  async function demo(file: File) {
    setPending(true);
    say("Detecting objects…");
    mark([]);
    try {
      const { dataUrl } = await fileToDataUrl(file, 960);
      show(dataUrl);
      toggle(true);
      const { objects } = await detect(dataUrl, "", undefined, "yolo26n");
      mark(objects);
      say(objects.length + " detections · YOLO26n");
    } catch (e) {
      say((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  const [on, toggle] = useState(true),
    [lang, set] = useState(0);
  return (
    <main className="launch studio max-w-7xl m-auto px-6 md:px-12">
      <nav className="flex items-center gap-5 py-6">
        <strong className="mr-auto flex items-center gap-2 text-xl tracking-tight">
          <Scan color="#7354ef" size={32} />
          SceneAI
        </strong>
        <a className="hidden sm:block" href="#tools">
          Features
        </a>
        <a className="hidden sm:block" href="#faq">
          FAQ
        </a>
        <select
          aria-label="Language"
          onChange={(e) => {
            set(e.target.selectedIndex);
            setLanguage(e.target.selectedIndex);
          }}
        >
          <option>EN</option>
          <option>हिंदी</option>
          <option>मराठी</option>
        </select>
        <ThemeToggle />
        <a href="/login">{["Sign in", "साइन इन", "लॉग इन"][lang]}</a>
      </nav>
      <section className="grid gap-12 py-14 lg:py-24 lg:grid-cols-[.95fr_1.05fr] items-center">
        <div>
          <p className="text-xs font-bold tracking-[.2em] text-[var(--accent)]">
            COMPUTER VISION STUDIO
          </p>
          <h1 className="my-6 text-[clamp(3rem,6vw,5.7rem)] font-bold leading-[1.03] tracking-[-.065em]">
            {["See the scene.", "चित्र समझें।", "चित्र समजून घ्या."][lang]}
            <br />
            <span className="text-[var(--accent)]">
              {["Label it faster.", "तेज़ी से लेबल करें।", "लवकर लेबल करा."][lang]}
            </span>
          </h1>
          <p className="max-w-md text-lg opacity-80 leading-8">
            {
              [
                "Find objects, refine their outlines and export training data in one workspace.",
                "वस्तुएँ खोजें, उनकी सीमाएँ सुधारें और डेटा निर्यात करें।",
                "वस्तू शोधा, बाह्यरेषा सुधारा आणि डेटा निर्यात करा.",
              ][lang]
            }
          </p>
          <a className="cta mt-8" href={localMode ? "/datasets" : "/login"}>
            {["Open workspace", "शुरू करें", "सुरू करा"][lang]}{" "}
            <ArrowUpRight size={19} />
          </a>
        </div>
        <div className="panel !p-3 shadow-xl">
          <div className="flex items-center justify-between px-2 pb-3 text-sm">
            <b>Annotation preview</b>
            <button
              aria-pressed={on}
              onClick={() => toggle(!on)}
              className="text-[var(--accent)] font-semibold"
            >
              {on ? "Hide" : "Show"} labels
            </button>
          </div>
          {preview ? (
            <div className="relative">
              <img
                src={preview}
                alt="Selected image"
                className="rounded-xl w-full"
              />
              {on &&
                boxes.map((b, i) => (
                  <div
                    key={i}
                    className="absolute border-2 border-lime-300"
                    style={{
                      left: b.x_min * 100 + "%",
                      top: b.y_min * 100 + "%",
                      width: (b.x_max - b.x_min) * 100 + "%",
                      height: (b.y_max - b.y_min) * 100 + "%",
                    }}
                  >
                    <span className="text-xs bg-lime-300 text-black px-1">
                      {b.label}
                    </span>
                  </div>
                ))}
            </div>
          ) : (
            <svg
              viewBox="0 0 520 390"
              className="rounded-2xl w-full"
              role="img"
              aria-label="Illustrated balloons over mountain ridges"
            >
              <defs>
                <linearGradient id="sky" x2="0" y2="1">
                  <stop stopColor="#8096f3" />
                  <stop offset=".72" stopColor="#ffdbc4" />
                </linearGradient>
                <linearGradient id="silk">
                  <stop stopColor="#ffcd77" />
                  <stop offset=".55" stopColor="#ff784d" />
                  <stop offset="1" stopColor="#b93863" />
                </linearGradient>
              </defs>
              <path fill="url(#sky)" d="M0 0H520V390H0Z" />
              <circle cx="392" cy="181" r="65" fill="#fff5cb" />
              <path
                fill="#a691cf"
                d="M0 255L82 181L204 273L320 201L372 239L520 144V390H0Z"
              />
              <path fill="#7165b2" d="M0 197Q180 312 275 280T520 216V390H0Z" />
              <path fill="#393e86" d="M0 272Q173 265 311 347L520 257V390H0Z" />
              <path fill="#1d255b" d="M0 308Q190 395 520 311V390H0Z" />
              {[
                [159, 136, 1],
                [328, 107, 0.52],
              ].map(([x, y, k]) => (
                <g
                  key={x}
                  transform={"translate(" + x + " " + y + ") scale(" + k + ")"}
                >
                  <path
                    fill="url(#silk)"
                    d="M-61 0a61 61 0 1 1 122 0Q60 34 12 78H-12Q-60 34-61 0"
                  />
                  <path
                    fill="#ffde97"
                    d="M0-61Q-74-31-9 78H-4Q-30-27 0-61M0-61Q74-31 9 78H4Q30-27 0-61"
                  />
                  <path fill="#572c50" d="M-10 82H10L7 96H-7Z" />
                  {on && (
                    <>
                      <rect
                        x="-68"
                        y="-68"
                        width="136"
                        height="171"
                        fill="none"
                        stroke="#2d176f"
                        strokeWidth="2"
                      />
                      <rect
                        x="-69"
                        y="-94"
                        width="85"
                        height="26"
                        fill="#2d176f"
                      />
                      <text x="-59" y="-76" fill="white" fontSize="16">
                        Balloon
                      </text>
                    </>
                  )}
                </g>
              ))}
            </svg>
          )}
          {localMode && (
            <div className="flex flex-wrap items-center gap-3 pt-3 text-sm">
              <label className="cursor-pointer font-bold text-[var(--accent)]">
                Detect objects in your photo
                <input
                  type="file"
                  className="sr-only"
                  accept="image/jpeg,image/webp,image/png"
                  disabled={pending}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void demo(file);
                    e.target.value = "";
                  }}
                />
              </label>
              <span role="status">{notice}</span>
              {preview && !pending && (
                <button
                  onClick={() => {
                    show("");
                    say("");
                  }}
                >
                  Reset
                </button>
              )}
            </div>
          )}
        </div>
      </section>
      <section id="tools" className="grid md:grid-cols-3 gap-5">
        {[
          [
            "Detect objects",
            "Choose a YOLO model or describe what to find with YOLO-World.",
            Focus,
          ],
          [
            "Trace outlines",
            "Select a point to create a mask with SAM 2.",
            Shapes,
          ],
          [
            "Prepare datasets",
            "Review each label before exporting to COCO or YOLO.",
            Layers,
          ],
        ].map(([title, body, Icon]: any, i) => (
          <motion.article
            key={title}
            className="panel"
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            transition={{ delay: i * 0.08 }}
            viewport={{ once: true }}
          >
            <Icon color="#8461ed" />
            <h2 className="mt-5 mb-2 font-bold text-xl">{title}</h2>
            <p>{body}</p>
          </motion.article>
        ))}
      </section>
      <section className="mt-12 grid gap-4 md:grid-cols-3">
        {[
          [
            "YOLO26",
            "Find objects",
            "Choose a small detector for fast previews or a larger model for detailed review.",
          ],
          [
            "SAM 2.1",
            "Trace a mask",
            "Click an object in a dataset to outline it, then review the polygon.",
          ],
          [
            "SmolVLM",
            "Ask a question",
            "Explore a scene with a compact local vision model.",
          ],
        ].map(([model, title, info], i) => (
          <a
            key={model}
            className="panel transition hover:-translate-y-1"
            href={localMode ? (i === 2 ? "/analysis" : "/datasets") : "/login"}
          >
            <small className="text-[var(--accent)] font-bold">{model}</small>
            <h3 className="text-xl font-bold my-3">{title} →</h3>
            {info}
          </a>
        ))}
      </section>
      <section className="my-16" id="faq">
        <h2 className="text-3xl font-bold mb-6">Questions</h2>
        <details className="panel">
          <summary>Where are images processed?</summary>Analysis runs on the
          configured inference server.{" "}
          {localMode
            ? "Local datasets stay in this browser."
            : "Saved datasets use private Supabase storage."}
        </details>
        <details className="panel mt-3">
          <summary>Can I use my own hardware?</summary>Yes. Run the Python
          service locally and point the web server to it.
        </details>
      </section>
    </main>
  );
}
