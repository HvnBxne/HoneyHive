import type { LeagueId } from "./types";
import type { AskAnswer } from "./ask-types";
import { runHoneyHiveSearch } from "./search-engine";

export async function answerFromHoneyHive(league: LeagueId, question: string): Promise<AskAnswer> {
  return runHoneyHiveSearch(league, question);
}
