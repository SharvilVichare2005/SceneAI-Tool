"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Run } from "@/lib/studio";
function pct(n?: number) {
  return n === undefined ? "—" : (n * 100).toFixed(1) + "%";
}
function CompareRuns({ runs }: { runs: Run[] }) {
  const [ids, pick] = useState<string[]>([]);
  const shown = ids.length ? runs.filter((r) => ids.includes(r.id)) : runs;
  if (!runs.length) return null;
  return (
    <section className="panel mb-6 overflow-auto">
      <h2 className="font-bold text-xl">Compare runs</h2>
      <p className="text-sm my-2">
        Select runs to isolate them. Precision and recall use the last logged
        epoch. mAP50 uses the final evaluation.
      </p>
      <div className="flex flex-wrap gap-4 my-4">
        {runs.map((r) => (
          <label key={r.id}>
            <input
              type="checkbox"
              checked={ids.includes(r.id)}
              onChange={() =>
                pick(
                  ids.includes(r.id)
                    ? ids.filter((id) => id !== r.id)
                    : [...ids, r.id],
                )
              }
            />{" "}
            {r.id.slice(0, 8)}
          </label>
        ))}
      </div>
      <table className="w-full text-sm text-left whitespace-nowrap">
        <thead>
          <tr>
            {[
              "Run",
              "Model",
              "Images",
              "Epochs",
              "Precision",
              "Recall",
              "mAP50",
              "mAP50–95",
              "Box loss",
            ].map((t) => (
              <th key={t} className="py-3 pr-5">
                {t}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => {
            const last = r.curve?.at(-1);
            return (
              <tr key={r.id} className="border-t border-[var(--line)]">
                {[
                  r.id.slice(0, 8),
                  r.model,
                  r.images ?? "—",
                  r.epoch,
                  pct(last?.precision),
                  pct(last?.recall),
                  pct(r.map50),
                  pct(last?.map),
                  last?.loss?.toFixed(3) ?? "—",
                ].map((v, i) => (
                  <td key={i} className="py-3 pr-5">
                    {v}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {shown.map((r) =>
        r.curve?.length ? (
          <div key={r.id} className="flex gap-3 items-center text-xs mt-3">
            <span>{r.id.slice(0, 8)} · mAP50–95 per epoch</span>
            <div className="flex h-12 items-end gap-1 flex-1 border-b border-[var(--line)]">
              {r.curve.map((p) => (
                <span
                  className="bg-violet-500 flex-1 max-w-12"
                  key={p.epoch}
                  title={"Epoch " + p.epoch + " · " + pct(p.map)}
                  style={{ height: Math.max(1, p.map * 100) + "%" }}
                />
              ))}
            </div>
          </div>
        ) : null,
      )}
    </section>
  );
}
export default function Training() {
  const [runs, set] = useState<Run[]>([]),
    [msg, say] = useState("Loading runs…");
  useEffect(() => {
    const controller = new AbortController();
    let timer:ReturnType<typeof setTimeout> | undefined;
    let busy=false;
    async function refresh() {
      if(document.hidden || busy || controller.signal.aborted) return;
      clearTimeout(timer);
      busy=true;
      let delay=30000;
      try {
        const r = await fetch("/api/training", { signal: AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]) });
        if (!r.ok) throw Error();
        const data = await r.json();
        if(controller.signal.aborted) return;
        set(data.items);
        delay=data.items.some((run:Run)=>["queued","running","cancelling"].includes(run.status))?5000:0;
        say(
          data.items.length
            ? ""
            : "No runs yet. Save boxes on two or more images to start training.",
        );
      } catch {
        if (!controller.signal.aborted)
          say("Cannot reach training service. Retrying…");
      } finally {
        busy=false;
        if(delay && !controller.signal.aborted && !document.hidden) timer=setTimeout(refresh,delay);
      }
    }
    void refresh();
    document.addEventListener("visibilitychange",refresh);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange",refresh);
      clearTimeout(timer);
    };
  }, []);
  return (
    <main className="max-w-6xl mx-auto py-12 px-5">
      <Link href="/datasets">← Projects</Link>
      <h1 className="my-6 text-3xl font-bold">Training runs</h1>
      <p className="mb-6">{msg}</p>
      <CompareRuns runs={runs} />
      {runs.map((run) => (
        <article key={run.id} className="panel mb-4 grid gap-3">
          <h2 className="font-bold">
            {run.model} · {run.id.slice(0, 8)} · {run.status}
          </h2>
          <time>{new Date(run.created_at).toLocaleString()}</time>
          <progress
            className="w-full accent-violet-600"
            max={run.epochs}
            value={run.epoch}
          />
          Epoch {run.epoch} / {run.epochs}
          {["queued","running","cancelling"].includes(run.status) && (
            <button className="cta justify-self-start" disabled={run.status==="cancelling"}
              onClick={async()=>{
                try {
                  const r=await fetch("/api/training?id="+run.id,{method:"POST"});
                  if(!r.ok) throw Error();
                  const updated=await r.json();
                  set(current=>current.map(item=>item.id===run.id?updated:item));
                } catch { say("Could not cancel this run. Check its latest status."); }
              }}>
              {run.status==="cancelling"?"Stopping at next batch…":"Cancel training"}
            </button>
          )}
          {run.error && <p role="alert">{run.error}</p>}
          {run.status === "completed" && (
            <>
              {run.model==="scene-fast" ? <p>Held-out crop accuracy · {pct(run.crop_accuracy)} ({run.validation_boxes} boxes). Detection uses the fixed YOLO26n proposals.</p> : <p>Validation mAP50 · {pct(run.map50)}</p>}
              <a className="cta" href={"/api/training?id=" + run.id}>
                Download weights
              </a>
            </>
          )}
        </article>
      ))}
      <Link className="cta" href="/datasets">
        Open datasets
      </Link>
    </main>
  );
}
