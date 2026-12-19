import { NextRequest } from "next/server";
import { jsonPrivate } from "@/lib/api-response";
import { gradePicks } from "@/lib/grade";
import type { UserPick } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { picks?: UserPick[] };
    const picks = Array.isArray(body.picks) ? body.picks : [];
    if (!picks.length) {
      return jsonPrivate({ picks: [], checkedAt: new Date().toISOString() });
    }
    const graded = await gradePicks(picks.slice(0, 40));
    return jsonPrivate({ picks: graded, checkedAt: new Date().toISOString() });
  } catch (err) {
    return jsonPrivate(
      {
        error: "Could not grade picks",
        detail: err instanceof Error ? err.message : String(err),
        picks: [],
      },
      502,
    );
  }
}
