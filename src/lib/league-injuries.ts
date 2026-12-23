import { publicEngineUsesStatyx } from "./data-engine";
import { getLeagueRosterInjuries } from "./espn";
import { getLeagueInjuries, type InjuryFlag } from "./model/injuries";
import { getStatyxSlate, mergeStatyxInjuries } from "./statyx";
import type { LeagueId } from "./types";

export async function loadMergedLeagueInjuries(league: LeagueId): Promise<InjuryFlag[]> {
  const [injuries, rosterInjuries, extra] = await Promise.all([
    getLeagueInjuries(league).catch(() => [] as InjuryFlag[]),
    getLeagueRosterInjuries(league).catch(() => [] as InjuryFlag[]),
    publicEngineUsesStatyx() ? getStatyxSlate(league) : Promise.resolve({ injuries: [] as InjuryFlag[] }),
  ]);
  return mergeStatyxInjuries(mergeStatyxInjuries(injuries, rosterInjuries), extra.injuries);
}
