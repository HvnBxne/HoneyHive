import { NextRequest } from "next/server";
import { clientIdFrom, deleteWatch, listWatchlist, saveWatch } from "@/lib/store";
import type { WatchItem } from "@/lib/types";

export async function GET(request: NextRequest) {
  return Response.json({ watchlist: await listWatchlist(clientIdFrom(request)) });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as Partial<WatchItem>;
  if (!body.title || !body.href || !body.league) {
    return Response.json({ error: "league, title, and href are required" }, { status: 400 });
  }
  const item: WatchItem = {
    id: body.id ?? crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    league: body.league,
    kind: body.kind ?? "game",
    title: body.title,
    href: body.href,
    notes: body.notes ?? "",
  };
  await saveWatch(clientIdFrom(request), item);
  return Response.json({ item });
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return Response.json({ error: "Missing id" }, { status: 400 });
  await deleteWatch(clientIdFrom(request), id);
  return Response.json({ ok: true });
}
