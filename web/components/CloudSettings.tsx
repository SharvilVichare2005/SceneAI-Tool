"use client";
import { useState } from "react";
export function CloudSettings() {
  const [notice, say] = useState("");
  return (
    <form
      className="studio panel grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const input = Object.fromEntries(new FormData(form));
        const r = await fetch("/api/keys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        if (r.ok) form.reset();
        say(
          r.ok
            ? input.key
              ? "Saved for 30 days in this browser"
              : "Key cleared"
            : "Unable to save. Check server encryption configuration.",
        );
      }}
    >
      <h2 className="font-bold">Optional cloud vision</h2>
      <p className="text-sm">
        Selecting a cloud model in Analysis sends the image and prompt to that
        provider. Use a free-tier account with billing disabled. Keys are
        encrypted in this browser. Submit a blank key to remove one.
      </p>
      <select name="provider">
        <option value="gemini">Google Gemini</option>
        <option value="groq">Groq</option>
        <option value="openrouter">OpenRouter</option>
        <option value="huggingface">Hugging Face</option>
      </select>
      <input
        autoComplete="off"
        name="key"
        type="password"
        placeholder="Provider key"
      />
      <button className="cta">Update key</button>
      <p role="status">{notice}</p>
    </form>
  );
}
