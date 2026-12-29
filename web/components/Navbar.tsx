"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import {
  Scan,
  FolderKanban,
  ImageIcon,
  ChartSpline,
  Boxes,
  Camera,
  Video,
  Settings,
  ShieldCheck,
  User,
  Shield,
  LogOut,
  Menu,
  X,
  Orbit,
  Layers,
} from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { ServerStatusBadge } from "./ServerStatusBadge";
import { useAuth } from "@/context/AuthContext";
import { localMode } from "@/lib/local";
import { useWords } from "./Locale";

export function Frame({ children }: { children: React.ReactNode }) {
  const path = usePathname(),
    drawer = useRef<HTMLDialogElement>(null),
    t = useWords();
  const { user, isAdmin, signOut } = useAuth();
  if ((path === "/" && !user) || path === "/login" || path.startsWith("/auth"))
    return children;
  const sections = [
    {
      name: "Workspace",
      items: [
        ["/datasets", "Projects", FolderKanban],
        ["/analysis", "Analyze image", Scan],
        ["/editor", "Editor", ImageIcon],
      ],
    },
    {
      name: "Models",
      items: [
        ["/training", "Training", ChartSpline],
        ["/models", "Model hub", Boxes],
      ],
    },
    {
      name: "Capture",
      items: [
        ["/camera", "Camera", Camera],
        ["/video", "Video", Video],
      ],
    },
    {
      name: "Account",
      items: [
        ["/profile", "Profile", User],
        ["/settings", "Settings", Settings],
        ["/security", "Security", ShieldCheck],
        ["/admin", "Admin", Shield],
      ],
    },
  ] as const;
  const current = path === "/" ? "/datasets" : path;
  const links = sections
    .map((s) => ({
      name: s.name,
      items: [...s.items].filter(([url]) => url !== "/admin" || isAdmin),
    }))
    .filter((s) => s.name !== "Account" || !localMode);
  const active = links.flatMap((s) => s.items).find(([url]) => url === current);
  const nav = (
    <nav className="rail" aria-label="Workspace">
      <Link
        className="wordmark"
        href="/"
        onClick={() => drawer.current?.close()}
      >
        <Layers size={25} />
        SceneAI
      </Link>
      {links.map((s) => (
        <div key={s.name}>
          <h2>{s.name}</h2>
          {s.items.map(([url, label, Icon]) => (
            <Link
              key={url}
              aria-current={current === url ? "page" : undefined}
              href={url}
              onClick={() => drawer.current?.close()}
            >
              <Icon size={17} />
              {t(label)}
            </Link>
          ))}
        </div>
      ))}
      <footer>
        <User size={17} />
        <span className="truncate">{user?.name || "Local workspace"}</span>
        {user && (
          <button
            className="ml-auto"
            title="Sign out"
            onClick={() => void signOut()}
          >
            <LogOut size={16} />
          </button>
        )}
      </footer>
    </nav>
  );
  return (
    <div className="console nova">
      <dialog ref={drawer} aria-label="Navigation">
        <button
          className="absolute right-3 top-5 text-white"
          aria-label="Close menu"
          onClick={() => drawer.current?.close()}
        >
          <X />
        </button>
        {nav}
      </dialog>
      <div className="min-w-0">
        <header className="command">
          <button
            className="nova-menu"
            aria-label="Open menu"
            onClick={() => drawer.current?.showModal()}
          >
            <Menu />
          </button>
          <Link className="nova-brand" href="/">
            <Orbit size={25} />
            SceneAI
          </Link>
          <nav aria-label="Studio" className="nova-links">
            {links
              .slice(0, 3)
              .flatMap((section) => section.items)
              .map(([url, label, Icon]) => (
                <Link
                  href={url}
                  key={url}
                  aria-current={current === url ? "page" : undefined}
                >
                  <Icon size={16} />
                  {t(label)}
                </Link>
              ))}
          </nav>
          <strong className="nova-current">
            {t(active?.[1] || "Workspace")}
          </strong>
          <ServerStatusBadge />
          <ThemeToggle />
          {!localMode && (
            <button
              className="nova-account"
              aria-label="Account menu"
              onClick={() => drawer.current?.showModal()}
            >
              {user?.name?.slice(0, 1).toUpperCase() || <User size={17} />}
            </button>
          )}
        </header>
        {children}
      </div>
    </div>
  );
}
