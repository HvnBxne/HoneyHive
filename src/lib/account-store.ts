import { emptyProfile, sanitizeProfile, type AccountProfile } from "./account-profile";

export type StoredUser = {
  id: string;
  displayName: string;
  username: string;
  salt: string;
  hash: string;
  createdAt: string;
  lastLoginAt?: string;
  lastSyncedAt?: string;
};

const USER_INDEX_KEY = "hh:user-index";

type RedisConfig = { url: string; token: string };

function redisConfig(): RedisConfig | null {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (upstashUrl && upstashToken) return { url: upstashUrl.replace(/\/$/, ""), token: upstashToken };
  const kvUrl = process.env.KV_REST_API_URL?.trim();
  const kvToken = process.env.KV_REST_API_TOKEN?.trim();
  if (kvUrl && kvToken) return { url: kvUrl.replace(/\/$/, ""), token: kvToken };
  return null;
}

export function cloudStoreEnabled() {
  return Boolean(redisConfig());
}

export function redisRestToken() {
  return redisConfig()?.token ?? null;
}

export function normalizeAccountId(value: string) {
  return value.trim().toLowerCase();
}

function userKey(username: string) {
  return `hh:user:${normalizeAccountId(username)}`;
}

function accountKey(userId: string) {
  return `hh:account:${userId}`;
}

function profileKey(userId: string) {
  return `hh:profile:${userId}`;
}

export async function redisCommand<T>(command: unknown[]): Promise<T | null> {
  const config = redisConfig();
  if (!config) throw new Error("Cloud storage is not connected.");
  const res = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Cloud storage request failed.");
  }
  const data = (await res.json()) as { result?: T | null; error?: string };
  if (data.error) throw new Error("Cloud storage request failed.");
  return (data.result ?? null) as T | null;
}

export async function redisPipeline(commands: unknown[][]): Promise<unknown[]> {
  const config = redisConfig();
  if (!config) throw new Error("Cloud storage is not connected.");
  const res = await fetch(`${config.url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commands),
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Cloud storage request failed.");
  const data = (await res.json()) as Array<{ result?: unknown; error?: string }>;
  if (!Array.isArray(data) || data.some((item) => item?.error)) throw new Error("Cloud storage request failed.");
  return data.map((item) => item?.result ?? null);
}

async function redisGetJson<T>(key: string): Promise<T | null> {
  const raw = await redisCommand<string | T>(["GET", key]);
  if (raw == null) return null;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  return raw;
}

async function redisSetJson(key: string, value: unknown) {
  await redisCommand(["SET", key, JSON.stringify(value)]);
}

export async function getStoredUser(username: string) {
  return redisGetJson<StoredUser>(userKey(username));
}

export async function getStoredUserById(userId: string) {
  const username = await redisCommand<string>(["GET", accountKey(userId)]);
  if (!username) return null;
  return getStoredUser(username);
}

export async function indexStoredUsername(username: string) {
  await redisCommand(["SADD", USER_INDEX_KEY, normalizeAccountId(username)]);
}

export async function saveStoredUser(user: StoredUser) {
  await redisSetJson(userKey(user.username), user);
  await redisCommand(["SET", accountKey(user.id), user.username]);
  await indexStoredUsername(user.username);
}

export async function touchStoredUser(username: string, patch: Partial<Pick<StoredUser, "lastLoginAt" | "lastSyncedAt">>) {
  const user = await getStoredUser(username);
  if (!user) return null;
  const next = { ...user, ...patch };
  await saveStoredUser(next);
  return next;
}

async function scanUsernames() {
  const names = new Set<string>();
  let cursor = "0";
  for (let step = 0; step < 40; step += 1) {
    const result = await redisCommand<[string | number, string[]]>(["SCAN", cursor, "MATCH", "hh:user:*", "COUNT", 200]);
    if (!Array.isArray(result)) throw new Error("Cloud storage request failed.");
    const next = result;
    cursor = String(next[0] ?? "0");
    for (const key of next[1] ?? []) {
      if (key.startsWith("hh:user:")) names.add(key.slice("hh:user:".length));
    }
    if (cursor === "0") break;
  }
  return names;
}

export async function listStoredUsernames() {
  const names = await scanUsernames();
  const indexed = (await redisCommand<string[]>(["SMEMBERS", USER_INDEX_KEY])) ?? [];
  for (const name of indexed) names.add(normalizeAccountId(name));
  for (const name of names) await indexStoredUsername(name);
  return [...names].sort();
}

export async function readStoredProfile(userId: string) {
  const profile = await redisGetJson<AccountProfile>(profileKey(userId));
  return profile ? sanitizeProfile(profile) : null;
}

export async function getStoredProfile(userId: string) {
  return (await readStoredProfile(userId)) ?? emptyProfile();
}

export async function saveStoredProfile(userId: string, profile: AccountProfile) {
  const clean = sanitizeProfile({ ...profile, updatedAt: new Date().toISOString() });
  await redisSetJson(profileKey(userId), clean);
  return clean;
}
