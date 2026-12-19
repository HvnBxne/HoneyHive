import { NextRequest } from "next/server";
import { jsonPrivate } from "@/lib/api-response";
import { clientIdFrom, deletePick, listPicks, savePick, updatePick } from "@/lib/store";
import type { UserPick } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const picks = await listPicks(clientIdFrom(request));
    return jsonPrivate({ picks });
  } catch {
    return jsonPrivate({ picks: [] });
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as Partial<UserPick>;
  if (!body.league || !body.selection || !body.matchup) {
    return jsonPrivate({ error: "league, matchup, and selection are required" }, 400);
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
    status: body.status ?? body.result ?? "pending",
    sportsbook: body.sportsbook,
    stake: body.stake,
    legs: body.legs,
    slipKey: body.slipKey,
    autoSaved: body.autoSaved,
    gradedAt: body.gradedAt,
  };
  try {
    await savePick(clientIdFrom(request), pick);
  } catch {
    // Keep the response successful even if ephemeral disk is unavailable.
  }
  return jsonPrivate({ pick });
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json()) as Partial<UserPick> & { id?: string };
  if (!body.id) return jsonPrivate({ error: "Missing id" }, 400);
  try {
    const pick = await updatePick(clientIdFrom(request), body.id, body);
    return jsonPrivate({ pick });
  } catch {
    return jsonPrivate({ pick: { ...body, id: body.id } });
  }
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return jsonPrivate({ error: "Missing id" }, 400);
  try {
    await deletePick(clientIdFrom(request), id);
  } catch {
    // Ignore read-only filesystem errors; the client already removed the pick.
  }
  return jsonPrivate({ ok: true });
}
