import type { LeagueId } from "./types";

export type BreakdownFilter = "all" | "divisional" | "stakes";

export type CoachingSide = {
  teamAbbr: string;
  teamName: string;
  staff: string;
  offense: string;
  defense: string;
  notes: string[];
};

export type BreakdownProp = {
  id: string;
  playerName: string;
  playerId?: string;
  headshot?: string;
  teamAbbr?: string;
  teamLogo?: string;
  position?: string;
  market: string;
  marketKey: string;
  line: number | null;
  projection: number | null;
  hitChance: number | null;
  lean: "over" | "under" | null;
  overOdds: number | null;
  underOdds: number | null;
  book: string | null;
};

export type InjuryImpact = {
  teamAbbr: string;
  playerName: string;
  position: string;
  status: string;
  note: string;
  askQuery: string;
};

export type SchemeQuery = {
  label: string;
  query: string;
};

export type GameBreakdown = {
  id: string;
  league: LeagueId;
  startUtc: string;
  statusState: string;
  statusDetail: string;
  matchup: string;
  away: { abbr: string; name: string; logo?: string; record?: string };
  home: { abbr: string; name: string; logo?: string; record?: string };
  divisional: boolean;
  divisionLabel: string | null;
  stakes: boolean;
  stakesLabel: string | null;
  narrative: string;
  howItCouldGo: string;
  market: {
    spreadHome: number | null;
    total: number | null;
    label: string;
  };
  projection: {
    awayScore: number | null;
    homeScore: number | null;
    spreadHome: number | null;
    total: number | null;
    winProbHome: number | null;
    winProbAway: number | null;
    explanation: string;
    marketWeight?: number;
    seasonalWeight?: number;
    fallback?: string | null;
  };
  insights?: {
    awayScore: number | null;
    homeScore: number | null;
  } | null;
  comparison?: {
    marginA: number;
    marginB: number;
    disagreement: number;
    totalDiff: number;
    oppositeWinner: boolean;
    tie: boolean;
  } | null;
  coaching: {
    away: CoachingSide;
    home: CoachingSide;
  };
  injuries: InjuryImpact[];
  injurySummary: string;
  schemeQueries: SchemeQuery[];
  props: BreakdownProp[];
  context?: {
    modelName: string;
    modelVersion: string;
    eventId: string;
    book: string;
    dataCutoff: string;
    fingerprint: string;
  };
};

export type BreakdownsPayload = {
  updatedAt: string;
  games: GameBreakdown[];
};
