import type { LeagueId, Provenance, SearchHit } from "./types";

export type AskColumn = { key: string; label: string };

export type AskRow = {
  id: string;
  label: string;
  sublabel?: string;
  logo?: string;
  headshot?: string;
  playerId?: string;
  kind?: "player" | "team" | "game";
  opponentLogo?: string;
  href?: string;
  cells: Record<string, string>;
};

export type AskAnswer = {
  league: LeagueId;
  question: string;
  source: "statmuse" | "honeyhive";
  provenance: Provenance;
  answer: string;
  emblem?: { name: string; logo?: string; color?: string; image?: string };
  columns: AskColumn[];
  rows: AskRow[];
  average?: Record<string, string>;
  total?: Record<string, string>;
  callout?: string;
  hits: SearchHit[];
};
