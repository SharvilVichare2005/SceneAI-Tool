import { useState } from "react";
import {
  View,
  Text,
  Pressable,
  Modal,
  ScrollView,
  Linking,
} from "react-native";
import { router, usePathname } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { SettingsMenu } from "./SettingsMenu";
import { ApiKeyModal } from "./ApiKeyModal";
import { db, hosted, site } from "@/services/backend";
import { useTheme } from "@/context/ThemeContext";

const routes = [
  ["Projects", "folder", "/"],
  ["Analyze image", "image", "/photo"],
  ["Editor", "edit-3", "/editor"],
  ["Camera", "camera", "/camera"],
  ["Video", "video", "/video"],
] as const;
export function Navbar({
  showHomeButton = true,
}: {
  showHomeButton?: boolean;
}) {
  const [menu, open] = useState(false),
    [settings, configure] = useState(false),
    [keys, manage] = useState(false);
  const { isDark, toggleTheme } = useTheme();
  const top = useSafeAreaInsets().top;
  const path = usePathname();
  const row = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
  };
  const icon = (
    name: React.ComponentProps<typeof Feather>["name"],
    title: string,
    action: () => void,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={action}
      style={{ padding: 10 }}
    >
      <Feather name={name} size={20} color="#fff" />
    </Pressable>
  );
  return (
    <>
      <View
        style={[
          row,
          {
            backgroundColor: "#101c33",
            paddingTop: top + 6,
            paddingBottom: 7,
            paddingHorizontal: 8,
          },
        ]}
      >
        {icon("menu", "Open menu", () => open(true))}
        <Pressable
          onPress={() => showHomeButton && router.navigate("/")}
          style={[row, { flex: 1, gap: 8 }]}
        >
          <Feather name="layers" color="#63efd9" size={23} />
          <Text
            style={{
              color: "#fff",
              fontWeight: "800",
              fontSize: 20,
              letterSpacing: -0.7,
            }}
          >
            SceneAI
          </Text>
        </Pressable>
        {icon(isDark ? "sun" : "moon", "Change theme", toggleTheme)}
        {icon("settings", "Settings", () => configure(true))}
      </View>
      <Modal
        visible={menu}
        transparent
        animationType="fade"
        onRequestClose={() => open(false)}
      >
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            backgroundColor: "#05102580",
          }}
        >
          <ScrollView
            style={{ backgroundColor: "#101c33", maxWidth: 282 }}
            contentContainerStyle={{
              padding: 16,
              paddingTop: top + 12,
              gap: 6,
              paddingBottom: 48,
            }}
          >
            <View style={row}>
              <Feather name="layers" size={24} color="#63efd9" />
              <Text
                style={{
                  color: "white",
                  flex: 1,
                  fontWeight: "800",
                  fontSize: 21,
                }}
              >
                SceneAI
              </Text>
              {icon("x", "Close menu", () => open(false))}
            </View>
            <Text
              style={{
                color: "#8ea5c6",
                letterSpacing: 2,
                fontSize: 11,
                marginVertical: 15,
              }}
            >
              WORKSPACE
            </Text>
            {routes.map(([label, name, url]) => (
              <Pressable
                key={url}
                onPress={() => {
                  open(false);
                  router.navigate(url);
                }}
                style={[
                  row,
                  {
                    padding: 14,
                    borderRadius: 8,
                    backgroundColor: path === url ? "#264877" : "transparent",
                  },
                ]}
              >
                <Feather
                  name={name}
                  size={18}
                  color={path === url ? "#63efd9" : "#bccde5"}
                />
                <Text style={{ color: "#ebf2ff", fontWeight: "600" }}>
                  {label}
                </Text>
              </Pressable>
            ))}
            {hosted &&
              [
                ["Shared projects", "datasets"],
                ["Training", "training"],
                ["Model hub", "models"],
              ].map(([label, route]) => (
                <Pressable
                  key={route}
                  onPress={() => {
                    open(false);
                    void Linking.openURL(site + "/" + route);
                  }}
                  style={[row, { padding: 14 }]}
                >
                  <Feather name="external-link" size={17} color="#bccde5" />
                  <Text style={{ color: "#ebf2ff" }}>{label}</Text>
                </Pressable>
              ))}
            {!hosted && (
              <Pressable
                onPress={() => {
                  open(false);
                  manage(true);
                }}
              >
                <Text style={{ padding: 14, color: "#63efd9" }}>API keys</Text>
              </Pressable>
            )}
            {db && (
              <Pressable
                onPress={() => {
                  open(false);
                  void db?.auth.signOut({ scope: "local" });
                }}
              >
                <Text style={{ padding: 14, color: "#fff" }}>Sign out</Text>
              </Pressable>
            )}
          </ScrollView>
          <Pressable
            accessibilityLabel="Dismiss"
            style={{ flex: 1 }}
            onPress={() => open(false)}
          />
        </View>
      </Modal>
      <SettingsMenu visible={settings} onClose={() => configure(false)} />
      <ApiKeyModal visible={keys} onClose={() => manage(false)} />
    </>
  );
}
