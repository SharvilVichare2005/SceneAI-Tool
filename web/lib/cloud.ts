import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
export const providers = z.enum([
  "gemini",
  "groq",
  "openrouter",
  "huggingface",
]);
type Provider = z.infer<typeof providers>;
const hosts: Record<Provider, string> = {
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  groq: "https://api.groq.com/openai/v1",
  openrouter: "https://openrouter.ai/api/v1",
  huggingface: "https://router.huggingface.co/v1",
};
function secret() {
  const key = Buffer.from(process.env.CLOUD_KEY_SECRET || "", "base64");
  if (key.length !== 32) throw Error("Missing encryption key");
  return key;
}
export function seal(value: string, subject: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", secret(), iv);
  cipher.setAAD(Buffer.from(subject));
  const bytes = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString("base64url");
}
export function unlock(value: string, subject: string) {
  const b = Buffer.from(value, "base64url"),
    cipher = createDecipheriv("aes-256-gcm", secret(), b.subarray(0, 12));
  cipher.setAAD(Buffer.from(subject));
  cipher.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([
    cipher.update(b.subarray(28)),
    cipher.final(),
  ]).toString();
}
export async function infer(
  provider: Provider,
  user: string,
  image: string,
  question: string,
) {
  const value = (await cookies()).get("vision_" + provider)?.value;
  if (!value) throw Error("Key unavailable");
  const apiKey = unlock(value, user + ":" + provider);
  const model = process.env["VISION_" + provider.toUpperCase()];
  if (!model || (provider === "openrouter" && !model.endsWith(":free")))
    throw Error("Model not configured");
  const r = await fetch(hosts[provider] + "/chat/completions", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 300,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: question },
            { type: "image_url", image_url: { url: image } },
          ],
        },
      ],
    }),
  });
  if (!r.ok) throw Error("Provider unavailable");
  return z
    .string()
    .min(1)
    .parse((await r.json()).choices[0].message.content);
}
