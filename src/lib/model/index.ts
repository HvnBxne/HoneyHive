export { blendedHitProbability, modelHitProbability, projectDistribution } from "./distribution";
export { buildTeamProfile, clearProfileMemo } from "./profile";
export type { TeamProfile } from "./profile";
export { checkEligibility, inferRole } from "./eligibility";
export { compositeScore, workloadFloor } from "./composite";
export { availabilityNote, getLeagueInjuries, injuryBlocksPick, injuryFor } from "./injuries";
export { buildTrackRecord } from "./track-record";
export {
  factorWhy,
  fallbackAllowed,
  leagueAverageAllowed,
  pointsAllowed,
  projectGame,
  scorePropModel,
  scoreTeamValues,
  sharpContextForGame,
  teamAvailability,
} from "./evaluate";
export { availabilityConfidence, keyPlayerUnavailable, teamInjuryFlags } from "./injuries";
export type { OutcomeDistribution } from "./distribution";
export type { Eligibility } from "./eligibility";
export type { InjuryFlag } from "./injuries";
