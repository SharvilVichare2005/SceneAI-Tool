"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {localMode} from "@/lib/local";
import { DEFAULT_BASE_URL, checkHealth } from "@/services/inferenceApi";

type ServerStatus = "unknown" | "online" | "offline";

interface ServerContextValue {
  baseUrl: string;
  setBaseUrl: (url: string) => void;
  status: ServerStatus;
  refresh: () => void;
}

const ServerContext = createContext<ServerContextValue>({
  baseUrl: DEFAULT_BASE_URL,
  setBaseUrl: () => {},
  status: "unknown",
  refresh: () => {},
});

export function ServerProvider({ children }: { children: React.ReactNode }) {
  const [baseUrl, setBaseUrlState] = useState<string>(DEFAULT_BASE_URL);
  const [status, setStatus] = useState<ServerStatus>("unknown");

  useEffect(() => {
    const stored = localStorage.getItem("app:baseUrl");
    if (stored && localMode) setBaseUrlState(stored);
  }, []);

  const refresh = useCallback(async () => {
    const ok = await checkHealth(baseUrl);
    setStatus(ok ? "online" : "offline");
  }, [baseUrl]);

  useEffect(() => {
    let lastCheck = 0;
    function check() {
      if (document.hidden || Date.now()-lastCheck < 60000) return;
      lastCheck=Date.now();
      void refresh();
    }
    check();
    document.addEventListener("visibilitychange",check);
    window.addEventListener("pointerdown",check);
    window.addEventListener("keydown",check);
    return ()=>{
      document.removeEventListener("visibilitychange",check);
      window.removeEventListener("pointerdown",check);
      window.removeEventListener("keydown",check);
    };
  }, [refresh]);

  const setBaseUrl = (url: string) => {
    if(!localMode) return;
    const clean = url.trim().replace(/\/$/, "");
    setBaseUrlState(clean || DEFAULT_BASE_URL);
    localStorage.setItem("app:baseUrl", clean || DEFAULT_BASE_URL);
  };

  return (
    <ServerContext.Provider value={{ baseUrl, setBaseUrl, status, refresh }}>
      {children}
    </ServerContext.Provider>
  );
}

export function useServer() {
  return useContext(ServerContext);
}
