"use client";
import { useEffect, useRef, useState } from "react";
import type { Asset } from "@/lib/labels";
import { Users, Link2, MessageSquare, Send, Check, Radio } from "lucide-react";
export type Project = {
  id: string;
  name: string;
  assets: Asset[];
  updated_at: string;
  revision?: number;
};
type State = {
  project: Project;
  role: "owner" | "editor" | "viewer";
  notes: {
    id: string;
    asset: string;
    author: string;
    body: string;
    resolved: number;
    created: string;
  }[];
  tasks: { asset: string; person: string }[];
};
type Entry = { id: string; name: string; key: string };
async function request(
  secret: string,
  body: object | Blob,
  signal?: AbortSignal,
) {
  const blob = body instanceof Blob;
  const res = await fetch("/api/team", {
    method: "POST",
    signal,
    headers: {
      "Content-Type": blob ? "image/jpeg" : "application/json",
      "X-Team-Key": secret,
      "X-Team-Name": (localStorage.getItem("team-name") || "Guest")
        .replace(/[^A-Za-z0-9 ._-]/g, "")
        .slice(0, 40),
    },
    body: blob ? body : JSON.stringify(body),
  });
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => null))?.error || "Team service unavailable",
    );
  return res;
}
async function api<T>(key: string, data: object) {
  return (await request(key, data)).json() as Promise<T>;
}
async function upload(key: string, blob: Blob) {
  return (await api<{ path: string }>(key, blob)).path;
}
export function useTeam(
  project: Project | undefined,
  pick: (p: Project | undefined) => void,
  dirty: boolean,
  busy: boolean,
  scope: string,
  reset: () => void,
) {
  const [active, join] = useState(""),
    [rooms, list] = useState<Entry[]>([]),
    [state, set] = useState<State>(),
    [people, online] = useState<string[]>([]),
    [error, say] = useState(""),
    [name, rename] = useState("Guest"),
    [invite, link] = useState(""),
    [panel, toggle] = useState(false),
    [draft, remember] = useState<Asset[]>();
  const storage = "scene-rooms:" + scope;
  const current = useRef({ project, dirty, busy, reset });
  useEffect(() => {
    current.current = { project, dirty, busy, reset };
  }, [project, dirty, busy, reset]);
  useEffect(() => {
    const init = window.setTimeout(() => {
      list(JSON.parse(localStorage.getItem(storage) || "[]"));
      rename(localStorage.getItem("team-name") || "Guest");
      const secret = location.hash.slice(1);
      if (/^team=[a-f0-9]{64}$/.test(secret)) {
        history.replaceState(null, "", location.pathname);
        join(secret.slice(5));
        toggle(true);
      } else {
        const prefix = new URLSearchParams(location.search).get("room");
        const entry =
          prefix &&
          JSON.parse(localStorage.getItem(storage) || "[]").find(
            (r: Entry) => r.id === prefix,
          );
        if (entry) {
          join(entry.key);
          toggle(true);
        }
      }
    }, 0);
    return () => window.clearTimeout(init);
  }, [storage]);
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    let latest = "",
      timer: ReturnType<typeof setTimeout>;
    async function watch() {
      try {
        const res = await request(active, { op: "watch" }, abort.signal);
        const reader = res
          .body!.pipeThrough(new TextDecoderStream())
          .getReader();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done || abort.signal.aborted) break;
          buffer += value;
          const lines = buffer.split("\n");
          buffer = lines.pop()!;
          for (const line of lines) {
            const event = JSON.parse(line);
            online(event.people);
            say("");
            const signature = event.revision + ":" + event.activity;
            if (signature === latest) continue;
            const next = await api<State>(active, { op: "read" });
            if (abort.signal.aborted) return;
            latest = signature;
            set(next);
            const p = next.project;
            history.replaceState(null, "", location.pathname + "?room=" + p.id);
            const saved: Entry[] = JSON.parse(
              localStorage.getItem(storage) || "[]",
            );
            if (!saved.some((x) => x.key === active)) {
              const entries = [
                { id: p.id, name: p.name, key: active },
                ...saved,
              ];
              localStorage.setItem(storage, JSON.stringify(entries));
              list(entries);
            }
          }
        }
      } catch (e) {
        if (!abort.signal.aborted) {
          say((e as Error).message);
          online([]);
          if ((e as Error).message.includes("revoked")) {
            set(undefined);
            pick(undefined);
            join("");
            current.current.reset();
            return;
          }
        }
      }
      if (!abort.signal.aborted) timer = setTimeout(watch, 1100);
    }
    void watch();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [active, name, storage, pick]);
  useEffect(() => {
    if (!active || !state || busy || dirty || draft) return;
    const next = state.project;
    if (
      !project ||
      project.id !== next.id ||
      (next.revision || 0) > (project.revision || 0)
    ) {
      if (project?.id !== next.id) current.current.reset();
      pick(next);
    }
  }, [active, state, project, busy, dirty, draft, pick]);
  function leave() {
    history.replaceState(null, "", location.pathname);
    join("");
    set(undefined);
    pick(undefined);
    toggle(false);
    online([]);
    remember(undefined);
    link("");
    say("");
    reset();
  }
  function enter(key: string) {
    leave();
    history.replaceState(null, "", location.pathname);
    join(key);
    toggle(true);
  }
  async function share(url: (f: Asset) => Promise<string>) {
    if (!project) return;
    const { secret } = await api<{ secret: string }>("", {
      op: "create",
      name: project.name,
    });
    try {
      const assets = [];
      for (const f of project.assets) {
        const res = await fetch(await url(f));
        if (!res.ok) throw Error("Image missing");
        assets.push({ ...f, path: await upload(secret, await res.blob()) });
      }
      await api(secret, { op: "save", rev: 1, assets });
      enter(secret);
    } catch (e) {
      await api(secret, { op: "remove" });
      throw e;
    }
  }
  async function save(assets: Asset[]) {
    if (!project || !active) throw Error("No active team");
    try {
      const data = await api<{ revision: number; updated_at: string }>(active, {
        op: "save",
        rev: project.revision,
        assets,
      });
      pick({ ...project, ...data, assets });
      remember(undefined);
    } catch (e) {
      remember(assets);
      throw e;
    }
  }
  async function image(f: Asset) {
    const blob = await (
      await request(active, { op: "image", id: f.path })
    ).blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }
  async function action(data: object) {
    try {
      const r = await api<{ secret?: string }>(active, data);
      if (r.secret) link(location.origin + "/datasets#team=" + r.secret);
      if ("op" in data && data.op === "rotate") link("");
      return true;
    } catch (e) {
      say((e as Error).message);
      return false;
    }
  }
  function forget(key: string) {
    const keep = rooms.filter((r) => r.key !== key);
    list(keep);
    localStorage.setItem(storage, JSON.stringify(keep));
  }
  return {
    active,
    state,
    rooms,
    enter,
    leave,
    share,
    save,
    image,
    upload: (blob: Blob) => upload(active, blob),
    people,
    error,
    name,
    rename: (n: string) => {
      localStorage.setItem("team-name", n);
      rename(n);
    },
    action,
    panel,
    toggle,
    invite,
    draft,
    forget,
    conflict:
      !!state &&
      !!project &&
      Number(state.project.revision) > Number(project.revision),
  };
}
type Team = ReturnType<typeof useTeam>;
export function TeamList({ team }: { team: Team }) {
  if (!team.rooms.length) return null;
  return (
    <section className="mb-5">
      <h2 className="font-bold mb-3 flex gap-2">
        <Users size={18} />
        Shared projects
      </h2>
      <div className="grid md:grid-cols-3 gap-3">
        {team.rooms.map((r) => (
          <div key={r.key} className="panel flex gap-2">
            <button
              className="flex-1 text-left font-semibold truncate"
              onClick={() => team.enter(r.key)}
            >
              {r.name}
            </button>
            <button
              className="text-xs"
              onClick={() => {
                if (
                  confirm(
                    "Forget this link on this browser? Save the owner link first or you may lose access.",
                  )
                )
                  team.forget(r.key);
              }}
            >
              Forget
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
export function TeamPanel({ team: t, file }: { team: Team; file?: Asset }) {
  const [text, write] = useState(""),
    [copy, notify] = useState("");
  const state = t.state;
  if (!state || !t.active) return null;
  const notes = state.notes.filter((n) => !n.asset || n.asset === file?.path);
  const owner = state.role === "owner",
    edit = state.role !== "viewer";
  return (
    <section className="team-room panel mb-5">
      <header className="flex gap-3 flex-wrap items-center">
        <Radio size={18} />
        <b>{t.people.length} online</b>
        <span className="truncate">{t.people.join(", ")}</span>
        <small className="ml-auto">
          {state.role} · revision {state.project.revision}
        </small>
        <button className="subtle" onClick={() => t.toggle(!t.panel)}>
          <MessageSquare size={15} />
          Team · {notes.filter((n) => !n.resolved).length}
        </button>
      </header>
      {t.panel && (
        <div className="grid md:grid-cols-2 gap-6 pt-5">
          <div className="space-y-3">
            <label className="block">
              Display name{" "}
              <input
                aria-label="Display name"
                key={t.name}
                maxLength={40}
                defaultValue={t.name}
                onBlur={(e) => t.rename(e.target.value.trim() || "Guest")}
              />
            </label>
            {file && (
              <label className="block">
                Assigned to{" "}
                <input
                  aria-label="Assigned to"
                  disabled={!edit}
                  key={
                    file.path +
                    state.tasks.find((x) => x.asset === file.path)?.person
                  }
                  defaultValue={
                    state.tasks.find((x) => x.asset === file.path)?.person || ""
                  }
                  placeholder="Teammate name"
                  onBlur={(e) =>
                    void t.action({
                      op: "assign",
                      id: file.path,
                      text: e.target.value,
                    })
                  }
                />
              </label>
            )}
            {owner && (
              <>
                <p>
                  Anyone with the link has its role. Creating a new link
                  replaces the previous link for that role.
                </p>
                <div className="flex gap-2 flex-wrap">
                  {["editor", "viewer"].map((role) => (
                    <button
                      key={role}
                      className="subtle"
                      onClick={() => {
                        notify("");
                        void t.action({ op: "invite", role });
                      }}
                    >
                      <Link2 size={15} />
                      New {role} link
                    </button>
                  ))}
                  <button onClick={() => void t.action({ op: "rotate" })}>
                    Revoke links
                  </button>
                </div>
                {t.invite && (
                  <div className="flex gap-2">
                    <input
                      aria-label="Invite link"
                      className="flex-1"
                      readOnly
                      value={t.invite}
                      onFocus={(e) => e.target.select()}
                    />
                    <button
                      onClick={async () => {
                        await navigator.clipboard.writeText(t.invite);
                        notify("Copied");
                      }}
                    >
                      {copy || "Copy"}
                    </button>
                  </div>
                )}
                <details>
                  <summary>Project controls</summary>
                  <button
                    onClick={() =>
                      navigator.clipboard.writeText(
                        location.origin + "/datasets#team=" + t.active,
                      )
                    }
                  >
                    Copy private owner link
                  </button>
                  <button
                    className="block text-red-500 mt-3"
                    onClick={async () => {
                      if (
                        confirm(
                          "Delete the shared copy, images and discussions for everyone?",
                        ) &&
                        (await t.action({ op: "remove" }))
                      ) {
                        t.forget(t.active);
                        t.leave();
                      }
                    }}
                  >
                    Delete shared copy
                  </button>
                </details>
              </>
            )}
          </div>
          <div>
            <h3 className="font-bold">
              Discussion · {file?.name || "Project"}
            </h3>
            <div className="max-h-52 overflow-auto my-3">
              {!notes.length && <p>No comments yet.</p>}
              {notes.map((n) => (
                <article
                  key={n.id}
                  className="py-2 border-b border-[var(--line)]"
                >
                  <b>{n.author}</b>{" "}
                  <small>{new Date(n.created).toLocaleTimeString()}</small>
                  {edit && (
                    <button
                      className="float-right"
                      onClick={() => void t.action({ op: "resolve", id: n.id })}
                    >
                      {n.resolved ? "Reopen" : "Resolve"}
                    </button>
                  )}
                  <p
                    className={
                      n.resolved ? "line-through opacity-60" : "break-words"
                    }
                  >
                    {n.body}
                  </p>
                </article>
              ))}
            </div>
            {edit && (
              <form
                className="flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (
                    text.trim() &&
                    (await t.action({ op: "comment", id: file?.path, text }))
                  )
                    write("");
                }}
              >
                <input
                  required
                  maxLength={2000}
                  className="flex-1"
                  placeholder="Add a comment"
                  value={text}
                  onChange={(e) => write(e.target.value)}
                />
                <button className="cta" aria-label="Send comment">
                  <Send size={16} />
                </button>
              </form>
            )}
          </div>
        </div>
      )}
      {(t.conflict || t.draft) && (
        <p className="py-3">
          Your copy is out of date or unsaved.{" "}
          {t.draft && (
            <a
              download="draft.json"
              href={
                "data:application/json," +
                encodeURIComponent(JSON.stringify(t.draft))
              }
            >
              Download draft
            </a>
          )}{" "}
          <button
            onClick={() => {
              if (confirm("Discard unsaved changes and reload?"))
                location.reload();
            }}
          >
            Reload shared version
          </button>
        </p>
      )}
    </section>
  );
}
