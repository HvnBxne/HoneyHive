import { NextRequest } from "next/server";
import { jsonPrivate } from "@/lib/api-response";
import { cacheClear, nowIso } from "@/lib/http";
import { loadSnapshot } from "@/lib/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get("refresh") === "1") cacheClear();
  const snapshot = await loadSnapshot();
  return jsonPrivate({
    updatedAt: nowIso(),
    snapshotUpdatedAt: snapshot?.updatedAt ?? null,
  });
}
