"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { LineSourceBadge, SignalBadgeTip } from "@/components/Badges";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { FavoriteTeamStar } from "@/components/FavoriteStar";
import { GameMarketStrip } from "@/components/GameParlayButtons";
import { LineSummary } from "@/components/LineSummary";
import { LiveBadge } from "@/components/LiveBadge";
import { TeamScoreboard } from "@/components/TeamScoreboard";
import { LiveGamePickActions } from "@/components/LivePicksPanel";
import { LivePicksLink } from "@/components/LivePicksLink";
import { DeepStatSearch } from "@/components/DeepStatSearch";
import { MissingBookNote } from "@/components/SportsbookFilter";
import { TermLabel } from "@/components/InfoTip";
import { SplitPanel } from "@/components/SplitPanel";
import { api, formatWhen } from "@/lib/client";
import { uniqueSignals } from "@/lib/signal-utils";
import { useLoad } from "@/lib/use-load";
import { bookDisplayName, bookQuery, PREFERRED_BOOKS, savePreferredBook } from "@/lib/sportsbooks";
import { noteSport } from "@/lib/traffic-client";
import { usePreferredBook } from "@/lib/use-preferred-book";
import type { Game, LivePicksPayload, SplitGame, SplitSignal } from "@/lib/types";

type GameRow = Game & { split?: SplitGame | null; signals?: SplitSignal[] };

function GamesInner() {
  const params = useSearchParams();
  const [league, setLeague] = useState(params.get("league") || "nfl");
  const [q, setQ] = useState(params.get("q") || "");
  const book = usePreferredBook();
  useEffect(() => {
    noteSport(league);
  }, [league]);
  const { data, error, loading } = useLoad(`scoreboard:${league}:${book}`, () =>
    api<{
      games: GameRow[];
      researchGames?: Game[];
      offseason: boolean;
    }>(`/api/scoreboard?league=${league}${bookQuery(book)}`),
  );
  const offseason = data?.offseason ?? false;
  const hasLive = (data?.games ?? []).some((game) => game.statusState === "in");
  const liveBoard = useLoad(hasLive ? `games-live:${league}` : "games-live:skip", () =>
    hasLive ? api<LivePicksPayload>(`/api/live-picks?league=${league}`) : Promise.resolve(null),
  );

  const filtered = useMemo(() => {
    const games = data?.games ?? [];
    const research = data?.researchGames ?? [];
    const needle = q.trim().toLowerCase();
    const list: GameRow[] = offseason && league === "mlb" ? research : games;
    if (!needle) return list;
    return list.filter((g) =>
      [g.name, g.shortName, g.headline, g.home.name, g.away.name, g.home.abbr, g.away.abbr, g.home.shortName, g.away.shortName]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [data, q, offseason, league]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Games</h1>
        <p className="mt-1 text-sm text-muted">Live scoreboards, posted lines, and public betting splits. Star a team to add it to your favorites.</p>
        <p className="mt-2 text-xs text-muted">
          <TermLabel term="spread" compact /> · <TermLabel term="total" compact /> · <TermLabel term="moneyline" compact />
        </p>
        <div className="mt-3">
          <LivePicksLink />
        </div>
      </div>
      <FiltersMenu
        summary={["Filters", league.toUpperCase(), book !== "all" ? bookDisplayName(book) : null, q.trim() || null].filter(Boolean).join(" · ")}
        activeCount={Number(league !== "nfl") + Number(book !== "all") + Number(Boolean(q.trim()))}
        sections={[
          {
            id: "league",
            label: "League",
            value: league,
            options: LEAGUE_OPTIONS,
            onChange: (id) => {
              setLeague(id);
              noteSport(id);
            },
          },
          {
            id: "sportsbook",
            label: "Sportsbook",
            value: book,
            options: PREFERRED_BOOKS.map((item) => ({ id: item.id, label: item.name })),
            onChange: (id) => savePreferredBook(id as typeof book),
          },
        ]}
        search={{ value: q, onChange: setQ, placeholder: "Filter by team, matchup, bowl…" }}
        onReset={() => {
          setLeague("nfl");
          setQ("");
          savePreferredBook("all");
          noteSport("nfl");
        }}
      />
      {offseason && league === "mlb" && (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          MLB is in the offseason. Live odds and splits are paused. Below is the most recent completed slate so you can still research teams and results. Player game logs remain available from Props search.
        </div>
      )}
      {loading && <div className="text-sm text-muted">Loading games…</div>}
      {book !== "all" && !loading && !!filtered.length && !filtered.some((game) => game.odds) && (
        <MissingBookNote bookName={bookDisplayName(book)} noun="games" onShowAll={() => savePreferredBook("all")} />
      )}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Live data unavailable. {error}</div>}
      <div className="grid gap-3">
        {filtered.map((game) => (
          <div key={game.id} className={`rounded-2xl border bg-surface p-4 ${game.statusState === "in" ? "border-miss/40" : "border-white/5"}`}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/games/${game.league}/${game.id}`} className="whitespace-nowrap text-lg font-semibold hover:text-gold">
                    {game.away.abbr} @ {game.home.abbr}
                  </Link>
                  {game.statusState === "in" && <LiveBadge />}
                </div>
                <div className="mt-1 text-xs text-muted">
                  {game.headline ? `${game.headline} · ` : ""}
                  {game.statusDetail || formatWhen(game.startUtc)}
                </div>
                {game.statusState === "in" && game.situation && <div className="mt-1 text-xs text-honey">{game.situation}</div>}
              </div>
              <LineSourceBadge label={game.odds?.lineLabel ?? game.odds?.provider ?? game.provenance.source} />
            </div>
            <TeamScoreboard game={game} />
            <LineSummary game={game} />
            <div className="mt-2 flex flex-wrap gap-2">
              <FavoriteTeamStar team={{ league: game.league, id: game.away.id, name: game.away.name, abbr: game.away.abbr }} />
              <FavoriteTeamStar team={{ league: game.league, id: game.home.id, name: game.home.name, abbr: game.home.abbr }} />
            </div>
            <GameMarketStrip game={game} />
            {game.statusState === "in" && (
              <LiveGamePickActions
                picks={(liveBoard.data?.picks ?? []).filter((pick) => pick.eventId === game.id)}
                loading={liveBoard.loading}
              />
            )}
            <div className="mt-2">
              <DeepStatSearch league={game.league} query={`${game.away.shortName || game.away.abbr} vs ${game.home.shortName || game.home.abbr}`} label="Ask HoneyHive" />
            </div>
            {!!game.signals?.length && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {uniqueSignals(game.signals).map((s) => (
                  <SignalBadgeTip key={`${s.type}-${s.market}`} signal={s} />
                ))}
              </div>
            )}
            {"split" in game && game.split && (
              <div className="mt-3">
                <SplitPanel split={game.split} signals={game.signals} compact />
              </div>
            )}
          </div>
        ))}
      </div>
      {!loading && !filtered.length && <div className="rounded-2xl bg-surface p-6 text-sm text-muted">No games match this filter. Try another team or league.</div>}
    </div>
  );
}

export default function GamesPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading games…</div>}>
      <GamesInner />
    </Suspense>
  );
}
