import { getLeagueRosterInjuries } from "./espn";
import { getLeagueInjuries, type InjuryFlag } from "./model/injuries";
import { getStatyxSlate, mergeStatyxInjuries } from "./statyx";
import type { LeagueId } from "./types";

export async function loadMergedLeagueInjuries(league: LeagueId): Promise<InjuryFlag[]> {
  const [injuries, rosterInjuries, statyx] = await Promise.all([
    getLeagueInjuries(league).catch(() => [] as InjuryFlag[]),
    getLeagueRosterInjuries(league).catch(() => [] as InjuryFlag[]),
    getStatyxSlate(league),
  ]);
  return mergeStatyxInjuries(mergeStatyxInjuries(injuries, rosterInjuries), statyx.injuries);
}
