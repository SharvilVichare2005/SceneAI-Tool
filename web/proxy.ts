import {localMode,localRoutes} from "./lib/local"
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
export async function proxy(req: NextRequest) {
  if(localMode&&localRoutes.includes(req.nextUrl.pathname))return NextResponse.next();
  const login = NextResponse.redirect(new URL("/login", req.url));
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
            response.cookies.set(name,value,value&&req.cookies.has("scene_session")?{...options,maxAge:undefined,expires:undefined}:options),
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
    return NextResponse.redirect(new URL("/", req.url));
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
