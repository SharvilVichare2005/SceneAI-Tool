"use client";
import { getSupabase } from "@/lib/supabaseClient";
import { useAuth } from "@/context/AuthContext";
import { useState, useEffect } from "react";
export default function Profile() {
  const { user, signOut } = useAuth(),
    [msg, set] = useState("");
  const [photo, setPhoto] = useState("");
  useEffect(() => {
    let alive = true;
    if (user?.avatarUrl?.startsWith(user.id + "/")) {
      getSupabase()
        .storage.from("images")
        .createSignedUrl(user.avatarUrl, 900)
        .then(({ data }) => {
          if (alive) setPhoto(data?.signedUrl || "");
        });
    }
    return () => {
      alive = false;
    };
  }, [user?.avatarUrl, user?.id]);
  return (
    <main className="studio max-w-lg mx-auto py-16 px-5">
      <Link href="/">← Workspace</Link>
      <h1 className="my-8 text-3xl font-bold">Your profile</h1>
      {user?.role !== "admin" && (
        <button
          className="mb-4"
          onClick={async () => {
            const r = await fetch("/api/account", { method: "POST" });
            if (r.ok) location.reload();
            else
              set(
                "Only the configured workspace owner can activate admin access.",
              );
          }}
        >
          Activate workspace owner access
        </button>
      )}
      {photo && (
        <img
          className="w-20 h-20 rounded-full object-cover mb-4"
          alt="Profile"
          src={photo}
        />
      )}
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const db = getSupabase(),
            form = new FormData(e.currentTarget),
            password = String(form.get("password")),
            file = form.get("avatar") as File;
          let avatar_url = user?.avatarUrl;
          if (file.size) {
            if (
              file.size > 2000000 ||
              !["image/jpeg", "image/png", "image/webp"].includes(file.type)
            )
              return set("Choose a JPEG, PNG or WebP under 2 MB");
            const { data, error } = await db.storage
              .from("images")
              .upload(user?.id + "/" + crypto.randomUUID(), file);
            if (error) return set(error.message);
            avatar_url = data.path;
          }
          const { error } = await db.auth.updateUser({
            data: { full_name: form.get("name"), avatar_url },
            ...(password ? { password } : {}),
          });
          set(error?.message || "Saved");
        }}
      >
        <input name="name" defaultValue={user?.name} required />
        <label>
          Avatar
          <input
            name="avatar"
            type="file"
            accept="image/png,image/jpeg,image/webp"
          />
        </label>
        <input
          name="password"
          type="password"
          minLength={8}
          placeholder="New password (optional)"
        />
        <button className="cta">Save changes</button>
        <p role="status">{msg}</p>
      </form>
      <div className="mt-8 grid gap-4">
        <button onClick={signOut}>Sign out here</button>
        <button onClick={() => getSupabase().auth.signOut({ scope: "global" })}>
          Sign out everywhere
        </button>
        <button
          className="text-red-600"
          onClick={async () => {
            if (
              confirm(
                "Permanently delete your account, projects and uploaded images?",
              )
            ) {
              const r = await fetch("/api/account", { method: "DELETE" });
              if (r.ok) await signOut();
              else
                set(
                  "Deletion failed. Check storage ownership and server configuration.",
                );
            }
          }}
        >
          Delete account
        </button>
      </div>
    </main>
  );
}
import Link from "next/link";
