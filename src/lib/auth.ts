export type AccountRecord = {
  id: string;
  displayName: string;
  username: string;
  salt: string;
  hash: string;
  createdAt: string;
};

export type PublicUser = {
  id: string;
  displayName: string;
  username: string;
  isAdmin?: boolean;
};

const ACCOUNTS_KEY = "honeyhive-accounts";
const SESSION_KEY = "honeyhive-session";
const CLOUD_USER_KEY = "honeyhive-cloud-user";
export const AUTH_EVENT = "honeyhive-auth";

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(key, JSON.stringify(value));
}

function emitAuth() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(AUTH_EVENT));
}

function toB64(buf: ArrayBuffer | Uint8Array) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function fromB64(value: string) {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export async function hashPassword(password: string, saltB64?: string) {
  const salt = saltB64 ? fromB64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 120_000, hash: "SHA-256" },
    key,
    256,
  );
  return { salt: toB64(salt), hash: toB64(bits) };
}

function loadAccounts(): AccountRecord[] {
  const accounts = readJson<AccountRecord[]>(ACCOUNTS_KEY, []);
  return Array.isArray(accounts) ? accounts : [];
}

function saveAccounts(accounts: AccountRecord[]) {
  writeJson(ACCOUNTS_KEY, accounts);
}

export function getSessionUserId() {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(SESSION_KEY);
}

export function getCloudUser(): PublicUser | null {
  const user = readJson<PublicUser | null>(CLOUD_USER_KEY, null);
  if (!user?.id || !user.username) return null;
  return { id: user.id, displayName: user.displayName, username: user.username, isAdmin: Boolean(user.isAdmin) };
}

export function setCloudUser(user: PublicUser | null) {
  if (typeof window === "undefined") return;
  if (!user) {
    window.localStorage.removeItem(CLOUD_USER_KEY);
    if (window.localStorage.getItem(SESSION_KEY) && !loadAccounts().some((item) => item.id === window.localStorage.getItem(SESSION_KEY))) {
      window.localStorage.removeItem(SESSION_KEY);
    }
    return;
  }
  writeJson(CLOUD_USER_KEY, user);
  window.localStorage.setItem(SESSION_KEY, user.id);
}

export function getCurrentUser(): PublicUser | null {
  const cloud = getCloudUser();
  const id = getSessionUserId();
  if (cloud && (!id || cloud.id === id)) return cloud;
  if (!id) return null;
  const account = loadAccounts().find((item) => item.id === id);
  if (!account) return null;
  return { id: account.id, displayName: account.displayName, username: account.username, isAdmin: Boolean(cloud?.id === account.id && cloud.isAdmin) };
}

export function storageScope() {
  return getSessionUserId() ?? "guest";
}

export async function createAccount(input: { displayName: string; username: string; password: string }) {
  const displayName = input.displayName.trim();
  const username = input.username.trim().toLowerCase();
  const password = input.password;
  if (!displayName || !username || password.length < 6) {
    throw new Error("Enter a display name, email or username, and a password of at least 6 characters.");
  }
  const accounts = loadAccounts();
  if (accounts.some((item) => item.username === username)) {
    throw new Error("That email or username already has an account on this device.");
  }
  const hashed = await hashPassword(password);
  const account: AccountRecord = {
    id: crypto.randomUUID(),
    displayName,
    username,
    salt: hashed.salt,
    hash: hashed.hash,
    createdAt: new Date().toISOString(),
  };
  saveAccounts([...accounts, account]);
  window.localStorage.setItem(SESSION_KEY, account.id);
  emitAuth();
  return { id: account.id, displayName: account.displayName, username: account.username };
}

export async function loginAccount(username: string, password: string) {
  const normalized = username.trim().toLowerCase();
  const account = loadAccounts().find((item) => item.username === normalized);
  if (!account) throw new Error("No account on this device matches that email or username.");
  const hashed = await hashPassword(password, account.salt);
  if (hashed.hash !== account.hash) throw new Error("That password does not match.");
  window.localStorage.setItem(SESSION_KEY, account.id);
  emitAuth();
  return { id: account.id, displayName: account.displayName, username: account.username };
}

export function logoutAccount() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(SESSION_KEY);
  window.localStorage.removeItem(CLOUD_USER_KEY);
  emitAuth();
}

export function findLocalAccount(username: string) {
  const normalized = username.trim().toLowerCase();
  return loadAccounts().find((item) => item.username === normalized) ?? null;
}
