import { localMode, localRoutes } from "./lib/local";
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
export async function proxy(req: NextRequest) {
  if (localMode && localRoutes.includes(req.nextUrl.pathname))
    return NextResponse.next();
  const admin = req.nextUrl.pathname === "/admin";
  const login = NextResponse.redirect(
    new URL(admin ? "/login/admin" : "/login", req.url),
  );
  if (localMode && admin) {
    if (
      !/^(localhost|127[.]0[.]0[.]1)(:\d+)?$/.test(
        req.headers.get("host") || "",
      )
    )
      return login;
    const { accounts, digest, localAdmin } =
      await import("./lib/localAccounts");
    const row = accounts()
      .prepare(
        "SELECT users.id,email,verified FROM sessions JOIN users ON users.id=uid WHERE hash=? AND expires>?",
      )
      .get(digest(req.cookies.get("scene_local_sid")?.value || ""), Date.now());
    if (!row) return login;
    return localAdmin({
      id: String(row.id),
      email: String(row.email),
      verified: Number(row.verified),
    })
      ? NextResponse.next()
      : NextResponse.redirect(new URL("/login/admin?denied=1", req.url));
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return login;
  let response = NextResponse.next();
  const db = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (items) => {
          items.forEach(({ name, value }) => req.cookies.set(name, value));
          response = NextResponse.next({ request: req });
          items.forEach(({ name, value, options }) =>
            response.cookies.set(
              name,
              value,
              value && req.cookies.has("scene_session")
                ? { ...options, maxAge: undefined, expires: undefined }
                : options,
            ),
          );
        },
      },
    },
  );
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return login;
  if (
    req.nextUrl.pathname === "/admin" &&
    (await db.from("profiles").select("role").eq("id", user.id).single()).data
      ?.role !== "admin"
  )
    return NextResponse.redirect(new URL("/login/admin?denied=1", req.url));
  return response;
}
export const config = {
  matcher: [
    "/analysis",
    "/admin",
    "/profile",
    "/datasets",
    "/training",
    "/settings",
    "/security",
    "/models",
    "/editor",
    "/camera",
    "/video",
  ],
};
