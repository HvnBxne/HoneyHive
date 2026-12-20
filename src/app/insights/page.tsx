"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ProvenanceBadge } from "@/components/Badges";
import { BetSlipHint } from "@/components/BetSlipHint";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { GameOverviewSection } from "@/components/GameOverview";
import { ResearchModules } from "@/components/ResearchModules";
import { TermLabel } from "@/components/InfoTip";
import { LivePicksLink } from "@/components/LivePicksLink";
import { MissingBookNote } from "@/components/SportsbookFilter";
import { useAuth } from "@/components/AuthProvider";
import { api } from "@/lib/client";
import { hasFavorites } from "@/lib/favorites";
import { lockedGameForMatchup } from "@/lib/game-lock";
import { normalizeName } from "@/lib/http";
import { eventIdFromHref } from "@/lib/pick-legs";
import { useLoad } from "@/lib/use-load";
import { bookDisplayName, bookQuery, PREFERRED_BOOKS, savePreferredBook } from "@/lib/sportsbooks";
import { noteSport } from "@/lib/traffic-client";
import { usePreferredBook } from "@/lib/use-preferred-book";
import type { Favorites, GameOverviewCard, GameOverviewPayload, InsightCard } from "@/lib/types";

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

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Picks & Insights</h1>
        <p className="mt-1 text-sm text-muted">
          Plain-English research cards from live lines, public betting splits, projections, and player hit rates. No wagering.
        </p>
        <p className="mt-2 text-xs text-muted">
          <TermLabel term="bigMoney" compact /> · <TermLabel term="lineAgainstCrowd" compact /> · <TermLabel term="hitRate" compact />
        </p>
        <div className="mt-3">
          <LivePicksLink />
        </div>
      </div>
      <FiltersMenu
        summary={["Filters", mode === "for-you" ? "For You" : "All Insights", mode === "all" ? league.toUpperCase() : null, book !== "all" ? bookDisplayName(book) : null]
          .filter(Boolean)
          .join(" · ")}
        activeCount={Number(modeOverride != null) + Number(mode === "all" && league !== "nfl") + Number(book !== "all")}
        sections={[
          {
            id: "feed",
            label: "Feed",
            value: mode,
            options: [
              { id: "for-you", label: "For You" },
              { id: "all", label: "All Insights" },
            ],
            onChange: (id) => setModeOverride(id as "for-you" | "all"),
          },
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
        <ResearchModules league={league} />
      </div>
      {(mode === "all" || (user && hasFavorites(favorites))) && (
        <>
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
          const locked = lockedGameForMatchup(games, card.title, eventIdFromHref(card.href));
          return (
          <div key={`${card.id}-${card.reason ?? ""}`} className="rounded-2xl border border-white/5 bg-surface p-4 hover:border-gold/40">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-gold">{card.league}</span>
                {card.reason && (
                  <span className="max-w-full rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-bg">{card.reason}</span>
                )}
              </div>
              <ProvenanceBadge provenance={card.provenance} />
            </div>
            <Link href={card.href} className="block">
              <h2 className="text-base font-semibold">{card.title}</h2>
              <p className="mt-2 text-sm text-muted">{card.body}</p>
            </Link>
            {locked?.statusState === "in" && (
              <Link href={`${card.href}${card.href.includes("?") ? "&" : "?"}live=1`} className="mt-3 inline-flex text-xs font-semibold text-gold">
                Open Live Picks
              </Link>
            )}
          </div>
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
