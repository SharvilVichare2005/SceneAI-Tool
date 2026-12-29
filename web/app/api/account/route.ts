import { siteOrigin } from "@/lib/siteOrigin";
import { server } from "@/lib/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
async function account(r: Request) {
  if (r.headers.get("origin") !== siteOrigin(r))
    return new Response(null, { status: 403 });
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  )
    return new Response(null, { status: 503 });
  const db = await server(),
    {
      data: { user },
    } = await db.auth.getUser();
  if (!user) return new Response(null, { status: 401 });
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
  if (r.method === "DELETE") {
    const bucket = admin.storage.from("images");
    for (;;) {
      const { data, error } = await bucket.list(user.id, { limit: 100 });
      if (error) return new Response(null, { status: 502 });
      if (!data.length) break;
      if ((await bucket.remove(data.map((f) => user.id + "/" + f.name))).error)
        return new Response(null, { status: 502 });
    }
    const { error } = await admin.auth.admin.deleteUser(user.id);
    return new Response(null, { status: error ? 400 : 204 });
  }
  if (r.method === "POST") {
    if (
      !user.email_confirmed_at ||
      !user.email ||
      user.email.toLowerCase() !== process.env.ADMIN_EMAIL?.toLowerCase()
    )
      return new Response(null, { status: 403 });
    const { error } = await admin
      .from("profiles")
      .update({ role: "admin" })
      .eq("id", user.id)
      .select()
      .single();
    return new Response(null, { status: error ? 400 : 204 });
  }
  const input = z
    .object({ id: z.uuid(), role: z.enum(["user", "admin"]) })
    .safeParse(await r.json());
  const owner =
    user.email_confirmed_at &&
    user.email &&
    user.email.toLowerCase() === process.env.ADMIN_EMAIL?.toLowerCase();
  if (
    !input.success ||
    (!owner &&
      (await db.from("profiles").select("role").eq("id", user.id).single()).data
        ?.role !== "admin")
  )
    return new Response(null, { status: 403 });
  if (input.data.id === user.id) return new Response(null, { status: 403 });
  const target = await admin.auth.admin.getUserById(input.data.id);
  if (
    !target.data.user?.email_confirmed_at ||
    target.data.user.email?.toLowerCase() ===
      process.env.ADMIN_EMAIL?.toLowerCase()
  )
    return new Response(null, { status: 403 });
  const { error } = await admin
    .from("profiles")
    .update({ role: input.data.role })
    .eq("id", input.data.id)
    .select()
    .single();
  return new Response(null, { status: error ? 400 : 204 });
}
export { account as POST, account as PATCH, account as DELETE };
