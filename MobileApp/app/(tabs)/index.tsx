import { useState, useCallback, useEffect } from "react";
import {
  Text,
  View,
  Pressable,
  TextInput,
  ScrollView,
  Image,
  RefreshControl,
  StyleSheet,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import * as Picker from "expo-image-picker";
import { Navbar } from "@/components/Navbar";
import { useTheme } from "@/context/ThemeContext";
import { Colors } from "@/constants/theme";
import { projects, save, add, image, type Project } from "@/services/projects";
import { db } from "@/services/backend";

function Cover({ path }: { path?: string }) {
  const [uri, set] = useState("");
  useEffect(() => {
    let ok = true;
    if (path)
      image(path)
        .then((v) => {
          if (ok) set(v);
        })
        .catch(() => {
          if (ok) set("");
        });
    return () => {
      ok = false;
    };
  }, [path]);
  return uri ? (
    <Image
      source={{ uri }}
      style={{ width: "100%", height: "100%" }}
      resizeMode="contain"
    />
  ) : (
    <Feather name="image" size={25} color="#7994bd" />
  );
}
export default function Home() {
  const c = Colors[useTheme().colorScheme];
  const [all, list] = useState<Project[]>([]),
    [selected, pick] = useState(""),
    [name, type] = useState(""),
    [query, search] = useState(""),
    [grid, toggle] = useState(true),
    [busy, wait] = useState(false),
    [error, say] = useState("");
  const run = useCallback(async (task: () => Promise<void>) => {
    wait(true);
    say("");
    try {
      await task();
    } catch (e) {
      say((e as Error).message || "Unable to load projects");
    } finally {
      wait(false);
    }
  }, []);
  const refresh = useCallback(() => {
    void run(async () => list(await projects()));
  }, [run]);
  useFocusEffect(refresh);
  const p = all.find((a) => a.id === selected);
  const files = p ? p.assets : all.flatMap((a) => a.assets);
  const shown = all.filter((a) =>
    a.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const card = [s.card, { backgroundColor: c.card, borderColor: c.border }];
  const ink = { color: c.text },
    muted = { color: c.textSecondary, fontSize: 13 };
  const update = (next: Project) => {
    list((old) => [next, ...old.filter((a) => a.id !== next.id)]);
    pick(next.id);
    type("");
  };
  const action = (label: string, fn: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={fn}
      style={[s.action, { opacity: busy || disabled ? 0.55 : 1 }]}
    >
      <Text style={s.actionText}>{label}</Text>
    </Pressable>
  );
  const upload = (camera: boolean) =>
    void run(async () => {
      if (!p) return;
      const options = { base64: true, quality: 0.82 };
      if (camera && !(await Picker.requestCameraPermissionsAsync()).granted)
        throw Error("Allow camera access to capture images.");
      const result = await (
        camera ? Picker.launchCameraAsync : Picker.launchImageLibraryAsync
      )(options);
      if (!result.canceled) update(await add(p, result.assets[0]));
    });
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Navbar showHomeButton={false} />
      <ScrollView
        refreshControl={
          <RefreshControl refreshing={busy} onRefresh={refresh} />
        }
        contentContainerStyle={{
          padding: 16,
          paddingBottom: 65,
          gap: 16,
          width: "100%",
          maxWidth: 860,
          alignSelf: "center",
        }}
      >
        <View style={s.row}>
          <Pressable style={{ flex: 1 }} onPress={() => pick("")}>
            <Text style={[muted, { fontWeight: "600" }]}>
              {p
                ? "‹  All projects"
                : db
                  ? "Supabase workspace"
                  : "Local workspace"}
            </Text>
          </Pressable>
          <Pressable accessibilityLabel="Refresh projects" onPress={refresh}>
            <Feather name="refresh-cw" color={c.textSecondary} size={17} />
          </Pressable>
        </View>
        <Text
          style={[ink, { fontSize: 27, fontWeight: "800", letterSpacing: -1 }]}
        >
          {p?.name || "Your workspace"}
        </Text>
        <View style={[s.row, { flexWrap: "wrap" }]}>
          {[
            ["Projects", all.length, c.primary],
            ["Images", files.length, "#059e94"],
            [
              "Approved",
              files.filter((f) => f.review === "approved").length,
              "#805bd6",
            ],
            [
              "Labels",
              files.reduce((n, f) => n + f.boxes.length, 0),
              "#db9027",
            ],
          ].map(([label, n, color]) => (
            <View
              key={label}
              style={[
                ...card,
                {
                  width: "47%",
                  flexGrow: 1,
                  borderLeftWidth: 3,
                  borderLeftColor: String(color),
                },
              ]}
            >
              <Text style={muted}>{label}</Text>
              <Text style={[ink, { fontWeight: "700", fontSize: 22 }]}>
                {n}
              </Text>
            </View>
          ))}
        </View>
        {!!error && (
          <Text accessibilityRole="alert" style={{ color: c.error }}>
            {error}
          </Text>
        )}
        {p ? (
          <>
            <View style={s.row}>
              {action("Add image", () => upload(false))}
              {action("Take photo", () => upload(true))}
            </View>
            {!files.length && (
              <Text style={muted}>
                Add your first image to start reviewing.
              </Text>
            )}
            {files.map((f, i) => (
              <View style={card} key={f.path}>
                <View style={[s.preview, { height: 185 }]}>
                  <Cover path={f.path} />
                </View>
                <Text style={[ink, s.title]} numberOfLines={1}>
                  {f.name || "Image " + (i + 1)}
                </Text>
                <Text style={muted}>
                  {f.width} × {f.height} · {f.boxes.length} labels ·{" "}
                  {f.review || "pending"}
                </Text>
                <View style={[s.row, { flexWrap: "wrap" }]}>
                  {action(
                    "Analyze",
                    () =>
                      void run(async () =>
                        router.push({
                          pathname: "/(tabs)/analysis",
                          params: { assetPath: f.path },
                        }),
                      ),
                  )}
                  {(["approved", "flagged"] as const).map((status) => (
                    <Pressable
                      disabled={busy}
                      key={status}
                      onPress={() =>
                        void run(async () =>
                          update(
                            await save(
                              p.name,
                              p,
                              files.map((a) =>
                                a === f
                                  ? {
                                      ...a,
                                      review:
                                        a.review === status
                                          ? "pending"
                                          : status,
                                    }
                                  : a,
                              ),
                            ),
                          ),
                        )
                      }
                    >
                      <Text
                        style={{
                          color: c.primary,
                          fontWeight: "600",
                          padding: 6,
                        }}
                      >
                        {f.review === status
                          ? "Undo"
                          : status === "approved"
                            ? "Approve"
                            : "Flag"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ))}
          </>
        ) : (
          <>
            <View style={s.row}>
              {action("Analyze image", () => router.push("/photo"))}
              {action("Video", () => router.push("/video"))}
              {action("Editor", () => router.push("/editor"))}
            </View>
            <View style={s.row}>
              <Text style={[ink, s.title, { flex: 1 }]}>
                Projects · {shown.length}
              </Text>
              {(["grid", "list"] as const).map((icon) => (
                <Pressable
                  accessibilityLabel={icon}
                  key={icon}
                  onPress={() => toggle(icon === "grid")}
                  style={[...card, { padding: 9 }]}
                >
                  <Feather
                    name={icon}
                    color={
                      grid === (icon === "grid") ? c.primary : c.textSecondary
                    }
                    size={18}
                  />
                </Pressable>
              ))}
            </View>
            <TextInput
              placeholder="Find projects"
              placeholderTextColor={c.textSecondary}
              value={query}
              onChangeText={search}
              style={[...card, ink]}
            />
            <View style={s.row}>
              <TextInput
                maxLength={100}
                placeholder="New project name"
                placeholderTextColor={c.textSecondary}
                style={[...card, ink, { flex: 1 }]}
                value={name}
                onChangeText={type}
              />
              {action(
                "Create project",
                () =>
                  void run(async () => {
                    update(await save(name.trim()));
                    search("");
                  }),
                !name.trim(),
              )}
            </View>
            {!shown.length && !busy && (
              <Text style={muted}>
                {all.length
                  ? "No matching projects"
                  : "Create a project to organize images and review labels."}
              </Text>
            )}
            <View style={[s.row, { flexWrap: "wrap" }]}>
              {shown.map((a) => {
                const done = a.assets.filter((f) => f.boxes.length).length;
                return (
                  <Pressable
                    key={a.id}
                    style={[...card, { width: grid ? "48%" : "100%" }]}
                    onPress={() => pick(a.id)}
                  >
                    {grid && (
                      <View style={s.preview}>
                        <Cover path={a.assets[0]?.path} />
                      </View>
                    )}
                    <Text numberOfLines={1} style={[ink, s.title]}>
                      {a.name}
                    </Text>
                    <Text style={muted}>
                      {a.assets.length} images · {done} labeled
                    </Text>
                    <View
                      style={{
                        backgroundColor: c.border,
                        height: 4,
                        borderRadius: 2,
                      }}
                    >
                      <View
                        style={{
                          width: ((100 * done) / (a.assets.length || 1) +
                            "%") as `${number}%`,
                          height: 4,
                          backgroundColor: "#059e94",
                        }}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  card: { borderRadius: 10, borderWidth: 1, padding: 13, gap: 7 },
  title: { fontSize: 17, fontWeight: "700" },
  action: {
    backgroundColor: "#2456cb",
    borderRadius: 7,
    paddingVertical: 12,
    paddingHorizontal: 13,
  },
  actionText: { color: "white", fontWeight: "600", fontSize: 14 },
  preview: {
    height: 90,
    backgroundColor: "#101c33",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
    overflow: "hidden",
  },
});
