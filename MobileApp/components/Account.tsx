import { useEffect, useState, type ReactNode } from "react";
import { View, Text, TextInput, Pressable, ScrollView } from "react-native";
import { type Session } from "@supabase/supabase-js";
import * as Browser from "expo-web-browser";
import * as Linking from "expo-linking";
import Animated, { FadeInUp } from "react-native-reanimated";
import { db } from "../services/backend";
const redirectTo = "mobileapp://auth";
export function Account({ children }: { children: ReactNode }) {
  const [session, set] = useState<Session | null>(null),
    [email, type] = useState(""),
    [password, pass] = useState(""),
    [token, otp] = useState(""),
    [msg, say] = useState("");
  async function callback(link: string) {
    if (!link.startsWith(redirectTo)) return;
    const code = new URL(link).searchParams.get("code");
    if (code && db) {
      const { error } = await db.auth.exchangeCodeForSession(code);
      if (error) say(error.message);
    }
  }
  useEffect(() => {
    if (!db) return;
    const sub = db.auth.onAuthStateChange((_, s) => set(s));
    const listener = Linking.addEventListener("url", (e) => callback(e.url));
    Linking.getInitialURL().then((link) => {
      if (link) void callback(link);
    });
    return () => {
      sub.data.subscription.unsubscribe();
      listener.remove();
    };
  }, []);
  if (!db) return children;
  if (session) return children;
  async function login(mode: string) {
    if (!db) return;
    try {
      if (mode === "Google") {
        const { data, error } = await db.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo, skipBrowserRedirect: true },
        });
        if (error) throw error;
        const result = await Browser.openAuthSessionAsync(data.url, redirectTo);
        if (result.type === "success") await callback(result.url);
        return;
      }
      const { error } =
        mode === "Sign in"
          ? await db.auth.signInWithPassword({ email, password })
          : mode === "Verify code"
            ? await db.auth.verifyOtp({ email, token, type: "email" })
            : await db.auth.signInWithOtp({
                email,
                options: { emailRedirectTo: redirectTo },
              });
      say(error?.message || "Check your inbox");
    } catch (e) {
      say((e as Error).message);
    }
  }
  return (
    <ScrollView
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        padding: 28,
        backgroundColor: "#101c33",
      }}
    >
      <Animated.View entering={FadeInUp} style={{ gap: 14 }}>
        <Text style={{ color: "white", fontSize: 32, fontWeight: "800" }}>
          SceneAI
        </Text>
        <Text style={{ color: "white" }}>Sign in to your workspace</Text>
        {["Email", "Password", "Email code"].map((p, i) => (
          <TextInput
            key={p}
            placeholder={p}
            placeholderTextColor="#61617a"
            autoCapitalize="none"
            secureTextEntry={i === 1}
            onChangeText={[type, pass, otp][i]}
            style={{ backgroundColor: "white", padding: 15, borderRadius: 8 }}
          />
        ))}
        {["Sign in", "Google", "Send link or code", "Verify code"].map((m) => (
          <Pressable
            key={m}
            onPress={() => login(m)}
            style={{ backgroundColor: "#2456cb", borderRadius: 8, padding: 14 }}
          >
            <Text style={{ color: "white", textAlign: "center" }}>{m}</Text>
          </Pressable>
        ))}
        <Text style={{ color: "white" }}>{msg}</Text>
      </Animated.View>
    </ScrollView>
  );
}
