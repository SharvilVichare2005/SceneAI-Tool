import { siteOrigin } from "@/lib/siteOrigin";
import { backend } from "@/lib/backend";
import { NextRequest } from "next/server";
import { server } from "@/lib/server";
import { localMode } from "@/lib/local";
async function training(r: NextRequest) {
  const host = r.headers.get("host") || "";
  if (
    r.method === "POST" &&
    r.headers.get("origin") !==
      (localMode ? r.nextUrl.protocol + "//" + host : siteOrigin(r))
  )
    return new Response(null, { status: 403 });
  const headers = new Headers({ "Content-Type": "application/json" });
  if (localMode) {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host))
      return new Response(null, { status: 403 });
  } else {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL)
      return new Response(null, { status: 503 });
    const db = await server();
    if (!(await db.auth.getUser()).data.user)
      return new Response(null, { status: 401 });
    headers.set(
      "Authorization",
      "Bearer " + (await db.auth.getSession()).data.session?.access_token,
    );
  }
  const id = r.nextUrl.searchParams.get("id");
  if (id && !/^[0-9a-f]{32}$/.test(id))
    return new Response(null, { status: 400 });
  const cancel = r.method === "POST" && !!id;
  const body = r.method === "POST" ? await r.text() : undefined;
  if (body && body.length > 14500000)
    return Response.json(
      { detail: "Choose fewer images for this run." },
      { status: 413 },
    );
  const result = await fetch(
    backend("training") +
      "/api/training/runs" +
      (id ? "/" + id + (cancel ? "/cancel" : "/weights") : ""),
    { method: r.method, headers, body, cache: "no-store",signal:AbortSignal.timeout(60000) },
  ).catch(()=>null);
  if(!result) return Response.json({detail:"Training service unavailable. Check run history before submitting again."},{status:503});
  const extension = result.headers.get("Content-Disposition")?.includes(".npz") ? ".npz" : ".pt";
  return new Response(result.body, {
    status: result.status,
    headers: {
      "Content-Type":
        id && !cancel ? "application/octet-stream" : "application/json",
      "Cache-Control": "no-store",
      ...(id && !cancel
        ? { "Content-Disposition": "attachment; filename=" + id + extension }
        : {}),
    },
  });
}
export { training as GET, training as POST };
