import { siteOrigin } from "@/lib/siteOrigin";
import { providers, seal } from "@/lib/cloud";
import { server } from "@/lib/server";
import { cookies } from "next/headers";
import { z } from "zod";
export async function POST(r: Request) {
  if (r.headers.get("origin") !== siteOrigin(r))
    return new Response(null, { status: 403 });
  const {
    data: { user },
  } = await (await server()).auth.getUser();
  if (!user) return new Response(null, { status: 401 });
  const input = z
    .object({ provider: providers, key: z.string().trim().max(1200) })
    .safeParse(await r.json());
  if (!input.success) return new Response(null, { status: 400 });
  const { provider, key } = input.data,
    jar = await cookies(),
    name = "vision_" + provider;
  try {
    if (key)
      jar.set(name, seal(key, user.id + ":" + provider), {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/api",
        maxAge: 2592000,
      });
    else jar.set(name, "", { path: "/api", maxAge: 0 });
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
