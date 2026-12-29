import { afterEach, expect, test, vi } from "vitest";
import { siteOrigin } from "./siteOrigin";
afterEach(() => {
  vi.unstubAllEnvs();
});
test("auth uses the public service and ignores client forwarded hosts", () => {
  const req = new Request("http://0.0.0.0:3000/auth/callback", {
    headers: { "x-forwarded-host": "evil.example" },
  });
  vi.stubEnv("SCENE_PUBLIC_ORIGIN", "");
  vi.stubEnv("RAILWAY_PUBLIC_DOMAIN", "studio.example");
  expect(siteOrigin(req)).toBe("https://studio.example");
  vi.stubEnv("SCENE_PUBLIC_ORIGIN", "https://custom.example/");
  expect(siteOrigin(req)).toBe("https://custom.example");
});
