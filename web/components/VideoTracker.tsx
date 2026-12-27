"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { associate, predictions, type Track } from "@/lib/studio";
type Frame = { time: number; image: string; boxes: Track[] };

export function VideoTracker({
  video,
}: {
  video: RefObject<HTMLVideoElement | null>;
}) {
  const [frames, set] = useState<Frame[]>([]),
    [busy, start] = useState(false),
    [message, say] = useState(""),
    [index, pick] = useState(0),
    [interval, step] = useState(0.25),
    [count, limit] = useState(10);
  const cancelled = useRef(false);
  useEffect(
    () => () => {
      cancelled.current = true;
    },
    [],
  );
  async function track() {
    const player = video.current;
    if (!player || !player.videoWidth || Number.isNaN(player.duration)) {
      say("Wait for the video to load.");
      return;
    }
    const begin = player.currentTime;
    if (begin >= player.duration) {
      say("Seek to an earlier time first.");
      return;
    }
    const v = document.createElement("video");
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(768, player.videoWidth);
    canvas.height = Math.max(
      1,
      Math.round((player.videoHeight * canvas.width) / player.videoWidth),
    );
    const ctx = canvas.getContext("2d")!;
    cancelled.current = false;
    start(true);
    player.pause();
    set([]);
    pick(0);
    say("");
    let last: Track[] = [],
      counter = 0;
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(Error("Loading video timed out")),
          10000,
        );
        v.onloadeddata = () => {
          clearTimeout(timeout);
          resolve();
        };
        v.onerror = () => reject(Error("Cannot decode this video"));
        v.muted = true;
        v.src = player.currentSrc;
      });
      for (let i = 0; i < count && !cancelled.current; i++) {
        const time = begin + i * interval;
        if (time >= v.duration) break;
        // Seek even at frame zero so Chromium presents decoded pixels before drawImage.
        {
          await new Promise<void>((resolve, reject) => {
            function done() {
              clearTimeout(timer);
              resolve();
            }
            const timer = setTimeout(() => {
              v.removeEventListener("seeked", done);
              reject(Error("Video seek timed out"));
            }, 8000);
            v.addEventListener("seeked", done, { once: true });
            v.currentTime = time || Math.min(0.001, v.duration / 2);
          });
        }
        if (cancelled.current) break;
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const image = canvas.toDataURL("image/jpeg", 0.87);
        const boxes = await predictions(image, "yolo26n", "", 0.35);
        if (cancelled.current) break;
        last = associate(last, boxes, () => ++counter);
        const current = { time, image, boxes: last };
        set((old) => [...old, current]);
        pick(i);
      }
    } catch (e) {
      say((e as Error).message);
    } finally {
      v.removeAttribute("src");
      v.load();
      start(false);
    }
  }
  const frame = frames[index];
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [JSON.stringify(frames.map(({ time, boxes }) => ({ time, boxes })))],
        { type: "application/json" },
      ),
    );
    a.download = "tracks.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <section className="panel studio grid gap-4">
      <h2 className="font-bold text-xl">Track objects</h2>
      <p className="text-sm">
        Start at the playhead. YOLO26 scans sampled frames and links overlapping
        detections of the same class. Occlusion or fast motion can change IDs.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label>
          Frames{" "}
          <select
            disabled={busy}
            value={count}
            onChange={(e) => limit(+e.target.value)}
          >
            {[5, 10, 20, 30].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Interval{" "}
          <select
            disabled={busy}
            value={interval}
            onChange={(e) => step(+e.target.value)}
          >
            {[0.1, 0.25, 0.5, 1, 2].map((n) => (
              <option value={n} key={n}>
                {n} s
              </option>
            ))}
          </select>
        </label>
        {busy ? (
          <button className="cta" onClick={() => (cancelled.current = true)}>
            Stop · {frames.length}/{count}
          </button>
        ) : (
          <button className="cta" onClick={track}>
            Track frames
          </button>
        )}
      </div>
      {message && <p role="alert">{message}</p>}
      {frame && (
        <>
          <div className="relative overflow-hidden rounded-xl">
            <img
              src={frame.image}
              alt="Tracked frame"
              className="block w-full"
            />
            {frame.boxes.map((b) => (
              <div
                key={b.track}
                className="absolute border-2 border-teal-300"
                style={{
                  left: b.x_min * 100 + "%",
                  top: b.y_min * 100 + "%",
                  width: (b.x_max - b.x_min) * 100 + "%",
                  height: (b.y_max - b.y_min) * 100 + "%",
                }}
              >
                <b className="text-xs bg-teal-300 text-black px-1">
                  #{b.track} {b.label}
                </b>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              className="grow"
              aria-label="Tracked frame"
              type="range"
              min={0}
              max={frames.length - 1}
              value={index}
              onChange={(e) => pick(+e.target.value)}
            />
            {frame.time.toFixed(2)} s · {frame.boxes.length} objects
            <button className="subtle" onClick={download}>
              Export tracks
            </button>
          </div>
        </>
      )}
    </section>
  );
}
