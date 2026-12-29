"use client";
import { localMode, localAuth } from "@/lib/local";
import { Locale, useWords } from "@/components/Locale";
import { useState, useEffect } from "react";
import { motion } from "motion/react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useAuth } from "@/context/AuthContext";
import { getSupabase } from "@/lib/supabaseClient";
import { ScanVolume } from "@/components/ScanVolume";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck, ArrowRight } from "lucide-react";
export default function Login() {
  const t = useWords();
  const [google, setGoogle] = useState(false);
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const apikey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (localMode || !url || !apikey) return;
    const controller = new AbortController();
    void fetch(url + "/auth/v1/settings", {
      headers: { apikey },
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setGoogle(data?.external?.google === true))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const portal = usePathname() === "/login/admin";
  const destination = portal ? "/admin" : "/datasets";
  const a = useAuth(),
    [mode, set] = useState("Sign in"),
    [msg, say] = useState(""),
    [show, toggle] = useState(false);
  const {
    register,
    watch,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<{ email: string; password: string; code: string }>();
  const [resetLink, reset] = useState("");
  useEffect(() => {
    if (!portal || !a.ready || !a.user) return;
    if (a.isAdmin) {
      location.replace("/admin");
      return;
    }
    if (localMode || new URLSearchParams(location.search).has("denied")) return;
    let active = true;
    void fetch("/api/account", { method: "POST" })
      .then((r) => {
        if (active && r.ok) location.replace("/admin");
      })
      .catch(() => say("Could not verify admin access."));
    return () => {
      active = false;
    };
  }, [portal, a.ready, a.user, a.isAdmin]);
  const changing = mode === "New password";
  const pass = mode === "Sign in" || mode === "Sign up" || changing;
  useEffect(() => {
    if (!localMode) return;
    const receive = () => {
      if (location.hash === "#code") {
        set("Verify");
        history.replaceState(null, "", location.pathname);
        return;
      }
      const match = location.hash.match(/^#(reset|verify|magic)=([\w-]{43})$/);
      if (!match) return;
      history.replaceState(null, "", location.pathname);
      if (match[1] === "reset") {
        reset(match[2]);
        set("New password");
        return;
      }
      void localAuth({ op: "verify", link: match[2] })
        .then(() => location.replace(destination))
        .catch((e) => say(e.message));
    };
    const timer = setTimeout(receive, 0);
    window.addEventListener("hashchange", receive);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("hashchange", receive);
    };
  }, [destination]);
  async function submitLocal(email: string, password: string, code: string) {
    const op =
      mode === "Sign up"
        ? "signup"
        : mode === "Sign in"
          ? "login"
          : mode === "Verify"
            ? "verify"
            : mode === "Reset password"
              ? "reset"
              : changing
                ? "change"
                : "magic";
    const result = await localAuth({
      op,
      email,
      password: pass ? password : undefined,
      code: mode === "Verify" || (changing && !resetLink) ? code : undefined,
      link: changing && resetLink ? resetLink : undefined,
    });
    if (result.user) {
      location.replace(destination);
      return;
    }
    if (mode === "Email code") set("Verify");
    if (op === "reset") set("New password");
    return result.preview
      ? "Local mail preview saved in .scene-auth/mail for eligible accounts."
      : "Check your inbox.";
  }
  async function run(
    fn: () => Promise<unknown>,
    message = "Check your inbox.",
  ) {
    say("");
    try {
      const result = await fn();
      say("✓ " + (typeof result === "string" ? result : message));
    } catch (e) {
      say(e instanceof Error ? e.message : "Please try again");
    }
  }
  return (
    <main className="nova-login grid min-h-screen md:grid-cols-2">
      <section className="aurora grid content-center p-[10%] text-white">
        <Link href="/">◈　SceneAI</Link>
        <h1 className="my-7 text-5xl font-bold tracking-tight lg:text-7xl">
          A closer look
          <br />
          at every pixel.
        </h1>
        <p>From raw images to reviewed labels.</p>
      </section>
      <section className="grid content-center p-[10%]">
        {localMode && !portal && (
          <Link className="cta mb-6" href="/datasets">
            Continue in local workspace
          </Link>
        )}
        <div className="mx-auto mb-5 w-full max-w-md">
          <Link
            href={portal ? "/login" : "/login/admin"}
            className="group flex items-center gap-3 rounded-2xl border border-violet-400/40 bg-violet-400/10 px-4 py-3 text-sm transition hover:bg-violet-400/20"
          >
            <ShieldCheck size={21} className="text-violet-500" />
            <span>
              {portal ? (
                "Back to workspace sign-in"
              ) : (
                <>
                  Are you an admin? <strong>Open admin portal</strong>
                </>
              )}
            </span>
            <ArrowRight
              size={17}
              className="ml-auto transition-transform motion-safe:group-hover:translate-x-1"
            />
          </Link>
        </div>
        <div className="mb-4 text-right">
          <Locale />
        </div>
        {portal && a.user ? (
          <section className="studio grid gap-4 max-w-md w-full mx-auto">
            <h1 className="text-2xl font-bold">Admin portal</h1>
            <p role="status">
              {a.isAdmin
                ? "Opening console…"
                : msg || "This account needs administrator access."}
            </p>
            <button className="cta" onClick={() => a.signOut()}>
              Sign out and switch accounts
            </button>
          </section>
        ) : (
          <form
            className="studio grid gap-4 max-w-md w-full mx-auto"
            onSubmit={handleSubmit(({ email, password, code }) =>
              run(
                async () => {
                  if (localMode) return submitLocal(email, password, code);
                  if (!z.email().safeParse(email).success)
                    throw Error("Enter a valid email");
                  if (mode === "Sign up") await a.signUp(email, password);
                  else if (mode === "Sign in") await a.signIn(email, password);
                  else if (mode === "Reset password") {
                    const { error } =
                      await getSupabase().auth.resetPasswordForEmail(email, {
                        redirectTo: location.origin + "/auth/callback?reset=1",
                      });
                    if (error) throw error;
                  } else if (mode === "Verify") await a.verifyOtp(email, code);
                  else {
                    await a.sendOtp(email);
                    if (mode === "Email code") set("Verify");
                  }
                },
                mode === "Verify" || mode === "Sign in"
                  ? "Signed in"
                  : "Check your inbox.",
              ),
            )}
          >
            <motion.h1
              key={mode}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-3xl font-bold"
            >
              {portal ? "Admin portal" : t(mode)}
            </motion.h1>
            {portal && (
              <p className="text-sm opacity-80">
                Sign in with your verified administrator account.
              </p>
            )}
            <div className="flex flex-wrap gap-3 text-sm">
              {(portal
                ? ["Sign in", "Email code"]
                : ["Sign in", "Sign up", "Magic link", "Email code"]
              ).map((m) => (
                <button
                  type="button"
                  key={m}
                  className={mode === m ? "font-bold underline" : ""}
                  onClick={() => {
                    reset("");
                    set(m);
                    say("");
                  }}
                >
                  {t(m)}
                </button>
              ))}
            </div>
            <input
              {...register("email")}
              hidden={changing && !!resetLink}
              type="email"
              placeholder="Email address"
              required={!changing || !resetLink}
            />
            {pass && (
              <>
                <input
                  {...register("password")}
                  type={show ? "text" : "password"}
                  minLength={
                    changing || mode === "Sign up" ? (localMode ? 12 : 8) : 1
                  }
                  required
                  placeholder={changing ? "New password" : "Password"}
                />
                {mode === "Sign up" && (
                  <meter
                    aria-label="Password strength"
                    max={4}
                    value={
                      [/^.{8,}$/, /[A-Z]/, /[0-9]/, /[^a-z0-9]/i].filter((r) =>
                        r.test(watch("password") || ""),
                      ).length
                    }
                  />
                )}
                <div className="flex justify-between text-sm">
                  <button type="button" onClick={() => toggle(!show)}>
                    {show ? "Hide" : "Show"} password
                  </button>
                  <button type="button" onClick={() => set("Reset password")}>
                    Forgot password?
                  </button>
                </div>
              </>
            )}
            {(mode === "Verify" || (changing && !resetLink)) && (
              <motion.input
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="tracking-[.5em]"
                {...register("code")}
                inputMode="numeric"
                pattern="[0-9]{6}"
                required
                placeholder="6 digits"
              />
            )}
            <label>
              <input
                type="checkbox"
                defaultChecked
                onChange={(e) => {
                  document.cookie = e.target.checked
                    ? "scene_session=; Path=/; Max-Age=0; SameSite=Lax"
                    : "scene_session=1; Path=/; SameSite=Lax";
                }}
              />{" "}
              Remember me
            </label>
            <button disabled={!a.isConfigured || isSubmitting} className="cta">
              {isSubmitting ? "Working…" : t(mode)}
            </button>
            <button
              type="button"
              disabled={!google || !a.isConfigured}
              title={
                localMode
                  ? "Google sign-in requires the hosted workspace"
                  : undefined
              }
              onClick={() =>
                run(() => a.signInWithOAuth("google"), "Redirecting…")
              }
            >
              Continue with Google
            </button>
            {!google && (
              <p className="text-center text-xs opacity-70">
                Google sign-in is unavailable here. Use email to continue.
              </p>
            )}
            {mode === "Sign up" && (
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    if (localMode) {
                      const result = await localAuth({
                        op: "resend",
                        email: watch("email"),
                        password: watch("password"),
                      });
                      return result.preview
                        ? "Check .scene-auth/mail for your local preview."
                        : "Check your inbox.";
                    }
                    const { error } = await getSupabase().auth.resend({
                      type: "signup",
                      email: watch("email"),
                      options: {
                        emailRedirectTo: location.origin + "/auth/callback",
                      },
                    });
                    if (error) throw error;
                  })
                }
              >
                Resend verification
              </button>
            )}
            <motion.p
              key={msg}
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              role="status"
              className={
                msg ? "fixed z-50 bottom-6 right-6 panel max-w-xs" : ""
              }
            >
              {a.isConfigured
                ? msg
                : "Configure Supabase in web/.env.local to sign in."}
            </motion.p>
          </form>
        )}
      </section>
    </main>
  );
}
