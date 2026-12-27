import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as FS from "expo-file-system/legacy";
import type { ImagePickerAsset } from "expo-image-picker";
import { db } from "./backend";

export type Asset = {
  path: string;
  name?: string;
  width: number;
  height: number;
  boxes: unknown[];
  review?: "pending" | "approved" | "flagged";
};
export type Project = {
  id: string;
  name: string;
  assets: Asset[];
  updated_at: string;
};
const storage = "scene.mobile.projects.v1";
const uid = () =>
  Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
export async function projects(): Promise<Project[]> {
  if (!db) return JSON.parse((await AsyncStorage.getItem(storage)) || "[]");
  const { data, error } = await db
    .from("scene_projects")
    .select("id,name,assets,updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return data;
}
export async function save(
  name: string,
  p?: Project,
  assets: Asset[] = [],
): Promise<Project> {
  const updated_at = new Date().toISOString();
  if (!db) {
    const all = await projects();
    const next = { name, assets, updated_at, id: p?.id || uid() };
    await AsyncStorage.setItem(
      storage,
      JSON.stringify([next, ...all.filter((a) => a.id !== next.id)]),
    );
    return next;
  }
  const table = db.from("scene_projects");
  const q = p
    ? table
        .update({ assets, updated_at })
        .eq("id", p.id)
        .eq("updated_at", p.updated_at)
    : table.insert({ name });
  const { data, error } = await q.select().maybeSingle();
  if (error) throw error;
  if (!data) throw Error("Project changed. Refresh before saving again.");
  return data;
}
export async function image(path: string) {
  if (!db)
    return Platform.OS === "web"
      ? (await AsyncStorage.getItem(path)) || ""
      : FS.documentDirectory + path;
  const { data, error } = await db.storage
    .from("images")
    .createSignedUrl(path, 900);
  if (error) throw error;
  return data.signedUrl;
}
export async function add(p: Project, a: ImagePickerAsset) {
  if (!a.base64) throw Error("Choose a JPEG image");
  if (!a.base64.startsWith("/9j/")) throw Error("Choose a JPEG image for this project")
  const path = "scene-" + uid() + ".jpg";
  let key = path;
  if (db) {
    const {
      data: { session },
    } = await db.auth.getSession();
    if (!session) throw Error("Sign in again");
    key = session.user.id + "/" + path;
    const bytes = Uint8Array.from(atob(a.base64), (c) => c.charCodeAt(0));
    if (bytes.length > 10485760) throw Error("Choose an image under 10 MB");
    const { error } = await db.storage
      .from("images")
      .upload(key, bytes.buffer, { contentType: "image/jpeg" });
    if (error) throw error;
  } else if (Platform.OS === "web")
    await AsyncStorage.setItem(path, "data:image/jpeg;base64," + a.base64);
  else
    await FS.writeAsStringAsync(FS.documentDirectory + path, a.base64, {
      encoding: "base64",
    });
  return save(p.name, p, [
    ...p.assets,
    {
      name: a.fileName || path,
      path: key,
      width: a.width,
      height: a.height,
      boxes: [],
      review: "pending",
    },
  ]);
}
