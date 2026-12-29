"use client";
import { useState } from "react";

export async function createTransfer(data: unknown) {
  const r = await fetch("/api/notebook?op=create", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Unable to prepare the notebook.");
  return String(result.code);
}

export function Notebook({ code }: { code: string }) {
  const [message, set] = useState("");
  if (!code) return null;
  return (
    <section className="panel space-y-3 text-sm">
      <a
        className="underline font-bold"
        target="_blank"
        rel="noreferrer"
        href="https://colab.research.google.com/github/SharvilVichare2005/SceneAI-Tool/blob/main/SceneAI.ipynb"
      >
        Open SceneAI in Google Colab ↗
      </a>
      <p>
        Choose a free runtime and run the cells. Enter this private code only in
        the SceneAI notebook. It grants one download for 10 minutes. Creating
        another transfer replaces it. SAM 3 needs approved Hugging Face access.
      </p>
      <code className="block break-all select-all">{code}</code>
      <button
        type="button"
        className="cta"
        onClick={async () => {
          try {
            const r = await fetch("/api/notebook?op=status", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ code }),
            });
            const d = await r.json();
            set(
              r.ok ? d.result || d.state : "Transfer expired or unavailable.",
            );
          } catch {
            set("Could not reach the notebook service.");
          }
        }}
      >
        Check notebook result
      </button>
      <p role="status">{message}</p>
    </section>
  );
}
