import { jsonPrivate } from "@/lib/api-response";
import { sessionCookieHeader } from "@/lib/account-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const response = jsonPrivate({ ok: true });
  response.headers.set("Set-Cookie", sessionCookieHeader(request, null));
  return response;
}
