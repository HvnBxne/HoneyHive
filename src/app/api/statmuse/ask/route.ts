import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { parseLeague } from "@/lib/leagues";
import { answerAsk } from "@/lib/search-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const question = (request.nextUrl.searchParams.get("q") ?? request.nextUrl.searchParams.get("input") ?? "").trim();
  if (question.length < 2) return jsonError({ error: "Ask a question with at least 2 characters." }, 400);
  try {
    const answer = await answerAsk(league, question);
    return jsonOk(answer, 300);
  } catch (err) {
    return jsonError({
      error: "Ask unavailable",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
