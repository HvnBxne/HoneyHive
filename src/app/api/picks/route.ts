import { NextRequest } from "next/server";
import { clientIdFrom, deletePick, listPicks, savePick, updatePick } from "@/lib/store";
import type { UserPick } from "@/lib/types";

export async function GET(request: NextRequest) {
  const picks = await listPicks(clientIdFrom(request));
  return Response.json({ picks });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as Partial<UserPick>;
  if (!body.league || !body.selection || !body.matchup) {
    return Response.json({ error: "league, matchup, and selection are required" }, { status: 400 });
  }
  const pick: UserPick = {
    id: body.id ?? crypto.randomUUID(),
    createdAt: body.createdAt ?? new Date().toISOString(),
    league: body.league,
    market: body.market ?? "spread",
    matchup: body.matchup,
    playerName: body.playerName,
    selection: body.selection,
    line: body.line ?? null,
    odds: body.odds ?? null,
    units: body.units ?? 1,
    confidence: body.confidence ?? 3,
    notes: body.notes ?? "",
    result: body.result ?? "pending",
    closingLine: body.closingLine ?? null,
    closingOdds: body.closingOdds ?? null,
    source: body.source,
    gameId: body.gameId,
    propStat: body.propStat,
  };
  await savePick(clientIdFrom(request), pick);
  return Response.json({ pick });
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json()) as Partial<UserPick> & { id?: string };
  if (!body.id) return Response.json({ error: "Missing id" }, { status: 400 });
  const pick = await updatePick(clientIdFrom(request), body.id, body);
  return Response.json({ pick });
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return Response.json({ error: "Missing id" }, { status: 400 });
  await deletePick(clientIdFrom(request), id);
  return Response.json({ ok: true });
}
