"use client";

import { useEffect, useState } from "react";

export function useLoad<T>(key: string, loader: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key: "" });

  useEffect(() => {
    let cancelled = false;
    loader()
      .then((data) => {
        if (!cancelled) setState({ key, data });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ key, error: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
    };
    // loader is recreated by callers; key is the cache identity
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return {
    data: state.key === key ? state.data : undefined,
    error: state.key === key ? state.error ?? "" : "",
    loading: state.key !== key,
  };
}

export function getClientId() {
  if (typeof window === "undefined") return "server";
  const existing = window.localStorage.getItem("honeyhive-client-id");
  if (existing) return existing;
  const id = crypto.randomUUID();
  window.localStorage.setItem("honeyhive-client-id", id);
  return id;
}
