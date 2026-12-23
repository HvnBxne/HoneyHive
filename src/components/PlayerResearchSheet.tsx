"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { api } from "@/lib/client";
import type { SeasonLine } from "@/lib/team-research";
import { useLoad } from "@/lib/use-load";
import type { LeagueId } from "@/lib/types";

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
  games: {
    eventId: string;
    date: string;
    opponent: string;
    opponentAbbr: string;
    atVs: string;
    result?: string;
    score?: string;
    stats: Record<string, number>;
  }[];
  columns: { key: string; label: string }[];
  thisSeason: SeasonLine | null;
  lastSeason: SeasonLine | null;
  lastSeasonNote?: string | null;
  linesHref?: string | null;
  linesLabel?: string | null;
  error?: string;
};

function formatStat(value: number | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || "—";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
}

function SeasonCard({ title, line, empty }: { title: string; line: SeasonLine | null; empty?: string | null }) {
  return (
    <div className="rounded-2xl bg-surface-2 p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-honey">{title}</div>
      {line ? (
        <>
          <div className="mt-1 text-sm font-semibold">{line.label}</div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {line.stats.map((stat) => (
              <div key={`${line.year}-${stat.label}`}>
                <div className="text-[10px] uppercase tracking-wide text-muted">{stat.label}</div>
                <div className="text-sm font-semibold tabular-nums">{stat.value}</div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted">{empty || "Season stats are not posted yet."}</p>
      )}
    </div>
  );
}

export function PlayerResearchSheet({
  league,
  playerId,
  team,
  onClose,
}: {
  league: LeagueId;
  playerId: string;
  team?: string;
  onClose: () => void;
}) {
  const [windowSize, setWindowSize] = useState<5 | 10 | "all">(5);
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

  const games = useMemo(() => {
    const rows = data?.games ?? [];
    return windowSize === "all" ? rows : rows.slice(0, windowSize);
  }, [data, windowSize]);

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
                <div className="truncate text-lg font-semibold">{data.player.name}</div>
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
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Recent Game Log</h2>
                <div className="flex gap-1">
                  {([5, 10, "all"] as const).map((item) => (
                    <button
                      key={String(item)}
                      type="button"
                      onClick={() => setWindowSize(item)}
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${windowSize === item ? "bg-gold text-bg" : "bg-surface-2"}`}
                    >
                      {item === "all" ? "All" : `Last ${item}`}
                    </button>
                  ))}
                </div>
              </div>
              {games.length ? (
                <div className="overflow-x-auto rounded-2xl border border-white/10">
                  <table className="min-w-full text-left text-xs">
                    <thead className="bg-surface-2 text-[10px] uppercase tracking-wide text-muted">
                      <tr>
                        <th className="px-2 py-2 font-medium">Date</th>
                        <th className="px-2 py-2 font-medium">Opp</th>
                        {data.columns.map((column) => (
                          <th key={column.key} className="px-2 py-2 font-medium tabular-nums">
                            {column.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {games.map((game) => (
                        <tr key={game.eventId || `${game.date}-${game.opponentAbbr}`} className="border-t border-white/5">
                          <td className="whitespace-nowrap px-2 py-2">{formatDate(game.date)}</td>
                          <td className="whitespace-nowrap px-2 py-2">
                            {game.atVs} {game.opponentAbbr || game.opponent}
                            {game.result ? ` · ${game.result}` : ""}
                          </td>
                          {data.columns.map((column) => (
                            <td key={column.key} className="px-2 py-2 tabular-nums">
                              {formatStat(game.stats[column.key])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-2xl bg-surface-2 p-3 text-sm text-muted">No recent games are posted for this player.</div>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <SeasonCard title="This Season" line={data.thisSeason} />
              <SeasonCard title="Last Season" line={data.lastSeason} empty={data.lastSeasonNote} />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
