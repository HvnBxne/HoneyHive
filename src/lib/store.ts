import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import type { UserPick, WatchItem } from "./types";

type Bucket = {
  picks: UserPick[];
  watchlist: WatchItem[];
};

type StoreShape = {
  clients: Record<string, Bucket>;
};

const STORE_PATH = path.join(process.cwd(), "data", "honeyhive-store.json");

let queue: Promise<unknown> = Promise.resolve();

function emptyBucket(): Bucket {
  return { picks: [], watchlist: [] };
}

async function readStore(): Promise<StoreShape> {
  try {
    const raw = await readFile(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw) as StoreShape & Bucket;
    if (parsed.clients) return { clients: parsed.clients };
    return { clients: { legacy: { picks: parsed.picks ?? [], watchlist: parsed.watchlist ?? [] } } };
  } catch {
    return { clients: {} };
  }
}

async function writeStore(store: StoreShape) {
  await mkdir(path.dirname(STORE_PATH), { recursive: true });
  await writeFile(STORE_PATH, JSON.stringify(store, null, 2), "utf8");
}

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function bucket(store: StoreShape, clientId: string) {
  if (!store.clients[clientId]) store.clients[clientId] = emptyBucket();
  return store.clients[clientId];
}

export async function listPicks(clientId: string) {
  const store = await readStore();
  return store.clients[clientId]?.picks ?? [];
}

export async function savePick(clientId: string, pick: UserPick) {
  return withLock(async () => {
    const store = await readStore();
    const current = bucket(store, clientId);
    current.picks = [pick, ...current.picks.filter((p) => p.id !== pick.id)];
    await writeStore(store);
    return pick;
  });
}

export async function updatePick(clientId: string, id: string, patch: Partial<UserPick>) {
  return withLock(async () => {
    const store = await readStore();
    const current = bucket(store, clientId);
    current.picks = current.picks.map((p) => (p.id === id ? { ...p, ...patch, id } : p));
    await writeStore(store);
    return current.picks.find((p) => p.id === id) ?? null;
  });
}

export async function deletePick(clientId: string, id: string) {
  return withLock(async () => {
    const store = await readStore();
    const current = bucket(store, clientId);
    current.picks = current.picks.filter((p) => p.id !== id);
    await writeStore(store);
  });
}

export async function listWatchlist(clientId: string) {
  const store = await readStore();
  return store.clients[clientId]?.watchlist ?? [];
}

export async function saveWatch(clientId: string, item: WatchItem) {
  return withLock(async () => {
    const store = await readStore();
    const current = bucket(store, clientId);
    current.watchlist = [item, ...current.watchlist.filter((w) => w.id !== item.id)];
    await writeStore(store);
    return item;
  });
}

export async function deleteWatch(clientId: string, id: string) {
  return withLock(async () => {
    const store = await readStore();
    const current = bucket(store, clientId);
    current.watchlist = current.watchlist.filter((w) => w.id !== id);
    await writeStore(store);
  });
}

export function clientIdFrom(request: Request) {
  return request.headers.get("x-honeyhive-client") || "anonymous";
}
