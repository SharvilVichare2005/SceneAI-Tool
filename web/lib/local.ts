export const localMode =
  process.env.NEXT_PUBLIC_SCENE_LOCAL === "1" &&
  !process.env.NEXT_PUBLIC_SUPABASE_URL;
export const localRoutes = [
  "/datasets",
  "/analysis",
  "/camera",
  "/video",
  "/models",
  "/editor",
  "/training",
];
export function localStore<T>(
  store: "projects" | "images",
  action: "get" | "put" | "list",
  key = "",
  value?: unknown,
) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("scene-studio", 1);
    open.onupgradeneeded = () => {
      for (const name of ["projects", "images"])
        open.result.createObjectStore(name);
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(
        store,
        action === "put" ? "readwrite" : "readonly",
      );
      const table = tx.objectStore(store);
      const req =
        action === "put"
          ? table.put(value, key)
          : action === "get"
            ? table.get(key)
            : table.getAll();
      tx.oncomplete = () => {
        db.close();
        resolve(req.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

export async function localAuth(body: Record<string, unknown>) {
  const res = await fetch("/api/local-auth", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-scene": "local" },
    body: JSON.stringify(body),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Authentication failed");
  return result;
}
export function accountStore(uid: string) {
  return async function store<T>(
    kind: "projects" | "images",
    action: "get" | "list" | "put",
    id = "",
    value?: unknown,
  ): Promise<T> {
    return (await localAuth({ op: "store", uid, kind, action, id, value }))
      .value;
  };
}
