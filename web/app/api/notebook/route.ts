import { randomBytes } from "node:crypto";
import { server } from "@/lib/server";
import { siteOrigin } from "@/lib/siteOrigin";
import { z } from "zod";

const image = z
  .string()
  .max(14000000)
  .regex(/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/);
const box = z
  .object({
    label: z.string().trim().min(1).max(80),
    x_min: z.number().min(0).max(1),
    x_max: z.number().min(0).max(1),
    y_min: z.number().min(0).max(1),
    y_max: z.number().min(0).max(1),
  })
  .refine((b) => b.x_min < b.x_max && b.y_min < b.y_max);
const task = z.discriminatedUnion("task", [
  z.object({
    task: z.literal("yolo"),
    epochs: z.number().int().min(1).max(50),
    validation: z.number().min(0.1).max(0.5),
    samples: z
      .array(
        z.object({ image_url: image, boxes: z.array(box).min(1).max(500) }),
      )
      .min(2)
      .max(100),
  }),
  z.object({
    task: z.literal("sam3"),
    image_url: image,
    prompt: z.string().trim().min(1).max(200),
  }),
  z.object({
    task: z.literal("qwen"),
    image_url: image,
    prompt: z.string().max(2500),
  }),
]);
type Item = {
  owner: string;
  payload?: z.infer<typeof task>;
  reply?: string;
  result?: string;
  expires: number;
};
const memory = globalThis as typeof globalThis & {
  sceneTransfers?: Map<string, Item>;
};
const jobs = (memory.sceneTransfers ??= new Map<string, Item>());
const key = () => randomBytes(24).toString("base64url");
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });
function expire(id: string, item: Item, ms: number) {
  item.expires = Date.now() + ms;
  setTimeout(() => {
    if (item.expires <= Date.now()) jobs.delete(id);
  }, ms + 100).unref();
}
export async function POST(r: Request) {
  const op = new URL(r.url).searchParams.get("op");
  const max = op === "create" ? 14500000 : 16000;
  const size = Number(r.headers.get("content-length"));
  if (!size || size > max) return json({ error: "Invalid transfer size" }, 413);
  if (op === "claim" || op === "finish") {
    const { code, reply, result } = (await r.json().catch(() => null)) ?? {};
    const item = jobs.get(code);
    if (!item || item.expires < Date.now())
      return json({ error: "Expired transfer" }, 404);
    if (op === "claim" && item.payload) {
      const payload = item.payload;
      delete item.payload;
      item.reply = key();
      expire(code, item, 7200000);
      return json({ payload, reply: item.reply });
    }
    if (
      op === "finish" &&
      item.reply &&
      item.reply === reply &&
      typeof result === "string" &&
      result.length <= 3000
    ) {
      delete item.reply;
      item.result = result;
      return json({ ok: true });
    }
    return json({ error: "Invalid transfer" }, 403);
  }
  if (r.headers.get("origin") !== siteOrigin(r)) return json({}, 403);
  const user = (await (await server()).auth.getUser()).data.user;
  if (!user) return json({}, 401);
  if (op === "status") {
    const { code } = (await r.json().catch(() => null)) ?? {};
    const item = jobs.get(code);
    if (!item || item.owner !== user.id || item.expires < Date.now())
      return json({}, 404);
    return json({
      result: item.result,
      state: item.payload ? "Ready for Colab" : "Claimed by notebook",
    });
  }
  if (op !== "create") return json({}, 400);
  const data = task.safeParse(await r.json().catch(() => null));
  if (!data.success)
    return json({ error: "Check the image, labels and prompt." }, 422);
  for (const [id, item] of jobs)
    if (item.owner === user.id && item.payload) jobs.delete(id);
  if (
    jobs.size >= 100 ||
    Array.from(jobs.values()).filter((x) => x.payload).length >= 4
  )
    return json({ error: "Transfers busy. Retry shortly." }, 429);
  const code = key();
  const item = { owner: user.id, payload: data.data, expires: 0 };
  jobs.set(code, item);
  expire(code, item, 600000);
  return json({ code });
}
