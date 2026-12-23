import { timingSafeEqual } from "crypto";
import { resolveAdminSession } from "./admin-auth";

function cronSecret() {
  return process.env.CRON_SECRET?.trim() ?? "";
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

export function cronSecretConfigured() {
  return Boolean(cronSecret());
}

export function requestHasCronSecret(request: Request) {
  const expected = cronSecret();
  if (!expected) return false;
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const alt = request.headers.get("x-cron-secret")?.trim() ?? "";
  const provided = bearer || alt;
  return Boolean(provided) && safeEqual(provided, expected);
}

export async function resolveAuditActor(request: Request) {
  if (requestHasCronSecret(request)) return { ok: true as const, kind: "cron" as const };
  const admin = await resolveAdminSession(request);
  if (!admin.session) return { ok: false as const, status: 401 as const, error: "Sign in as the owner to view projection snapshots." };
  if (!admin.isAdmin) return { ok: false as const, status: 403 as const, error: "This account cannot open the owner panel." };
  return { ok: true as const, kind: "owner" as const };
}
