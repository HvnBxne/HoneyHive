import { timingSafeEqual } from "crypto";
import { readSessionCookie, readSessionToken, type SessionPayload } from "./account-auth";
import { getStoredUserById, normalizeAccountId } from "./account-store";

function adminPassword() {
  return process.env.ADMIN_PASSWORD?.trim() ?? "";
}

export function adminUsername() {
  const configured = process.env.ADMIN_USERNAME?.trim().toLowerCase();
  if (configured) return configured;
  return adminPassword() ? "owner" : "";
}

export function adminAllowlist() {
  return (process.env.ADMIN_USERNAMES ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function adminConfigured() {
  return Boolean(adminPassword()) || adminAllowlist().length > 0;
}

export function ownerLoginConfigured() {
  return Boolean(adminPassword());
}

function safeEqual(left: string, right: string) {
  const leftBuf = Buffer.from(left);
  const rightBuf = Buffer.from(right);
  if (leftBuf.length !== rightBuf.length) {
    timingSafeEqual(leftBuf, leftBuf);
    return false;
  }
  return timingSafeEqual(leftBuf, rightBuf);
}

export function ownerCredentialsMatch(username: string, password: string) {
  if (!ownerLoginConfigured()) return false;
  const expectedUser = adminUsername();
  const userOk = safeEqual(normalizeAccountId(username), expectedUser);
  const passOk = safeEqual(password, adminPassword());
  return userOk && passOk;
}

export function usernameIsAllowlisted(username: string) {
  const needle = normalizeAccountId(username);
  return adminAllowlist().some((item) => safeEqual(item, needle) || item === needle);
}

export async function resolveAdminSession(request: Request): Promise<{
  session: SessionPayload | null;
  isAdmin: boolean;
  username: string | null;
}> {
  const session = readSessionToken(readSessionCookie(request));
  if (!session) return { session: null, isAdmin: false, username: null };
  if (session.isAdmin) {
    return { session, isAdmin: true, username: session.adminUser ?? adminUsername() ?? "owner" };
  }
  const user = await getStoredUserById(session.uid).catch(() => null);
  if (!user) return { session, isAdmin: false, username: null };
  return { session, isAdmin: usernameIsAllowlisted(user.username), username: user.username };
}
