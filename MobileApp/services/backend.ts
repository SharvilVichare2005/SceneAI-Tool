import { createClient } from "@supabase/supabase-js";
import * as Secure from "expo-secure-store";
import { Platform } from "react-native";
const url = process.env.EXPO_PUBLIC_SUPABASE_URL,
  key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const db =
  url && key
    ? createClient(url, key, {
        auth: {
          storage:
            Platform.OS === "web"
              ? undefined
              : {
                  getItem: Secure.getItemAsync,
                  setItem: Secure.setItemAsync,
                  removeItem: Secure.deleteItemAsync,
                },
          flowType: "pkce",
          detectSessionInUrl: false,
        },
      })
    : null;

export const site = process.env.EXPO_PUBLIC_SCENE_URL?.replace(/\/+$/, "");
export const hosted = !!db && !!site && /^https:\/\/[^/]+$/.test(site);
