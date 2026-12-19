import { mkdir, readFile, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import type { UserPick, WatchItem } from "./types";

type Bucket = {
  picks: UserPick[];
  watchlist: WatchItem[];
};

type StoreShape = {
  clients: Record<string, Bucket>;
};

const STORE_PATH = path.join(os.tmpdir(), "honeyhive-store.json");

let memoryStore: StoreShape = { clients: {} };
let queue: Promise<unknown> = Promise.resolve();

function emptyBucket(): Bucket {
  return { picks: [], watchlist: [] };
}

async function readStore(): Promise<StoreShape> {
  try {
    const raw = await readFile(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw) as StoreShape & Bucket;
    if (parsed.clients) {
      memoryStore = { clients: parsed.clients };
      return memoryStore;
    }
    memoryStore = { clients: { legacy: { picks: parsed.picks ?? [], watchlist: parsed.watchlist ?? [] } } };
    return memoryStore;
  } catch {
    return memoryStore;
  }
}

async function writeStore(store: StoreShape) {
  memoryStore = store;
  try {
    await mkdir(path.dirname(STORE_PATH), { recursive: true });
    await writeFile(STORE_PATH, JSON.stringify(store), "utf8");
  } catch {
    // Vercel and other serverless hosts may only allow ephemeral /tmp writes.
    // Keep the in-memory copy so the request still succeeds.
  }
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
  try {
    const store = await readStore();
    return store.clients[clientId]?.picks ?? [];
  } catch {
    return memoryStore.clients[clientId]?.picks ?? [];
  }
}

export async function savePick(clientId: string, pick: UserPick) {
  try {
    return await withLock(async () => {
      const store = await readStore();
      const current = bucket(store, clientId);
      current.picks = [pick, ...current.picks.filter((p) => p.id !== pick.id)];
      await writeStore(store);
      return pick;
    });
  } catch {
    const current = bucket(memoryStore, clientId);
    current.picks = [pick, ...current.picks.filter((p) => p.id !== pick.id)];
    return pick;
  }
}

export async function updatePick(clientId: string, id: string, patch: Partial<UserPick>) {
  try {
    return await withLock(async () => {
      const store = await readStore();
      const current = bucket(store, clientId);
      current.picks = current.picks.map((p) => (p.id === id ? { ...p, ...patch, id } : p));
      await writeStore(store);
      return current.picks.find((p) => p.id === id) ?? null;
    });
  } catch {
    const current = bucket(memoryStore, clientId);
    current.picks = current.picks.map((p) => (p.id === id ? { ...p, ...patch, id } : p));
    return current.picks.find((p) => p.id === id) ?? null;
  }
}

export async function deletePick(clientId: string, id: string) {
  try {
    await withLock(async () => {
      const store = await readStore();
      const current = bucket(store, clientId);
      current.picks = current.picks.filter((p) => p.id !== id);
      await writeStore(store);
    });
  } catch {
    const current = bucket(memoryStore, clientId);
    current.picks = current.picks.filter((p) => p.id !== id);
  }
}

export async function listWatchlist(clientId: string) {
  try {
    const store = await readStore();
    return store.clients[clientId]?.watchlist ?? [];
  } catch {
    return memoryStore.clients[clientId]?.watchlist ?? [];
  }
}

export async function saveWatch(clientId: string, item: WatchItem) {
  try {
    return await withLock(async () => {
      const store = await readStore();
      const current = bucket(store, clientId);
      current.watchlist = [item, ...current.watchlist.filter((w) => w.id !== item.id)];
      await writeStore(store);
      return item;
    });
  } catch {
    const current = bucket(memoryStore, clientId);
    current.watchlist = [item, ...current.watchlist.filter((w) => w.id !== item.id)];
    return item;
  }
}

export async function deleteWatch(clientId: string, id: string) {
  try {
    await withLock(async () => {
      const store = await readStore();
      const current = bucket(store, clientId);
      current.watchlist = current.watchlist.filter((w) => w.id !== id);
      await writeStore(store);
    });
  } catch {
    const current = bucket(memoryStore, clientId);
    current.watchlist = current.watchlist.filter((w) => w.id !== id);
  }
}

export function clientIdFrom(request: Request) {
  return request.headers.get("x-honeyhive-client") || "anonymous";
}
