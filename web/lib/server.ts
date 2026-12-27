import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
export async function server() {
  const jar = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: (items) =>
          items.forEach(({ name, value, options }) =>
            jar.set(name,value,value&&jar.has("scene_session")?{...options,maxAge:undefined,expires:undefined}:options),
          ),
      },
    },
  );
}
