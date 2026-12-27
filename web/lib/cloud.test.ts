import { expect, test } from "vitest";
import { seal, unlock } from "./cloud";
import { randomBytes } from "node:crypto";
test("credentials are bound to the account and provider", () => {
  process.env.CLOUD_KEY_SECRET = randomBytes(32).toString("base64");
  const encrypted = seal("sample", "a:groq");
  expect(unlock(encrypted, "a:groq")).toBe("sample");
  expect(() => unlock(encrypted, "b:groq")).toThrow();
  expect(() => unlock(encrypted, "a:gemini")).toThrow();
});
