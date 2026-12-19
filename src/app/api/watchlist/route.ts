import { NextRequest } from "next/server";
import { jsonPrivate } from "@/lib/api-response";
import { clientIdFrom, deleteWatch, listWatchlist, saveWatch } from "@/lib/store";
import type { WatchItem } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    return jsonPrivate({ watchlist: await listWatchlist(clientIdFrom(request)) });
  } catch {
    return jsonPrivate({ watchlist: [] });
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as Partial<WatchItem>;
  if (!body.title || !body.href || !body.league) {
    return jsonPrivate({ error: "league, title, and href are required" }, 400);
  }
  const item: WatchItem = {
    id: body.id ?? crypto.randomUUID(),
    createdAt: body.createdAt ?? new Date().toISOString(),
    league: body.league,
    kind: body.kind ?? "game",
    title: body.title,
    href: body.href,
    notes: body.notes ?? "",
  };
  try {
    await saveWatch(clientIdFrom(request), item);
  } catch {
    // Keep the response successful even if ephemeral disk is unavailable.
  }
  return jsonPrivate({ item });
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return jsonPrivate({ error: "Missing id" }, 400);
  try {
    await deleteWatch(clientIdFrom(request), id);
  } catch {
    // Ignore read-only filesystem errors; the client already removed the item.
  }
  return jsonPrivate({ ok: true });
}
