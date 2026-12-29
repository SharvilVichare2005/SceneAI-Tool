import { siteOrigin } from "@/lib/siteOrigin";
import { server } from "@/lib/server";
import { NextResponse } from "next/server";
export async function GET(r: Request) {
  const url = new URL(r.url),
    code = url.searchParams.get("code");
  const ok =
    code && !(await (await server()).auth.exchangeCodeForSession(code)).error;
  return NextResponse.redirect(
    new URL(
      ok
        ? url.searchParams.has("reset")
          ? "/profile"
          : url.searchParams.get("admin") === "1"
            ? "/login/admin"
            : "/"
        : "/login?error=expired",
      siteOrigin(r),
    ),
  );
}
