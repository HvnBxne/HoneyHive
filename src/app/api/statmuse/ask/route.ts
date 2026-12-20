import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { answerFromHoneyHive } from "@/lib/ask-fallback";
import { parseLeague } from "@/lib/leagues";
import { askStatMuse } from "@/lib/statmuse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const question = (request.nextUrl.searchParams.get("q") ?? request.nextUrl.searchParams.get("input") ?? "").trim();
  if (question.length < 2) return jsonError({ error: "Ask a question with at least 2 characters." }, 400);
  try {
    const statmuse = await askStatMuse(league, question);
    if (statmuse) return jsonOk(statmuse, 600);
    const fallback = await answerFromHoneyHive(league, question);
    return jsonOk(fallback, 300);
  } catch (err) {
    return jsonError({
      error: "Ask unavailable",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
