import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { cloudStoreEnabled, redisRestToken } from "./account-store";

const scrypt = promisify(scryptCb);
const COOKIE = "hh_session";
const SESSION_DAYS = 30;

export type SessionPayload = {
  uid: string;
  exp: number;
  isAdmin?: boolean;
  adminUser?: string;
};

export function publicUser(user: { id: string; displayName: string; username: string; isAdmin?: boolean }) {
  return { id: user.id, displayName: user.displayName, username: user.username, isAdmin: Boolean(user.isAdmin) };
}

export async function hashAccountPassword(password: string, salt = randomBytes(16).toString("hex")) {
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return { salt, hash: derived.toString("hex") };
}

export async function passwordMatches(password: string, salt: string, hash: string) {
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hash, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

function authSecret() {
  const explicit = process.env.AUTH_SECRET?.trim();
  if (explicit) return explicit;
  const token = redisRestToken();
  if (!token) return null;
  return createHash("sha256").update(`honeyhive:${token}`).digest("hex");
}

export function cloudAuthReady() {
  return cloudStoreEnabled() && Boolean(authSecret());
}

function sign(payload: string, secret: string) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function sessionSigningReady() {
  return Boolean(authSecret());
}

export function createSessionToken(userId: string, admin?: { isAdmin?: boolean; adminUser?: string }) {
  const secret = authSecret();
  if (!secret) throw new Error("Cloud sign-in is not configured.");
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      exp: Date.now() + SESSION_DAYS * 86_400_000,
      ...(admin?.isAdmin ? { isAdmin: true, adminUser: admin.adminUser } : {}),
    } satisfies SessionPayload),
  ).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function readSessionToken(token: string | undefined | null): SessionPayload | null {
  const secret = authSecret();
  if (!secret || !token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = sign(payload, secret);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readSessionCookie(request: Request) {
  const header = request.headers.get("cookie") ?? "";
  const match = header.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
  return match ? decodeURIComponent(match.slice(COOKIE.length + 1)) : null;
}

function cookieSecure(request: Request) {
  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0]?.trim() === "https";
  return new URL(request.url).protocol === "https:";
}

export function sessionCookieHeader(request: Request, token: string | null) {
  const secure = cookieSecure(request) ? "; Secure" : "";
  if (!token) return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}

export function validateSignup(input: { displayName?: string; username?: string; password?: string }) {
  const displayName = String(input.displayName ?? "").trim();
  const username = String(input.username ?? "").trim().toLowerCase();
  const password = String(input.password ?? "");
  if (!displayName || displayName.length > 60) throw new Error("Enter a display name.");
  if (!username || username.length > 80) throw new Error("Enter an email or username.");
  if (password.length < 6 || password.length > 120) throw new Error("Use a password of at least 6 characters.");
  return { displayName, username, password };
}

export function validateLogin(input: { username?: string; password?: string }) {
  const username = String(input.username ?? "").trim().toLowerCase();
  const password = String(input.password ?? "");
  if (!username || !password) throw new Error("Enter your email or username and password.");
  return { username, password };
}
