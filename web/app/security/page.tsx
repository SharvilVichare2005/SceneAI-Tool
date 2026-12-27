"use client";
import { useAuth } from "@/context/AuthContext";
import { maskEmail } from "@/lib/security";
export default function Security() {
  const { user, projectUrl } = useAuth();
  return (
    <main className="mx-auto max-w-2xl p-6">
      <Link href="/">← Workspace</Link>
      <h1 className="text-4xl my-8 font-bold">Account security</h1>
      <section className="panel grid gap-5">
        <b>
          {maskEmail(user?.email || "")} · {user?.role}
        </b>
        <span>Authentication host · {projectUrl}</span>
        <p>
          Saved images remain in your private storage folder. Temporary download
          links issued by the editor expire after 15 minutes. Inference requests
          send image data to the configured backend.
        </p>
        <Link className="cta" href="/profile">
          Change password or sign out
        </Link>
      </section>
    </main>
  );
}
import Link from "next/link";
