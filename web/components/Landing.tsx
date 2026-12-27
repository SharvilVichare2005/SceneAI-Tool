"use client";
import { detect } from "@/services/inferenceApi";
import { fileToDataUrl } from "@/services/imageUtils";
import type { Region } from "@/types/api";
import { setLanguage } from "./Locale";
import { localMode } from "@/lib/local";
import { useState } from "react";
import { VisionScene } from "./VisionScene";
import {
  Video,
  ChartSpline,
  Camera,
  ArrowUpRight,
  Layers,
  Focus,
  Shapes,
} from "lucide-react";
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

      const { objects } = await detect(dataUrl, "", undefined, "yolo26n");
      mark(objects);
      say(objects.length + " detections · YOLO26n");
    } catch (e) {
      say((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  const [lang, set] = useState(0);
  return (
    <main className="observatory">
      <div className="night">
        <nav className="flex items-center gap-5 py-6">
          <strong className="mr-auto flex items-center gap-2 text-xl tracking-tight">
            <Layers color="#36dcbc" size={32} />
            SceneAI
          </strong>
          <a className="hidden sm:block" href="#tools">
            Vision tools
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
        <section className="hero grid gap-10 py-12 lg:py-16 lg:grid-cols-[.88fr_1.12fr] items-center">
          <div className="pitch">
            <p className="text-xs font-bold tracking-[.2em] text-[var(--accent)]">
              COMPUTER VISION STUDIO
            </p>
            <h1 className="my-6 text-[clamp(3rem,6vw,5.7rem)] font-bold leading-[1.03] tracking-[-.065em]">
              {["From pixels", "चित्र समझें।", "चित्र समजून घ्या."][lang]}
              <br />
              <span className="text-[var(--accent)]">
                {["to predictions.", "तेज़ी से लेबल करें।", "लवकर लेबल करा."][lang]}
              </span>
            </h1>
            <p className="max-w-md text-lg opacity-80 leading-8">
              {
                [
                  "Detect objects, trace outlines and track motion. Turn your images and video into training data in one workspace.",
                  "वस्तुएँ खोजें, उनकी सीमाएँ सुधारें और डेटा निर्यात करें।",
                  "वस्तू शोधा, बाह्यरेषा सुधारा आणि डेटा निर्यात करा.",
                ][lang]
              }
            </p>
            <a className="cta mt-8" href={localMode ? "/datasets" : "/login"}>
              {["Open workspace", "शुरू करें", "सुरू करा"][lang]}{" "}
              <ArrowUpRight size={19} />
            </a>
            <a className="explore" href="#tools">
              Explore tools ↓
            </a>
          </div>
          <VisionScene
            preview={preview}
            boxes={boxes}
            notice={notice}
            pending={pending}
            demo={demo}
            reset={() => {
              show("");
              say("");
              mark([]);
            }}
          />
        </section>
      </div>
      <section id="tools">
        <div className="tool-heading">
          <h2>Computer vision tools</h2>
          <a href={localMode ? "/models" : "/login"}>
            Model hub <ArrowUpRight size={16} />
          </a>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(
            [
              [
                "Object detection",
                "Find and label objects with YOLO26 or YOLO-World.",
                Focus,
                "analysis",
              ],
              [
                "Image segmentation",
                "Trace precise object boundaries with SAM 2.1.",
                Shapes,
                "datasets",
              ],
              [
                "Video tracking",
                "Follow objects across frames and export their tracks.",
                Video,
                "video",
              ],
              [
                "Dataset manager",
                "Review labels and export COCO or YOLO datasets.",
                Layers,
                "datasets",
              ],
              [
                "Live camera",
                "Capture an image directly from your camera.",
                Camera,
                "camera",
              ],
              [
                "Model training",
                "Train on your datasets and compare run metrics.",
                ChartSpline,
                "training",
              ],
            ] as const
          ).map(([title, body, Icon, path]) => (
            <motion.article
              className="instrument"
              key={title}
              initial={false}
              whileHover={{ y: -4 }}
              transition={{ duration: 0.2 }}
            >
              <a href={localMode ? "/" + path : "/login"}>
                <div>
                  <Icon size={21} />
                </div>
                <ArrowUpRight
                  className="absolute top-6 right-6 opacity-50"
                  size={19}
                />
                <h3>{title}</h3>
                <p>{body}</p>
              </a>
            </motion.article>
          ))}
        </div>
      </section>
      <section className="my-16" id="faq">
        <h2 className="text-3xl font-bold mb-6">Questions</h2>
        <details className="panel">
          <summary>Where are images processed?</summary>Analysis runs on the
          configured inference server.{" "}
          {localMode
            ? "Guest projects stay in this browser. Account projects are saved on the local server."
            : "Saved datasets use private Supabase storage."}
        </details>
        <details className="panel mt-3">
          <summary>Can I use my own hardware?</summary>Yes. Run the Python
          service locally and point the web server to it.
        </details>
      </section>
      <footer>
        <strong>SceneAI</strong>
        <a href="#playground">Back to demo ↑</a>
      </footer>
    </main>
  );
}
