"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { HitPill } from "@/components/HitPill";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { PlayerStatChart } from "@/components/PlayerStatChart";
import { api } from "@/lib/client";
import { computeHitRates } from "@/lib/hit-rates";
import {
  h2hTabLabel,
  researchStatChoices,
  researchWindowGames,
  type PostedStatLine,
  type ResearchGame,
  type ResearchWindow,
  type SeasonLine,
} from "@/lib/team-research";
import { useLoad } from "@/lib/use-load";
import type { GameLogEntry, LeagueId } from "@/lib/types";

type ResearchPayload = {
  player: {
    id: string;
    name: string;
    position?: string;
    jersey?: string;
    team?: string;
    headshot?: string;
    injury?: string;
  };
  games: ResearchGame[];
  lastSeasonGames?: ResearchGame[];
  postedLines?: PostedStatLine[];
  columns: { key: string; label: string }[];
  thisSeason: SeasonLine | null;
  lastSeason: SeasonLine | null;
  lastSeasonNote?: string | null;
  linesHref?: string | null;
  linesLabel?: string | null;
  error?: string;
};

const WINDOWS: { id: ResearchWindow; label: string }[] = [
  { id: 5, label: "Last 5" },
  { id: 10, label: "Last 10" },
  { id: 20, label: "Last 20" },
  { id: "season", label: "Season" },
  { id: "last", label: "Last Season" },
];

function formatStat(value: number | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || "—";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
}

function asLogEntries(games: ResearchGame[]): GameLogEntry[] {
  return games.map((game) => ({
    eventId: game.eventId,
    date: game.date,
    opponent: game.opponent,
    opponentAbbr: game.opponentAbbr,
    atVs: game.atVs,
    home: game.atVs === "vs",
    result: game.result,
    score: game.score,
    stats: game.stats,
  }));
}

export function PlayerResearchSheet({
  league,
  playerId,
  team,
  opponentAbbr,
  starter,
  onClose,
}: {
  league: LeagueId;
  playerId: string;
  team?: string;
  opponentAbbr?: string | null;
  starter?: boolean;
  onClose: () => void;
}) {
  const [windowSize, setWindowSize] = useState<ResearchWindow>(5);
  const [stat, setStat] = useState<string | null>(null);
  const { data, error, loading } = useLoad(`player-research:${league}:${playerId}:${team ?? ""}`, () =>
    api<ResearchPayload>(
      `/api/player-research?league=${league}&id=${encodeURIComponent(playerId)}${team ? `&team=${encodeURIComponent(team)}` : ""}`,
    ),
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const choices = useMemo(() => {
    const preferred = researchStatChoices(league, data?.player.position);
    const games = [...(data?.games ?? []), ...(data?.lastSeasonGames ?? [])];
    const available = preferred.filter((choice) => games.some((game) => typeof game.stats[choice.key] === "number"));
    return available.length ? available : preferred;
  }, [data, league]);

  const activeStat = stat && choices.some((choice) => choice.key === stat) ? stat : choices[0]?.key ?? "";
  const posted = data?.postedLines?.find((item) => item.stat === activeStat) ?? null;
  const games = useMemo(
    () => researchWindowGames(windowSize, data?.games ?? [], data?.lastSeasonGames ?? [], opponentAbbr),
    [data, opponentAbbr, windowSize],
  );
  const rates = posted ? computeHitRates(asLogEntries(games), activeStat, posted.line, "over", opponentAbbr ?? undefined) : null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Player research"
        className="max-h-[88vh] w-full max-w-lg overflow-auto rounded-t-3xl border border-white/10 bg-surface p-4 shadow-2xl sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-honey">Player Research</div>
          <button type="button" onClick={onClose} className="rounded-full bg-surface-2 px-3 py-1 text-xs font-semibold">
            Close
          </button>
        </div>
        {error ? <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Player research unavailable. {error}</div> : null}
        {loading ? <div className="text-sm text-muted">Loading player stats…</div> : null}
        {data ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <PlayerHeadshot name={data.player.name} league={league} playerId={data.player.id} headshot={data.player.headshot} size={44} />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <div className="truncate text-lg font-semibold">{data.player.name}</div>
                  {starter ? (
                    <span className="shrink-0 rounded-full bg-gold px-2 py-0.5 text-[10px] font-bold uppercase text-bg">Starter</span>
                  ) : null}
                </div>
                <div className="text-sm text-muted">
                  {[data.player.team, data.player.position, data.player.jersey ? `#${data.player.jersey}` : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                <div className="mt-1 text-xs font-semibold text-honey">{data.player.injury || "No injury designation"}</div>
              </div>
            </div>
            {data.linesHref ? (
              <Link href={data.linesHref} className="inline-flex min-h-11 items-center rounded-full bg-gold px-4 text-sm font-semibold text-bg">
                View Lines{data.linesLabel ? ` · ${data.linesLabel}` : ""}
              </Link>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {choices.map((choice) => (
                <button
                  key={choice.key}
                  type="button"
                  onClick={() => setStat(choice.key)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${activeStat === choice.key ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}
                >
                  {choice.label}
                </button>
              ))}
            </div>
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Recent Game Log</h2>
              </div>
              <div className="mb-3 flex flex-wrap gap-1">
                {WINDOWS.map((item) => (
                  <button
                    key={String(item.id)}
                    type="button"
                    onClick={() => setWindowSize(item.id)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${windowSize === item.id ? "bg-gold text-bg" : "bg-surface-2"}`}
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setWindowSize("h2h")}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${windowSize === "h2h" ? "bg-gold text-bg" : "bg-surface-2"}`}
                >
                  {h2hTabLabel(opponentAbbr)}
                </button>
              </div>
              {posted ? (
                <div className="mb-3 flex flex-wrap gap-2">
                  <HitPill label="Last 5" window={rates?.l5} />
                  <HitPill label="Last 10" window={rates?.l10} />
                  <HitPill label="Last 20" window={rates?.l20} />
                  <HitPill label="Season" window={rates?.season} />
                </div>
              ) : null}
              {games.length ? (
                <>
                  <PlayerStatChart games={games} stat={activeStat} line={posted?.line} />
                  <div className="mt-3 space-y-1 text-sm">
                    {games.map((game) => {
                      const value = game.stats[activeStat];
                      const hit = posted && typeof value === "number" ? value > posted.line : null;
                      return (
                        <div key={game.eventId || `${game.date}-${game.opponentAbbr}`} className="flex items-center justify-between border-b border-white/5 py-1.5">
                          <span className="text-muted">
                            {formatDate(game.date)} {game.atVs} {game.opponentAbbr || game.opponent}
                            {game.result ? ` · ${game.result}` : ""}
                          </span>
                          <span className={`tabular-nums font-semibold ${hit == null ? "text-text" : hit ? "text-hit" : "text-miss"}`}>
                            {formatStat(value)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="rounded-2xl bg-surface-2 p-3 text-sm text-muted">
                  {windowSize === "h2h"
                    ? opponentAbbr
                      ? `No recorded games against ${opponentAbbr}.`
                      : "No upcoming opponent is posted."
                    : windowSize === "last"
                      ? "No last-season games are posted for this player."
                      : "No recent games are posted for this player."}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
