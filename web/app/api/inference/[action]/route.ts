import { localMode } from "@/lib/local";
function localRequest(r: NextRequest) {
  const host = r.headers.get("host") || "";
  return (
    localMode &&
    /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) &&
    (r.method === "GET" || r.headers.get("origin") === "http://" + host)
  );
}
import { providers, infer } from "@/lib/cloud";
import { server } from "@/lib/server";
function token(request: NextRequest) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return undefined;
  return request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
}
async function bearer(request: NextRequest) {
  const jwt = token(request);
  if (jwt) return "Bearer " + jwt;
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return "";
  const db = await server();
  return "Bearer " + (await db.auth.getSession()).data.session?.access_token;
}
import { NextRequest, NextResponse } from "next/server";

import { backend } from "@/lib/backend";

// Allowlist of secure endpoints permitted to be proxied
const PERMITTED_ACTIONS = new Set([
  "health",
  "classes",
  "model",
  "caption",
  "query",
  "detect",
  "point",
  "segment",
  "mask","quality",
  "evaluate","versions","checkpoint",
]);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ action: string }> },
) {
  const { action } = await params;
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL &&
    action !== "health" &&
    !localRequest(request)
  )
    return NextResponse.json(
      { error: "Authentication not configured" },
      { status: 503 },
    );
  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    action !== "health" &&
    !(await (await server()).auth.getUser(token(request))).data.user
  )
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  if (!PERMITTED_ACTIONS.has(action)) {
    return NextResponse.json(
      { error: "Forbidden: Security policy blocked unrecognized action." },
      { status: 403 },
    );
  }

  try {
    const targetUrl = backend(action) + "/" + action;
    const response = await fetch(targetUrl, {
      signal:AbortSignal.timeout(18000),
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: await bearer(request),
      },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: "AI Engine Service unavailable." },
        { status: response.status },
      );
    }

    const data = await response.json();
    return NextResponse.json(data, {
      headers: {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch {
    return NextResponse.json(
      {
        error: "AI Inference Engine is currently offline or unreachable.",
        sanitized: true,
      },
      { status: 503 },
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ action: string }> },
) {
  const { action } = await params;
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL &&
    action !== "health" &&
    !localRequest(request)
  )
    return NextResponse.json(
      { error: "Authentication not configured" },
      { status: 503 },
    );
  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    action !== "health" &&
    !(await (await server()).auth.getUser(token(request))).data.user
  )
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  if (!PERMITTED_ACTIONS.has(action)) {
    return NextResponse.json(
      { error: "Forbidden: Security policy blocked unrecognized action." },
      { status: 403 },
    );
  }

  try {
    if (Number(request.headers.get("content-length")) > 15000000)
      return NextResponse.json({ error: "Upload too large" }, { status: 413 });
    const body = await request.json();
    if (
      ["caption", "query"].includes(action) &&
      typeof body.model === "string" &&
      !localMode &&
      body.model.startsWith("cloud:")
    ) {
      const provider = providers.safeParse(body.model.slice(6));
      const {
        data: { user },
      } = await (await server()).auth.getUser(token(request));
      if (
        !provider.success ||
        !user ||
        typeof body.image_url !== "string" ||
        body.image_url.length > 14000000 ||
        !/^data:image\/(jpeg|png|webp);base64,/.test(body.image_url)
      )
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
      try {
        const text = await infer(
          provider.data,
          user.id,
          body.image_url,
          action === "caption"
            ? "Describe the image"
            : String(body.question).slice(0, 3000),
        );
        return NextResponse.json(
          action === "caption" ? { caption: text } : { answer: text },
        );
      } catch {
        return NextResponse.json({error:"Cloud provider failed. Check your provider key, free quota and model settings."},{status:503});
      }
    }
    const targetUrl = backend(action) + "/" + action;

    const response = await fetch(targetUrl, {
      method: "POST",
      signal:AbortSignal.timeout(100000),
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: await bearer(request),
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      let friendlyError = "AI inference operation failed.";
      try {
        const errorJson = await response.json();
        if (errorJson.detail) {
          friendlyError =
            typeof errorJson.detail === "string"
              ? errorJson.detail
              : JSON.stringify(errorJson.detail);
        }
      } catch {
        // use friendly fallback
      }
      return NextResponse.json(
        { error: friendlyError },
        { status: response.status },
      );
    }

    const data = await response.json();
    return NextResponse.json(data, {
      headers: {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch {
    return NextResponse.json(
      {
        error:
          "Failed to communicate with AI Backend. Verify inference server is active.",
        sanitized: true,
      },
      { status: 503 },
    );
  }
}
