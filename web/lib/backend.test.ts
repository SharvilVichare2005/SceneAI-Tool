import { afterEach, expect, test, vi } from "vitest";
import { backend } from "./backend";

afterEach(() => {
  vi.unstubAllEnvs();
});
test("checkpoint requests follow training storage", () => {
  vi.stubEnv("INTERNAL_AI_BACKEND_URL", "http://vision:8000/");
  vi.stubEnv("INTERNAL_TRAINING_BACKEND_URL", "http://train:8000/");
  expect(backend("detect")).toBe("http://vision:8000");
  expect(backend("training")).toBe("http://train:8000");
  expect(backend("checkpoint")).toBe(backend("training"));
  vi.stubEnv("INTERNAL_TRAINING_BACKEND_URL", "");
  expect(backend("checkpoint")).toBe(backend("detect"));
});

test("cloud mode never falls back to a workstation",()=>{
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://example.invalid");
  vi.stubEnv("INTERNAL_AI_BACKEND_URL","");
  vi.stubEnv("INTERNAL_TRAINING_BACKEND_URL","");
  expect(()=>backend("detect")).toThrow();
  expect(()=>backend("training")).toThrow();
});
