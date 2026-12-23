import { readApiJson } from "./api-json";

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (typeof window !== "undefined") {
    const existing = window.localStorage.getItem("honeyhive-client-id");
    const id = existing ?? crypto.randomUUID();
    if (!existing) window.localStorage.setItem("honeyhive-client-id", id);
    headers.set("x-honeyhive-client", id);
  }
  const res = await fetch(path, { ...init, headers, cache: "no-store" });
  const data = await readApiJson<T>(res);
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function formatWhen(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d) + " ET";
}

export function cls(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}
