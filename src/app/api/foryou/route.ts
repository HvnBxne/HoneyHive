import { NextRequest } from "next/server";
import { jsonError, jsonPrivate } from "@/lib/api-response";
import { buildForYou } from "@/lib/foryou";
import type { Favorites } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<Favorites>;
    const favorites: Favorites = {
      sports: Array.isArray(body.sports) ? body.sports : [],
      teams: Array.isArray(body.teams) ? body.teams : [],
      players: Array.isArray(body.players) ? body.players : [],
    };
    const cards = await buildForYou(favorites);
    return jsonPrivate({ cards, fetchedAt: new Date().toISOString() });
  } catch (err) {
    return jsonError({
      error: "For You insights unavailable",
      detail: err instanceof Error ? err.message : String(err),
      cards: [],
    });
  }
}
