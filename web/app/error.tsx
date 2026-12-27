"use client";
export default function Failed({ reset }: { reset: () => void }) {
  return (
    <main className="p-20">
      Unable to load this view.{" "}
      <button className="cta" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
