"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { buildGameLegs, GameSlateCard } from "@/components/GameSlateCard";
import { LivePicksLink } from "@/components/LivePicksLink";
import { MissingBookNote } from "@/components/SportsbookFilter";
import { TermLabel } from "@/components/InfoTip";
import { api } from "@/lib/client";
import { useLoad } from "@/lib/use-load";
import { bookDisplayName, bookQuery, PREFERRED_BOOKS, savePreferredBook } from "@/lib/sportsbooks";
import { noteSport } from "@/lib/traffic-client";
import { usePreferredBook } from "@/lib/use-preferred-book";
import type { Game, GameOverviewPayload, HitRates, LivePicksPayload, PropModelView, PropRow, SplitGame, SplitSignal } from "@/lib/types";

type GameRow = Game & { split?: SplitGame | null; signals?: SplitSignal[] };
type PropHitRow = PropRow & { hitRates?: HitRates | null; model?: PropModelView | null };

function GamesInner() {
  const params = useSearchParams();
  const [league, setLeague] = useState(params.get("league") || "nfl");
  const [q, setQ] = useState(params.get("q") || "");
  const book = usePreferredBook();
  const [expandedId, setExpandedId] = useState<string | null>(null);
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

  const expandedGame = filtered.find((game) => game.id === expandedId) ?? null;
  const overview = useLoad(expandedGame ? `games-overview:${league}:${book}` : "games-overview:skip", () =>
    expandedGame ? api<GameOverviewPayload>(`/api/game-overview?league=${league}${bookQuery(book)}`) : Promise.resolve(null),
  );
  const propsLoad = useLoad(
    expandedGame && expandedGame.statusState !== "post" ? `games-props:${league}:${expandedGame.id}:${book}` : "games-props:skip",
    () =>
      expandedGame && expandedGame.statusState !== "post"
        ? api<{ rows: PropHitRow[] }>(`/api/props?league=${league}&market=all&eventId=${encodeURIComponent(expandedGame.id)}${bookQuery(book)}`)
        : Promise.resolve(null),
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold tracking-tight">Games</h1>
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
      <BetSlipHint />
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
        {filtered.map((game) => {
          const expanded = expandedId === game.id;
          const livePicks =
            liveBoard.data?.games.find((card) => card.game.id === game.id)?.picks ??
            (liveBoard.data?.picks ?? []).filter((pick) => pick.eventId === game.id);
          const legs = expanded
            ? buildGameLegs({
                game,
                props: propsLoad.data?.rows ?? [],
                overviewPicks: overview.data?.games.flatMap((card) => card.picks) ?? [],
                livePicks,
                liveCard: liveBoard.data?.games.find((card) => card.game.id === game.id) ?? null,
              })
            : [];
          return (
            <GameSlateCard
              key={game.id}
              game={game}
              expanded={expanded}
              onToggle={() => setExpandedId(expanded ? null : game.id)}
              legs={legs}
              livePicks={livePicks}
              legsLoading={expanded && (overview.loading || (game.statusState !== "post" && propsLoad.loading) || (game.statusState === "in" && liveBoard.loading))}
            />
          );
        })}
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
