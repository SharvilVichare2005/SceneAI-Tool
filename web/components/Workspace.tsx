"use client";
import {Notebook,createTransfer} from "./Notebook";
import { Tour } from "./Tour";
import { Locale, useWords } from "./Locale";
import { localStore as guestStore, accountStore, localMode } from "@/lib/local";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { getSupabase } from "@/lib/supabaseClient";
import { fileToDataUrl } from "@/services/imageUtils";
import { setSelectedImage } from "@/services/imageStore";
import Review, { Thumb, type Tab } from "./Review";
import { predictions, type Run } from "@/lib/studio";
import { exportLabels, type Asset, type Box } from "@/lib/labels";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { zipSync, strToU8 } from "fflate";
import { Dialog } from "radix-ui";
import {
  useQuery,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { CloudUpload, Plus, ScanLine } from "lucide-react";
const Canvas = dynamic(() => import("./Canvas"), { ssr: false });
import { type Project, useTeam, TeamList, TeamPanel } from "./Team";
const models = [
  "yolo26n",
  "auto",
  "yoloe",
  "onnx",
  "rf",
  "yolo26s",
  "yolo26m",
  "yolo26l",
  "yolo26x",
  "yolo11n",
  "yolov8s",
  "world",
  "rtdetr",
];
export default function Workspace() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Board />
    </QueryClientProvider>
  );
}
function Board() {
  const t = useWords();
  const [dirty, setDirty] = useState(false);
  const [search, find] = useState(""),
    [order, sort] = useState("Recent");
  const [tab, openTab] = useState<Tab>("Annotate"),
    [threshold, setThreshold] = useState(0.25),
    [validation, split] = useState(0.2),
    [trainModel, setTrainModel] = useState("yolo26n");
  const capabilities = useQuery({
    queryKey: ["worker-capabilities"],
    queryFn: async () => {
      const r=await fetch("/api/inference/model");
      if(!r.ok) throw Error("Worker unavailable");
      return (await r.json()).capabilities ?? {};
    },
  });
  const hosted = capabilities.data ? !!capabilities.data.compact : !localMode;
  const completed = useQuery({
    queryKey: ["completed"],
    queryFn: async () => {
      const r = await fetch("/api/training");
      if (!r.ok) return [];
      return ((await r.json()).items as Run[])
        .filter((r) => r.status === "completed")
        .map((r) => "run:" + r.id);
    },
    staleTime: 30000,
  });
  const choices = [...(hosted ? ["yolo26n","onnx"] : models), ...(completed.data || [])];

  const router = useRouter();
  const [progress, advance] = useState(0);
  const { user } = useAuth(),
    localStore = localMode && user ? accountStore(user.id) : guestStore,
    db = localMode ? null : getSupabase(),
    bucket = db?.storage.from("images");
  const [project, pick] = useState<Project>(),
    [i, select] = useState(0),
    [msg, say] = useState(""),
    [busy, setBusy] = useState(false),
    [model, choose] = useState(models[0]),
    [prompt, ask] = useState(""),
    [menu, open] = useState(false);
  const team = useTeam(project, pick, dirty, busy, user?.id || "local", () => {
    select(0);
    openTab("Annotate");
    setDirty(false);
  });
  const viewer = team.state?.role === "viewer";
  const q = useQuery({
    queryKey: ["projects", user?.id],
    queryFn: async () => {
      if (!db)
        return (await localStore<Project[]>("projects", "list")).sort((a, b) =>
          b.updated_at.localeCompare(a.updated_at),
        );
      const { data, error } = await db
        .from("scene_projects")
        .select("*")
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return data as Project[];
    },
  });
  const projects = q.data || [],
    files = project?.assets || [],
    file = files[i],
    all = projects.flatMap((p) => p.assets);
  const [compact, setCompact] = useState(false);
  const visible = projects
    .filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) =>
      order === "Name"
        ? a.name.localeCompare(b.name)
        : order === "Image count"
          ? b.assets.length - a.assets.length
          : b.updated_at.localeCompare(a.updated_at),
    );
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        open(true);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    say("");
    try {
      await fn();
      say("");
      await q.refetch();
    } catch (e) {
      say((e as Error).message);
    } finally {
      advance(0);
      setBusy(false);
    }
  }
  async function save(assets: Asset[]) {
    if (!project) return;
    if (team.active) return team.save(assets);
    if (!db) {
      const next = { ...project, assets, updated_at: new Date().toISOString() };
      await localStore("projects", "put", project.id, next);
      pick(next);
      return;
    }
    const { data, error } = await db
      .from("scene_projects")
      .update({ assets, updated_at: new Date().toISOString() })
      .eq("id", project.id)
      .eq("updated_at", project.updated_at)
      .select()
      .single();
    if (error)
      throw Error(
        "Save failed. Reopen the project to check for newer changes.",
      );
    pick(data);
  }
  async function url(f: Asset) {
    if (team.active && project?.revision) return team.image(f);
    if (!bucket) return localStore<string>("images", "get", f.path);
    const { data, error } = await bucket.createSignedUrl(f.path, 900);
    if (error) throw error;
    return data.signedUrl;
  }
  const image = useQuery({
    queryKey: ["image", file?.path],
    enabled: !!file && !viewer,
    queryFn: async () => {
      const r = await fetch(await url(file));
      if (!r.ok) throw Error("Image unavailable");
      return fileToDataUrl(await r.blob());
    },
  });
  function upload(list: FileList) {
    const items = Array.from(list);
    return run(async () => {
      const next = [...files];
      for (const [index, item] of items.entries()) {
        advance((index + 1) / items.length);
        say("Uploading " + (index + 1) + " / " + items.length);
        const { width, height, dataUrl } = await fileToDataUrl(item, 4096);
        const path = (user?.id || "local") + "/" + crypto.randomUUID() + ".jpg";
        if (team.active) {
          const sharedPath = await team.upload(
            await (await fetch(dataUrl)).blob(),
          );
          next.push({
            width,
            height,
            path: sharedPath,
            name: item.name,
            boxes: [],
          });
          continue;
        }
        if (!bucket) {
          await localStore("images", "put", path, dataUrl);
          next.push({ width, height, path, name: item.name, boxes: [] });
          continue;
        }
        const blob = await (await fetch(dataUrl)).blob();
        const { error } = await bucket.upload(path, blob);
        if (error) throw error;
        next.push({ width, height, path, name: item.name, boxes: [] });
      }
      await save(next);
      select(files.length);
    });
  }
  const [code,setCode]=useState("");
  const [epochs, setEpochs] = useState(3);
  async function train() {
    const labeled = files.filter(
      (f) => f.boxes.length && f.review === "approved",
    );
    if (labeled.length < 2)
      throw Error("Approve at least two labeled images in Review first.");
    if (labeled.length > 100)
      throw Error("A training run supports up to 100 labeled images.");
    const samples = [];
    // Bound simultaneous downloads and preserve the order of the validation split.
    for(let i=0;i<labeled.length;i+=3){
      const batch = await Promise.all(labeled.slice(i,i+3).map(async f=>{
        const r = await fetch(await url(f));
        if(!r.ok) throw Error("Unable to read training image");
        const image = await fileToDataUrl(await r.blob(),640);
        return {image_url:image.dataUrl,boxes:f.boxes};
      }));
      samples.push(...batch);
    }
    if(hosted && trainModel==="colab"){
      setCode(await createTransfer({task:"yolo",epochs,validation,samples}));
      return;
    }
    const response = await fetch("/api/training", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        project_id: project?.id,
        epochs,
        samples,
        validation,
        model: hosted ? "scene-fast" : trainModel,
      }),
    });
    if (!response.ok)
      throw Error(
        response.status === 413
          ? "Training request too large. Use fewer images."
          : "Unable to start training. Check labels and server capacity.",
      );
    router.push("/training");
  }
  async function archive(yolo: boolean) {
    const entries: Record<string, Uint8Array> = {};
    const names = [
      ...new Set(files.flatMap((f) => f.boxes.map((b) => b.label || "object"))),
    ];
    if (yolo) entries["classes.txt"] = strToU8(names.join("\n"));
    else entries["annotations.json"] = strToU8(exportLabels(files));
    for (const f of files) {
      const name = f.path.split("/").pop()!;
      const r = await fetch(await url(f));
      if (!r.ok) throw Error("Image unavailable");
      entries["images/" + name] = new Uint8Array(await r.arrayBuffer());
      if (yolo)
        entries["labels/" + name.replace(".jpg", ".txt")] = strToU8(
          exportLabels([f], true, names),
        );
    }
    download(
      zipSync(entries, { level: 0 }).slice().buffer,
      yolo ? "yolo.zip" : "coco.zip",
    );
  }
  function download(data: string | ArrayBuffer, name: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data]));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div className="studio flex min-h-screen">
      <main className="flex-1 min-w-0">
        <div className="max-w-[1480px] mx-auto p-4 md:p-7">
          {project && (
            <div className="mb-4 text-sm flex flex-wrap items-center gap-3">
              <button
                disabled={dirty || busy}
                className="text-[var(--accent)] font-semibold"
                onClick={() => {
                  team.leave();
                  openTab("Annotate");
                }}
              >
                ← {t("All projects")}
              </button>
              <span>/</span>
              <span>{project.assets.length} images</span>
              <span>·</span>
              <span>
                {files.filter((f) => f.review === "approved").length} approved
              </span>
              <span>·</span>
              <span>{files.reduce((n, f) => n + f.boxes.length, 0)} boxes</span>
            </div>
          )}
          <div className="flex flex-wrap gap-4 items-center mb-5">
            <h1 className="mr-auto text-3xl font-bold tracking-tight">
              {project?.name || t("Your workspace")}
            </h1>
            {project && !team.active && (
              <button
                className="share-btn"
                disabled={dirty || busy}
                onClick={() => {
                  if (
                    confirm(
                      "Create a team copy on the SceneAI server, including images and annotations? The original stays separate.",
                    )
                  )
                    void run(() => team.share(url));
                }}
              >
                Share project
              </button>
            )}
            <Locale />
            <Dialog.Root open={menu} onOpenChange={open}>
              <Dialog.Trigger className="panel !p-3">
                Navigate　⌘ K
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 bg-black/40 z-40" />
                <Dialog.Content className="fixed top-1/4 left-1/2 -translate-x-1/2 z-50 panel grid gap-3 w-72">
                  <Dialog.Title className="font-bold">Go to</Dialog.Title>
                  {[
                    "datasets",
                    "analysis",
                    "models",
                    "profile",
                    "settings",
                    "camera",
                    "video",
                  ]
                    .filter(
                      (x) => !localMode || !["profile", "settings"].includes(x),
                    )
                    .map((x) => (
                      <a className="capitalize" key={x} href={"/" + x}>
                        {x}
                      </a>
                    ))}
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
            <a href="/analysis" className="cta">
              <ScanLine />
              {t("Analyze image")}
            </a>
          </div>
          {(msg || q.error || image.error) && (
            <p role="status" className="panel mb-4">
              {msg || q.error?.message || image.error?.message}
            </p>
          )}
          {localMode && !project && (
            <p className="mb-5 text-sm">
              {user
                ? "Account projects and images are stored on this computer."
                : "Local workspace · Images are stored in this browser."}{" "}
              Saved versions and training results live on the local API server.
            </p>
          )}
          {busy && progress > 0 && (
            <progress
              className="w-full accent-violet-600 mb-3"
              aria-label="Upload progress"
              max={1}
              value={progress}
            />
          )}
          {team.error && (
            <div className="panel" role="alert">
              {team.error}{" "}
              <button onClick={team.leave}>Back to projects</button>
            </div>
          )}
          {!project && !team.active && (
            <>
              <TeamList team={team} />
              <Tour />
            </>
          )}
          {team.active && !project && (
            <p role="status">Opening shared project…</p>
          )}
          <TeamPanel team={team} file={file} />
          {viewer && project && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {files.map((f, j) => (
                <button
                  className="panel"
                  key={f.path}
                  onClick={() => select(j)}
                >
                  <Thumb file={f} url={url} />
                  {f.name} · {f.review || "pending"}
                </button>
              ))}
            </div>
          )}
          <fieldset
            hidden={viewer || (!!team.active && !project)}
            disabled={busy || viewer}
            className="min-w-0"
          >
            {!project ? (
              <>
                <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 stats dash-stat">
                  {[
                    ["Projects", projects.length],
                    ["Images", all.length],
                    [
                      "Approved",
                      all.filter((f) => f.review === "approved").length,
                    ],
                    ["Labels", all.flatMap((f) => f.boxes).length],
                  ].map(([title, n]) => (
                    <article key={title} className="panel">
                      {t(String(title))}
                      <div className="text-4xl mt-3 font-semibold">{n}</div>
                    </article>
                  ))}
                </section>
                <div className="flex items-center flex-wrap gap-3 mt-8">
                  <h2 className="text-xl font-bold mr-auto">
                    {t("Projects")}{" "}
                    <small className="opacity-60">{visible.length}</small>
                  </h2>
                  <div className="flex items-center gap-1">
                    {["Grid", "List"].map((mode, i) => (
                      <button
                        key={mode}
                        className="subtle view-option"
                        aria-pressed={compact === !!i}
                        onClick={() => setCompact(!!i)}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <input
                    type="search"
                    aria-label="Find projects"
                    placeholder="Find projects…"
                    value={search}
                    onChange={(e) => find(e.target.value)}
                  />
                  <select
                    aria-label="Project order"
                    value={order}
                    onChange={(e) => sort(e.target.value)}
                  >
                    <option>Recent</option>
                    <option>Name</option>
                    <option>Image count</option>
                  </select>
                </div>
                <form
                  className="project-create flex gap-3 my-5 flex-wrap"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = String(
                      new FormData(e.currentTarget).get("name"),
                    ).trim();
                    run(async () => {
                      if (!name) throw Error("Enter a project name");
                      if (!db) {
                        const next = {
                          id: crypto.randomUUID(),
                          name,
                          assets: [],
                          updated_at: new Date().toISOString(),
                        };
                        await localStore("projects", "put", next.id, next);
                        pick(next);
                        select(0);
                        return;
                      }
                      const { data, error } = await db
                        .from("scene_projects")
                        .insert({ name })
                        .select()
                        .single();
                      if (error) throw error;
                      pick(data);
                      select(0);
                    });
                  }}
                >
                  <input
                    name="name"
                    required
                    maxLength={100}
                    placeholder={t("New project name")}
                  />
                  <button className="cta">
                    <Plus />
                    {t("Create project")}
                  </button>
                </form>
                {q.isLoading ? (
                  "Loading projects…"
                ) : !projects.length ? (
                  <div className="panel">
                    <CloudUpload size={40} />
                    Create a project, upload your images and review the
                    suggested labels.
                  </div>
                ) : (
                  <>
                    <div
                      className={
                        compact
                          ? "project-list grid gap-2"
                          : "grid sm:grid-cols-2 xl:grid-cols-3 gap-5"
                      }
                    >
                      {!visible.length && <p>No matching projects</p>}
                      {visible.map((p) => (
                        <button
                          className="panel project-card text-left grid gap-3 min-w-0"
                          key={p.id}
                          onClick={() => {
                            pick(p);
                            select(0);
                          }}
                        >
                          <div className="cover">
                            {p.assets.length ? (
                              <Thumb file={p.assets[0]} url={url} />
                            ) : (
                              <CloudUpload size={34} />
                            )}
                          </div>
                          <b className="text-lg truncate">{p.name}</b>
                          <small>
                            Updated{" "}
                            {new Date(p.updated_at).toLocaleDateString()} ·{" "}
                            {
                              p.assets.filter((a) => a.review === "approved")
                                .length
                            }{" "}
                            approved
                          </small>
                          {p.assets.length} images ·{" "}
                          {p.assets.filter((f) => f.boxes.length).length}{" "}
                          labeled
                          <progress
                            className="w-full accent-violet-600"
                            max={p.assets.length || 1}
                            value={
                              p.assets.filter((f) => f.boxes.length).length
                            }
                          />
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <label
                  className={
                    file
                      ? "flex items-center gap-3 flex-wrap text-sm cursor-pointer text-[var(--accent)] font-semibold mb-4"
                      : "panel my-5 flex flex-wrap gap-4 items-center border-dashed cursor-pointer hover:border-violet-500"
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (!busy && !dirty) upload(e.dataTransfer.files);
                  }}
                >
                  <CloudUpload /> {t("Drop images or browse")}
                  <input
                    disabled={dirty}
                    className={file ? "sr-only" : ""}
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      if (e.target.files) upload(e.target.files);
                    }}
                  />
                </label>
                {file && (
                  <>
                    <fieldset disabled={dirty} className="min-w-0">
                      {["Annotate", "Compare", "Evaluate"].includes(tab) && (
                        <div className="flex flex-wrap gap-4 mb-5 items-center toolbox">
                          <label className="flex gap-2 items-center text-sm">
                            Confidence {Math.round(threshold * 100)}%
                            <input
                              aria-label="Confidence"
                              type="range"
                              min=".2"
                              max=".95"
                              step=".05"
                              value={threshold}
                              onChange={(e) =>
                                setThreshold(Number(e.target.value))
                              }
                            />
                          </label>
                          {tab === "Annotate" && (
                            <select
                              aria-label="Auto-label detector"
                              value={model}
                              onChange={(e) => choose(e.target.value)}
                            >
                              {choices.map((m) => (
                                <option value={m} key={m}>
                                  {m.startsWith("run:")
                                    ? "Trained · " + m.slice(4, 12)
                                    : m}
                                </option>
                              ))}
                            </select>
                          )}
                          <input
                            placeholder={t("Class or prompt")}
                            value={prompt}
                            onChange={(e) => ask(e.target.value)}
                          />
                          {tab === "Annotate" && (
                            <>
                              <button
                                className="cta"
                                onClick={() =>
                                  run(async () => {
                                    const next = [...files];
                                    for (const [j, f] of files.entries()) {
                                      if (
                                        f.boxes.length ||
                                        f.review === "approved"
                                      )
                                        continue;
                                      say(
                                        "Labeling " +
                                          (j + 1) +
                                          " / " +
                                          files.length,
                                      );
                                      const response = await fetch(
                                        await url(f),
                                      );
                                      if (!response.ok)
                                        throw Error("Image unavailable");
                                      const { dataUrl } = await fileToDataUrl(
                                        await response.blob(),
                                      );
                                      const boxes = await predictions(
                                        dataUrl,
                                        model,
                                        prompt,
                                        threshold,
                                      );
                                      next[j] = {
                                        ...f,
                                        boxes,
                                        review: "pending",
                                        source: model,
                                      };
                                    }
                                    await save(next);
                                  })
                                }
                              >
                                {t("Auto-label empty images")}
                              </button>
                              <button onClick={() => run(() => archive(false))}>
                                COCO
                              </button>
                              <button onClick={() => run(() => archive(true))}>
                                YOLO
                              </button>
                            </>
                          )}
                        </div>
                      )}
                      <Review
                        key={project.id}
                        files={files}
                        project={project.id}
                        index={i}
                        choose={select}
                        tab={tab}
                        open={openTab}
                        save={save}
                        run={run}
                        url={url}
                        src={image.data?.dataUrl}
                        models={choices}
                        prompt={prompt}
                        threshold={threshold}
                      />
                    </fieldset>
                    {tab === "Annotate" && (
                      <>
                        <details className="panel mb-4">
                          <summary>Train a detector</summary>
                          <div className="flex flex-wrap gap-4 items-center mt-4">
                            <select
                              value={hosted && trainModel!=="colab" ? "scene-fast" : trainModel}
                              onChange={(e) => {setTrainModel(e.target.value);setCode("")}}
                            >
                              {hosted ? <><option value="scene-fast">Scene Fast · Cloud CPU</option><option value="colab">Full YOLO26n training · Colab</option></> : ["yolo26n", "yolo11n", "yolov8n"].map((n) => (
                                <option key={n}>{n}</option>
                              ))}
                            </select>
                            <p className="text-xs leading-5">
                              {hosted && trainModel==="colab"?"Train all model layers in an interactive Colab session. Save the resulting weights from Colab. ":hosted && "Trains a classifier on approved crops using fixed YOLO26n proposals. Include every class in the training split. Download weights before redeployment. "}Only approved labels enter training. Medical, industrial and agricultural use
                              requires separate domain data and evaluation.
                            </p>
                            <label>
                              Validation{" "}
                              <select
                                value={validation}
                                onChange={(e) => split(Number(e.target.value))}
                              >
                                {[0.1, 0.2, 0.3, 0.4, 0.5].map((v) => (
                                  <option value={v} key={v}>
                                    {v * 100}%
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                          <p className="my-3">
                            Uses saved bounding boxes, including polygon bounds.
                            The last {validation * 100}% of images (at least
                            one) are held out for validation. Training uses the
                            server CPU.
                          </p>
                          <label>
                            Epochs{" "}
                            <input
                              type="number"
                              min={1}
                              max={50}
                              value={epochs}
                              onChange={(e) =>
                                setEpochs(Number(e.target.value))
                              }
                            />
                          </label>
                          <button
                            className="cta ml-3"
                            disabled={dirty || epochs < 1 || epochs > 50}
                            onClick={() => run(train)}
                          >
                            {trainModel==="colab"?"Prepare Colab transfer":"Start training"}</button>
                          {code && <Notebook key={code} code={code}/>}
                        </details>
                        {image.data && (
                          <>
                            <Canvas
                              key={file.path + JSON.stringify(file.boxes)}
                              src={image.data.dataUrl}
                              onDirty={setDirty}
                              initial={file.boxes}
                              save={(boxes: Box[]) =>
                                run(() =>
                                  save(
                                    files.map((f, j) =>
                                      i === j
                                        ? { ...f, boxes, review: "pending" }
                                        : f,
                                    ),
                                  ),
                                )
                              }
                            />
                            <button
                              disabled={dirty}
                              className="mt-5"
                              onClick={() => {
                                setSelectedImage(image.data);
                                router.push("/analysis");
                              }}
                            >
                              {t("Open in analysis")} →
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </fieldset>
        </div>
      </main>
    </div>
  );
}
