"use client";
import { localMode, localRoutes, localAuth } from "@/lib/local";

import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type {
  Session,
  User as SupabaseUser,
  Provider,
} from "@supabase/supabase-js";
import {
  getSupabase,
  isSupabaseConfigured,
  SUPABASE_PROJECT_URL,
} from "@/lib/supabaseClient";

export type UserRole = "admin" | "user";

export type AppUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  owner?: boolean;
  avatarUrl?: string;
  createdAt?: string;
};

type AuthContextValue = {
  user: AppUser | null;
  session: Session | null;
  ready: boolean;
  isAdmin: boolean;
  isConfigured: boolean;
  projectUrl: string;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    options?: { name?: string },
  ) => Promise<void>;
  sendOtp: (email: string) => Promise<void>;
  verifyOtp: (email: string, token: string) => Promise<void>;
  signInWithOAuth: (provider: Provider) => Promise<void>;
  signOut: () => Promise<void>;
  updateUserRole: (userId: string, newRole: UserRole) => Promise<void>;
  fetchAllUsers: () => Promise<AppUser[]>;
  setCustomAnonKey: (key: string) => void;
};

const AuthContext = createContext<AuthContextValue>({
  user: null,
  session: null,
  ready: false,
  isAdmin: false,
  isConfigured: false,
  projectUrl: SUPABASE_PROJECT_URL,
  signIn: async () => {},
  signUp: async () => {},
  sendOtp: async () => {},
  verifyOtp: async () => {},
  signInWithOAuth: async () => {},
  signOut: async () => {},
  updateUserRole: async () => {},
  fetchAllUsers: async () => [],
  setCustomAnonKey: () => {},
});

function check({ error }: { error: { message: string } | null }) {
  if (error) throw new Error(error.message);
}
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null),
    [session, setSession] = useState<Session | null>(null),
    [ready, setReady] = useState(false);
  const configured = isSupabaseConfigured();
  const auth = () => getSupabase().auth;
  useEffect(() => {
    if (localMode) {
      let live = true;
      const refresh = () =>
        localAuth({ op: "session" })
          .then(({ user }) => {
            if (live) setUser(user);
          })
          .catch(() => {
            if (live) setUser(null);
          })
          .finally(() => {
            if (live) setReady(true);
          });
      void refresh();
      window.addEventListener("focus", refresh);
      const timer = setInterval(refresh, 60000);
      return () => {
        live = false;
        clearInterval(timer);
        window.removeEventListener("focus", refresh);
      };
    }
    if (!configured) {
      setReady(true);
      return;
    }
    let version = 0;
    const { data } = auth().onAuthStateChange((_, s) => {
      const current = ++version;
      setSession(s);
      if (!s) {
        setUser(null);
        setReady(true);
        return;
      }
      setTimeout(async () => {
        const u = s.user;
        const { data: p } = await getSupabase()
          .from("profiles")
          .select("*")
          .eq("id", u.id)
          .maybeSingle();
        if (version !== current) return;
        setUser({
          id: u.id,
          email: u.email || "",
          role: p?.role === "admin" ? "admin" : "user",
          name: u.user_metadata.full_name || p?.full_name || u.email,
          avatarUrl: u.user_metadata.avatar_url,
        });
        setReady(true);
      }, 0);
    });
    return () => {
      version++;
      data.subscription.unsubscribe();
    };
  }, [configured]);
  const redirect = () =>
    location.origin +
    "/auth/callback" +
    (location.pathname === "/login/admin" ? "?admin=1" : "");
  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        ready,
        isAdmin: user?.role === "admin",
        isConfigured: configured || localMode,
        projectUrl: SUPABASE_PROJECT_URL,
        async signIn(email, password) {
          check(await auth().signInWithPassword({ email, password }));
        },
        async signUp(email, password, options) {
          check(
            await auth().signUp({
              email,
              password,
              options: {
                emailRedirectTo: redirect(),
                data: { full_name: options?.name },
              },
            }),
          );
        },
        async sendOtp(email) {
          check(
            await auth().signInWithOtp({
              email,
              options: { emailRedirectTo: redirect() },
            }),
          );
        },
        async verifyOtp(email, token) {
          check(await auth().verifyOtp({ email, token, type: "email" }));
        },
        async signInWithOAuth(provider) {
          check(
            await auth().signInWithOAuth({
              provider,
              options: { redirectTo: redirect() },
            }),
          );
        },
        async signOut() {
          if (localMode) {
            await localAuth({ op: "logout" });
            location.replace("/login");
            return;
          }
          check(await auth().signOut({ scope: "local" }));
        },
        async updateUserRole(id, role) {
          if (localMode) {
            await localAuth({ op: "role", id, role });
            return;
          }
          const r = await fetch("/api/account", {
            method: "PATCH",
            body: JSON.stringify({ id, role }),
          });
          if (!r.ok) throw Error("Role update failed");
        },
        async fetchAllUsers() {
          if (localMode) return (await localAuth({ op: "members" })).users;
          const { data, error } = await getSupabase()
            .from("profiles")
            .select("*");
          check({ error });
          return (data || []).map((p) => ({
            ...p,
            name: p.full_name || p.email,
            createdAt: p.created_at,
          }));
        },
        setCustomAnonKey() {
          throw Error("Configure Supabase in .env.local");
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
export const useAuth = () => useContext(AuthContext);
export function AuthGate({ children }: { children: React.ReactNode }) {
  const path = usePathname(),
    router = useRouter(),
    { user, ready } = useAuth();
  const open =
    ["/login", "/login/admin", "/"].includes(path) ||
    (localMode && localRoutes.includes(path));
  useEffect(() => {
    if (ready && !user && !open) router.replace("/login");
    if (user && path === "/login") router.replace("/");
  }, [user, ready, path, open, router]);
  if (localMode && !ready)
    return <div className="p-12 animate-pulse">Opening workspace…</div>;
  return open || user ? (
    <Fragment key={user?.id || "guest"}>{children}</Fragment>
  ) : (
    <div className="p-12 animate-pulse">Opening workspace…</div>
  );
}
