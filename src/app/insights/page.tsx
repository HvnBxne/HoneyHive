"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { CollapsedPickCard } from "@/components/CollapsedPickCard";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { GameOverviewSection, InsightRankSections } from "@/components/GameOverview";
import { ResearchModules } from "@/components/ResearchModules";
import { TermLabel } from "@/components/InfoTip";
import { LivePicksLink } from "@/components/LivePicksLink";
import { MissingBookNote } from "@/components/SportsbookFilter";
import { useAuth } from "@/components/AuthProvider";
import { api, formatWhen } from "@/lib/client";
import { hasFavorites } from "@/lib/favorites";
import { gameForMatchup } from "@/lib/game-lock";
import { normalizeName } from "@/lib/http";
import type { ParlayLeg } from "@/lib/parlay";
import { rankInsightPicks } from "@/lib/insight-ranks";
import { eventIdFromHref } from "@/lib/pick-legs";
import { useLoad } from "@/lib/use-load";
import { bookDisplayName, bookQuery, PREFERRED_BOOKS, savePreferredBook } from "@/lib/sportsbooks";
import { noteSport } from "@/lib/traffic-client";
import { usePreferredBook } from "@/lib/use-preferred-book";
import type { Favorites, Game, GameOverviewCard, GameOverviewPayload, InsightCard, OverviewPick } from "@/lib/types";

export default function InsightsPage() {
  const { user, favorites, openAuth } = useAuth();
  const [modeOverride, setModeOverride] = useState<"for-you" | "all" | null>(null);
  const [league, setLeague] = useState("nfl");
  const book = usePreferredBook();
  useEffect(() => {
    noteSport(league);
  }, [league]);
  const personalized = user != null && hasFavorites(favorites);
  const mode = modeOverride ?? (personalized ? "for-you" : "all");

  const allLoad = useLoad(`insights:${league}`, () => api<{ cards: InsightCard[] }>(`/api/insights?league=${league}`));
  const forYouLoad = useLoad(
    `foryou:${user?.id ?? "guest"}:${JSON.stringify(favorites)}:${mode}`,
    async () => {
      if (mode !== "for-you" || !user || !hasFavorites(favorites)) return { cards: [] as InsightCard[] };
      const res = await fetch("/api/foryou", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(favorites),
        cache: "no-store",
      });
      const data = (await res.json()) as { cards?: InsightCard[]; error?: string };
      if (!res.ok) throw new Error(data.error || "For You insights unavailable");
      return { cards: data.cards ?? [] };
    },
  );
  const cards = mode === "for-you" ? (forYouLoad.data?.cards ?? []) : (allLoad.data?.cards ?? []);
  const loading = mode === "for-you" ? forYouLoad.loading : allLoad.loading;
  const error = mode === "for-you" ? forYouLoad.error : allLoad.error;
  const overview = useLoad(`game-overview:all:${book}`, () => api<GameOverviewPayload>(`/api/game-overview?league=all${bookQuery(book)}`));
  const games = useMemo(() => (overview.data?.games ?? []).map((card) => card.game), [overview.data]);
  const overviewCards = useMemo(() => {
    const all = overview.data?.games ?? [];
    if (mode === "for-you") {
      if (!user || !hasFavorites(favorites)) return [] as GameOverviewCard[];
      return all.filter((card) => overviewMatchesFavorites(card, favorites));
    }
    return all.filter((card) => card.game.league === league);
  }, [overview.data, mode, league, user, favorites]);
  const overviewReserve = useMemo(() => {
    const reserve = overview.data?.reserve ?? [];
    const ids = new Set(overviewCards.map((card) => card.game.id));
    return reserve.filter((pick) => ids.has(pick.eventId)).slice(0, 5);
  }, [overview.data, overviewCards]);
  const overviewPicks = useMemo(() => {
    const cardsForMode = overview.data?.games ?? [];
    return [...cardsForMode.flatMap((card) => card.picks), ...(overview.data?.reserve ?? [])];
  }, [overview.data]);
  const visibleEventIds = useMemo(() => new Set(overviewCards.map((card) => card.game.id)), [overviewCards]);
  const rankedPicks = useMemo(() => {
    const pool = (overview.data?.rankPool ?? overview.data?.spotlight ?? []).filter((pick) => visibleEventIds.has(pick.eventId));
    return rankInsightPicks(pool);
  }, [overview.data, visibleEventIds]);
  const spotlight = rankedPicks.spotlight;
  const valuePlays = rankedPicks.valuePlays;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Picks & Insights</h1>
        <p className="mt-1 text-sm text-muted">
          Plain-English research cards for this week&apos;s upcoming games, using live lines, public betting splits, projections, and player hit rates. No wagering.
        </p>
        <p className="mt-2 text-xs text-muted">
          <TermLabel term="bigMoney" compact /> · <TermLabel term="lineAgainstCrowd" compact /> · <TermLabel term="hitRate" compact />
        </p>
        <div className="mt-3">
          <LivePicksLink />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setModeOverride("for-you")}
          className={`rounded-full px-4 py-2 text-sm font-semibold ${mode === "for-you" ? "bg-gold text-bg" : "bg-surface-2 text-text"}`}
        >
          For You
        </button>
        <button
          type="button"
          onClick={() => setModeOverride("all")}
          className={`rounded-full px-4 py-2 text-sm font-semibold ${mode === "all" ? "bg-gold text-bg" : "bg-surface-2 text-text"}`}
        >
          All Insights
        </button>
      </div>
      <FiltersMenu
        summary={["Filters", mode === "all" ? league.toUpperCase() : null, book !== "all" ? bookDisplayName(book) : null]
          .filter(Boolean)
          .join(" · ")}
        activeCount={Number(mode === "all" && league !== "nfl") + Number(book !== "all")}
        sections={[
          ...(mode === "all"
            ? [
                {
                  id: "league",
                  label: "League",
                  value: league,
                  options: LEAGUE_OPTIONS,
                  onChange: (id: string) => {
                    setLeague(id);
                    noteSport(id);
                  },
                },
              ]
            : []),
          {
            id: "sportsbook",
            label: "Sportsbook",
            value: book,
            options: PREFERRED_BOOKS.map((item) => ({ id: item.id, label: item.name })),
            onChange: (id) => savePreferredBook(id as typeof book),
          },
        ]}
        onReset={() => {
          setModeOverride(null);
          setLeague("nfl");
          savePreferredBook("all");
          noteSport("nfl");
        }}
      />
      <BetSlipHint />
      {mode === "for-you" && !user && (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          Sign in to see insights for your favorite teams and players.
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => openAuth("signup")} className="rounded-full bg-gold px-4 py-2 text-sm font-semibold text-bg">
              Create Account
            </button>
            <button type="button" onClick={() => openAuth("login")} className="rounded-full bg-surface px-4 py-2 text-sm font-semibold">
              Sign In
            </button>
          </div>
        </div>
      )}
      {mode === "for-you" && user && !hasFavorites(favorites) && (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          Pick your favorite teams and players so HoneyHive can build a feed just for you.
          <div className="mt-3">
            <Link href="/account" className="inline-flex rounded-full bg-gold px-4 py-2 text-sm font-semibold text-bg">
              Choose favorites
            </Link>
          </div>
        </div>
      )}
      <div className="md:hidden">
        <ResearchModules league={league} hideHighlights />
      </div>
      {(mode === "all" || (user && hasFavorites(favorites))) && (
        <>
          <InsightRankSections
            spotlight={spotlight}
            valuePlays={valuePlays}
            games={overviewCards.map((card) => card.game)}
            loading={overview.loading}
          />
          {book !== "all" && !overview.loading && !overviewCards.some((card) => card.picks.length) && (
            <MissingBookNote bookName={bookDisplayName(book)} noun="Game Overview picks" onShowAll={() => savePreferredBook("all")} />
          )}
          <GameOverviewSection
            cards={overviewCards}
            reserve={overviewReserve}
            loading={overview.loading}
            error={overview.error}
          />
        </>
      )}
      {loading && <div className="text-sm text-muted">Loading live research…</div>}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</div>}
      <div className="grid gap-3 md:grid-cols-2">
        {cards.map((card) => {
          const view = insightCardView(card, games, overviewPicks);
          return (
            <CollapsedPickCard
              key={`${card.id}-${card.reason ?? ""}`}
              league={card.league}
              playerName={view.playerName}
              playerId={view.playerId}
              headshot={view.headshot}
              matchup={view.matchup}
              timeLabel={view.timeLabel}
              pickTitle={view.pickTitle}
              hitPct={view.hitPct}
              hitLabel={view.hitLabel}
              modelHitPct={view.modelHitPct}
              score={view.score}
              leg={view.leg}
              lockedGame={view.game}
              why={view.why}
              projection={view.projection}
              availability={view.availability}
              provenance={view.provenance}
              askQuery={view.askQuery}
              href={card.href}
              eyebrow={[card.league.toUpperCase(), card.reason].filter(Boolean).join(" · ")}
            />
          );
        })}
      </div>
      {!loading && mode === "all" && !cards.length && !error && (
        <div className="rounded-2xl bg-surface p-6 text-sm text-muted">No insight cards for this league right now. Try another league or check back when more games are posted.</div>
      )}
      {!loading && mode === "for-you" && user && hasFavorites(favorites) && !cards.length && !error && (
        <div className="rounded-2xl bg-surface p-6 text-sm text-muted">No personalized cards are ready yet. Try All Insights, or add another favorite team.</div>
      )}
    </div>
  );
}

function playerIdFromHref(href?: string) {
  return href?.match(/\/props\/(?:ncaaf|nba|mlb|nfl)\/(\d+)/)?.[1];
}

function compactOverviewTitle(pick: OverviewPick) {
  if (pick.playerName && pick.label.toLowerCase().startsWith(pick.playerName.toLowerCase())) {
    return pick.label.slice(pick.playerName.length).trim() || pick.label;
  }
  return pick.label;
}

function overviewPickLeg(pick: OverviewPick): ParlayLeg {
  return {
    id: `overview:${pick.id}`,
    league: pick.league,
    kind: pick.kind,
    title: pick.label,
    matchup: pick.matchup,
    selection: pick.selection,
    line: pick.line,
    odds: pick.odds,
    playerName: pick.playerName,
    playerId: pick.playerId,
    headshot: pick.headshot,
    eventId: pick.eventId,
    side: pick.side,
    statType: pick.statType,
    homeAbbr: pick.homeAbbr,
    awayAbbr: pick.awayAbbr,
    href: `/games/${pick.league}/${pick.eventId}`,
  };
}

function matchOverviewPick(card: InsightCard, picks: OverviewPick[]) {
  const playerId = card.playerId ?? playerIdFromHref(card.href);
  if (playerId) {
    const byId = picks.find((pick) => pick.playerId === playerId && (card.line == null || pick.line === card.line));
    if (byId) return byId;
  }
  if (card.playerName) {
    const byName = picks.find(
      (pick) =>
        pick.playerName &&
        normalizeName(pick.playerName) === normalizeName(card.playerName!) &&
        (card.line == null || pick.line === card.line),
    );
    if (byName) return byName;
  }
  const eventId = card.eventId ?? eventIdFromHref(card.href);
  if (eventId && card.kind && card.side) {
    return picks.find((pick) => pick.eventId === eventId && pick.kind === card.kind && pick.side === card.side) ?? null;
  }
  return null;
}

function insightLeg(card: InsightCard, game: Game | null, matched: OverviewPick | null): ParlayLeg | null {
  if (matched) return overviewPickLeg(matched);
  if (!card.kind || card.odds == null) return null;
  if (card.kind !== "moneyline" && card.line == null) return null;
  const matchup = card.matchup ?? (game ? `${game.away.abbr} @ ${game.home.abbr}` : card.title);
  const selection = card.pickLabel ?? card.title;
  return {
    id: `insight:${card.id}`,
    league: card.league,
    kind: card.kind,
    title: selection,
    matchup,
    selection,
    line: card.line,
    odds: card.odds,
    href: card.href,
    playerName: card.playerName,
    playerId: card.playerId,
    headshot: card.headshot,
    eventId: card.eventId ?? game?.id,
    side: card.side,
    statType: card.statType,
    homeAbbr: card.homeAbbr ?? game?.home.abbr,
    awayAbbr: card.awayAbbr ?? game?.away.abbr,
    book: card.book,
  };
}

function insightCardView(card: InsightCard, games: Game[], picks: OverviewPick[]) {
  const matched = matchOverviewPick(card, picks);
  const eventId = card.eventId ?? matched?.eventId ?? eventIdFromHref(card.href);
  const game = gameForMatchup(games, card.matchup ?? card.title, eventId);
  const playerName = card.playerName ?? matched?.playerName;
  const matchup =
    card.matchup ??
    matched?.matchup ??
    (game ? `${game.away.abbr} @ ${game.home.abbr}` : undefined);
  const timeLabel = game
    ? game.statusState === "pre"
      ? formatWhen(game.startUtc)
      : game.statusDetail
    : card.startUtc
      ? formatWhen(card.startUtc)
      : null;
  const pickTitle = matched
    ? compactOverviewTitle(matched)
    : card.pickLabel ?? card.title;
  return {
    playerName,
    playerId: card.playerId ?? matched?.playerId ?? playerIdFromHref(card.href),
    headshot: card.headshot ?? matched?.headshot,
    matchup,
    timeLabel,
    pickTitle,
    hitPct: matched?.hitRate.pct ?? card.hitPct ?? null,
    hitLabel: matched ? `Hit Rate · ${matched.hitRate.hits}/${matched.hitRate.total}` : "Hit Rate",
    modelHitPct: matched?.projection?.hitProbability ?? card.modelHitPct ?? null,
    score: matched?.compositeScore ?? card.score ?? null,
    leg: insightLeg(card, game, matched),
    game,
    why: matched?.why ?? card.body,
    projection: matched?.projection ?? card.projection ?? null,
    availability: matched?.availability ?? card.availability,
    provenance: matched?.provenance?.length ? matched.provenance : [card.provenance],
    askQuery: playerName ? `${playerName} last 5 games` : matchup ? matchup.replace(" @ ", " vs ") : card.title,
  };
}

function overviewMatchesFavorites(card: GameOverviewCard, favorites: Favorites) {
  const game = card.game;
  const teamHit = favorites.teams.some(
    (team) =>
      team.league === game.league &&
      (team.id === game.home.id || team.id === game.away.id || team.abbr === game.home.abbr || team.abbr === game.away.abbr),
  );
  if (teamHit) return true;
  const playerHit = favorites.players.some(
    (player) =>
      player.league === game.league &&
      card.picks.some((pick) => pick.playerName && normalizeName(pick.playerName) === normalizeName(player.name)),
  );
  if (playerHit) return true;
  const leagueTeams = favorites.teams.some((team) => team.league === game.league);
  const leaguePlayers = favorites.players.some((player) => player.league === game.league);
  return favorites.sports.includes(game.league) && !leagueTeams && !leaguePlayers;
}
