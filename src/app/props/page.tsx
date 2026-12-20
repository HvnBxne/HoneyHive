"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { ProvenanceBadge } from "@/components/Badges";
import { BetSlipHint } from "@/components/BetSlipHint";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { FavoritePlayerStar } from "@/components/FavoriteStar";
import { ParlayButton } from "@/components/ParlayButton";
import { HitPill } from "@/components/HitPill";
import { TermLabel } from "@/components/InfoTip";
import { api } from "@/lib/client";
import { useLoad } from "@/lib/use-load";
import type { ParlayLeg } from "@/lib/parlay";
import { bookDisplayName, bookQuery, PREFERRED_BOOKS, savePreferredBook } from "@/lib/sportsbooks";
import { noteSport } from "@/lib/traffic-client";
import { usePreferredBook } from "@/lib/use-preferred-book";
import { PregameLock } from "@/components/PregameLock";
import { DeepStatSearch } from "@/components/DeepStatSearch";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { MissingBookNote } from "@/components/SportsbookFilter";
import { gameForMatchup, lockedGameForMatchup } from "@/lib/game-lock";
import { MARKET_STAT } from "@/lib/leagues";
import { looksLikeAltPropLine, shortPropMarket } from "@/lib/pick-label";
import { propRowSide, propSideView, type SidedPropRow } from "@/lib/prop-side";
import { positionMatchesFilter } from "@/lib/player-stats";
import type { Game, LeagueId } from "@/lib/types";

const MARKETS: Record<LeagueId, { key: string; label: string }[]> = {
  nfl: [
    { key: "passing-yards", label: "Pass Yds" },
    { key: "rushing-yards", label: "Rush Yds" },
    { key: "receiving-yards", label: "Rec Yds" },
    { key: "receptions", label: "Receptions" },
    { key: "touchdowns", label: "Touchdowns" },
    { key: "all", label: "All" },
  ],
  ncaaf: [
    { key: "passing-yards", label: "Pass Yds" },
    { key: "rushing-yards", label: "Rush Yds" },
    { key: "receiving-yards", label: "Rec Yds" },
    { key: "all", label: "All" },
  ],
  nba: [
    { key: "points", label: "Points" },
    { key: "rebounds", label: "Rebounds" },
    { key: "assists", label: "Assists" },
    { key: "all", label: "All" },
  ],
  mlb: [
    { key: "hits", label: "Hits" },
    { key: "home-runs", label: "HR" },
    { key: "strikeouts", label: "Ks" },
    { key: "rbis", label: "RBIs" },
    { key: "all", label: "All" },
  ],
};

type Row = SidedPropRow & { espnPlayerId?: string; stat?: string };

type PropSort = "default" | "hit" | "edge" | "odds";

const POSITIONS: Record<LeagueId, string[]> = {
  nfl: ["All", "QB", "RB", "WR", "TE"],
  ncaaf: ["All", "QB", "RB", "WR", "TE"],
  nba: ["All", "G", "F", "C"],
  mlb: ["All", "Pitchers", "Batters"],
};

const SORTS: { key: PropSort; label: string }[] = [
  { key: "default", label: "Default" },
  { key: "hit", label: "Highest Hit Chance" },
  { key: "edge", label: "Highest Composite Score" },
  { key: "odds", label: "Best Odds" },
];

function selectedSide(row: Row, chosen?: "over" | "under") {
  if (chosen === "under" && (row.under.line != null || row.sides?.under)) return "under";
  if (chosen === "over" && (row.over.line != null || row.sides?.over)) return "over";
  return propRowSide(row);
}

function touchdownHitNote(row: Row, side: "over" | "under" = propRowSide(row)) {
  const window = propSideView(row, side).hitRates?.l10;
  if (!window || window.total <= 0) return null;
  if (row.marketKey === "touchdowns") return `Scored a TD in ${window.hits} of last ${window.total}`;
  if (row.marketKey === "passing-tds") {
    const line = side === "over" ? row.over.line : row.under.line;
    if (line == null) return null;
    return `${Math.floor(line) + 1}+ Pass TDs in ${window.hits} of last ${window.total}`;
  }
  return null;
}

function propSelection(row: Row, side: "over" | "under") {
  if (row.marketKey === "touchdowns") return "Anytime TD";
  const line = side === "over" ? row.over.line : row.under.line;
  const unit = shortPropMarket(row.market, row.marketKey);
  return `${side === "over" ? "Over" : "Under"} ${line ?? ""} ${unit}`.trim();
}

function propHref(row: Row, side: "over" | "under", matched: Game | null) {
  if (!row.espnPlayerId) return `/props?league=${row.league}&q=${encodeURIComponent(row.playerName)}`;
  const offer = side === "over" ? row.over : row.under;
  const params = new URLSearchParams({
    stat: row.stat ?? "",
    line: offer.line == null ? "" : String(offer.line),
    side,
    name: row.playerName,
    book: offer.book ?? "",
    odds: offer.odds == null ? "" : String(offer.odds),
    event: matched?.id ?? row.eventId ?? "",
    player: row.espnPlayerId,
    period: "game",
    market: row.marketKey,
  });
  return `/props/${row.league}/${row.espnPlayerId}?${params.toString()}`;
}

function propLeg(row: Row, side: "over" | "under", href: string, matched: Game | null): ParlayLeg {
  const line = side === "over" ? row.over.line : row.under.line;
  const odds = side === "over" ? row.over.odds : row.under.odds;
  const book = side === "over" ? row.over.book : row.under.book;
  return {
    id: `${row.id}:${side}`,
    league: row.league,
    kind: "prop",
    title: `${row.playerName} ${row.market}`,
    matchup: row.matchup ?? row.playerName,
    selection: propSelection(row, side),
    line,
    odds,
    book,
    playerName: row.playerName,
    playerId: row.espnPlayerId,
    headshot: row.headshot,
    href,
    side,
    statType: row.stat ?? MARKET_STAT[row.marketKey] ?? row.marketKey,
    eventId: matched?.id,
    homeAbbr: matched?.home.abbr,
    awayAbbr: matched?.away.abbr,
  };
}

function PropSideTiles({
  row,
  href,
  matched,
  locked,
}: {
  row: Row;
  href: string;
  matched: Game | null;
  locked: Game | null;
}) {
  if (locked) {
    return (
      <PregameLock
        statusState={locked.statusState}
        completed={locked.completed}
        league={locked.league}
        eventId={locked.id}
        player={row.playerName}
      />
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {row.over.line != null && row.over.odds != null ? <ParlayButton compact leg={propLeg(row, "over", href, matched)} /> : null}
      {row.under.line != null && row.under.odds != null ? <ParlayButton compact leg={propLeg(row, "under", href, matched)} /> : null}
    </div>
  );
}

function historicalHitRate(row: Row, side: "over" | "under" = propRowSide(row)) {
  const rates = propSideView(row, side).hitRates;
  return rates?.l10.pct ?? rates?.season.pct ?? rates?.l20.pct ?? rates?.l5.pct ?? null;
}

function hitChance(row: Row, side: "over" | "under" = propRowSide(row)) {
  const model = propSideView(row, side).model?.hitProbability;
  if (typeof model === "number" && Number.isFinite(model)) return model;
  return null;
}

function edgeRank(row: Row, side: "over" | "under" = propRowSide(row)) {
  const score = propSideView(row, side).model?.compositeScore;
  return typeof score === "number" && Number.isFinite(score) ? score : null;
}

function payout(odds: number | null | undefined) {
  if (odds == null || !Number.isFinite(odds) || odds === 0) return null;
  return odds > 0 ? 1 + odds / 100 : 1 + 100 / Math.abs(odds);
}

function bestPayout(row: Row) {
  const values = [payout(row.over.odds), payout(row.under.odds)].filter((value): value is number => value != null);
  return values.length ? Math.max(...values) : null;
}

function compareDesc(left: number | null, right: number | null) {
  const a = left ?? -1;
  const b = right ?? -1;
  return b - a;
}

function sortPropRows(rows: Row[], sort: PropSort, sides: Record<string, "over" | "under">) {
  if (sort === "default") return rows;
  return [...rows].sort((a, b) => {
    const sideA = selectedSide(a, sides[a.id]);
    const sideB = selectedSide(b, sides[b.id]);
    if (sort === "hit") {
      return compareDesc(hitChance(a, sideA), hitChance(b, sideB)) || compareDesc(edgeRank(a, sideA), edgeRank(b, sideB));
    }
    if (sort === "edge") {
      return compareDesc(edgeRank(a, sideA), edgeRank(b, sideB)) || compareDesc(hitChance(a, sideA), hitChance(b, sideB));
    }
    return compareDesc(bestPayout(a), bestPayout(b)) || compareDesc(hitChance(a, sideA), hitChance(b, sideB));
  });
}

function SideAnalyticsToggle({
  row,
  side,
  onChange,
}: {
  row: Row;
  side: "over" | "under";
  onChange: (side: "over" | "under") => void;
}) {
  if (row.over.line == null || row.under.line == null) return null;
  return (
    <div className="mt-1 flex gap-1">
      {(["over", "under"] as const).map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => onChange(item)}
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${side === item ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}
        >
          {item === "over" ? "Over" : "Under"} analytics
        </button>
      ))}
    </div>
  );
}

function PropsInner() {
  const params = useSearchParams();
  const [league, setLeague] = useState<LeagueId>((params.get("league") as LeagueId) || "nfl");
  const [market, setMarket] = useState(MARKETS[league][0].key);
  const [q, setQ] = useState(params.get("q") || "");
  const [sort, setSort] = useState<PropSort>("default");
  const [position, setPosition] = useState("All");
  const [analyticsSides, setAnalyticsSides] = useState<Record<string, "over" | "under">>({});
  const book = usePreferredBook();
  useEffect(() => {
    noteSport(league);
  }, [league]);
  const activeMarket = MARKETS[league].some((m) => m.key === market) ? market : MARKETS[league][0].key;
  const { data, error, loading } = useLoad(`props:${league}:${activeMarket}:${q}:${book}`, () =>
    api<{ rows: Row[]; unavailable: string | null }>(
      `/api/props?league=${league}&market=${activeMarket}&q=${encodeURIComponent(q)}${bookQuery(book)}`,
    ),
  );
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const activePosition = POSITIONS[league].includes(position) ? position : "All";
  const positionedRows = useMemo(
    () => rows.filter((row) => positionMatchesFilter(league, row.position, activePosition)),
    [rows, league, activePosition],
  );
  const sortedRows = useMemo(() => sortPropRows(positionedRows, sort, analyticsSides), [positionedRows, sort, analyticsSides]);
  const board = useLoad(`prop-locks:${league}`, () => api<{ games: Game[] }>(`/api/scoreboard?league=${league}`));
  const games = board.data?.games ?? [];
  const unavailable = data?.unavailable ?? error ?? null;
  const mlbSearch = useLoad(
    league === "mlb" && q.trim().length >= 2 ? `mlb-players:${q}` : "mlb-players:skip",
    async () => {
      if (league !== "mlb" || q.trim().length < 2) return { hits: [] as { id: string; name: string; league: LeagueId }[] };
      const result = await api<{ hits: { type: string; id: string; title: string; league: LeagueId }[] }>(
        `/api/search?q=${encodeURIComponent(q)}&league=mlb`,
      );
      return {
        hits: result.hits.filter((h) => h.type === "player").map((h) => ({ id: h.id, name: h.title, league: h.league })),
      };
    },
  );
  const playerHits = mlbSearch.data?.hits ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">
          <TermLabel term="prop">Player Props</TermLabel>
        </h1>
        <p className="mt-1 text-sm text-muted">
          Live player lines with hit rates from recent games: Last 5, Last 10, Last 20, Season, and Head-to-Head. Star a player to add them to your favorites.
        </p>
      </div>
      <FiltersMenu
        summary={[
          "Filters",
          league.toUpperCase(),
          MARKETS[league].find((item) => item.key === activeMarket)?.label,
          activePosition !== "All" ? activePosition : null,
          sort !== "default" ? SORTS.find((item) => item.key === sort)?.label : null,
          book !== "all" ? bookDisplayName(book) : null,
          q.trim() ? q.trim() : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        activeCount={
          Number(league !== "nfl") +
          Number(activeMarket !== MARKETS[league][0].key) +
          Number(activePosition !== "All") +
          Number(sort !== "default") +
          Number(book !== "all") +
          Number(Boolean(q.trim()))
        }
        sections={[
          {
            id: "league",
            label: "League",
            value: league,
            options: LEAGUE_OPTIONS,
            onChange: (id) => {
              const next = id as LeagueId;
              setLeague(next);
              setMarket(MARKETS[next][0].key);
              setPosition("All");
              noteSport(next);
            },
          },
          {
            id: "stat",
            label: "Stat",
            value: activeMarket,
            options: MARKETS[league].map((item) => ({ id: item.key, label: item.label })),
            onChange: setMarket,
          },
          {
            id: "position",
            label: "Position",
            value: activePosition,
            options: POSITIONS[league].map((item) => ({ id: item, label: item })),
            onChange: setPosition,
          },
          {
            id: "sort",
            label: "Sort",
            value: sort,
            options: SORTS.map((item) => ({ id: item.key, label: item.label })),
            onChange: (id) => setSort(id as PropSort),
          },
          {
            id: "sportsbook",
            label: "Sportsbook",
            value: book,
            options: PREFERRED_BOOKS.map((item) => ({ id: item.id, label: item.name })),
            onChange: (id) => savePreferredBook(id as typeof book),
          },
        ]}
        search={{ value: q, onChange: setQ, placeholder: "Filter players or matchups" }}
        onReset={() => {
          setLeague("nfl");
          setMarket(MARKETS.nfl[0].key);
          setPosition("All");
          setSort("default");
          setQ("");
          savePreferredBook("all");
          noteSport("nfl");
        }}
      />
      <BetSlipHint />
      {league === "mlb" && (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          MLB is in the offseason, so live prop lines are not posted. Search a player to open 2026 game logs and model reference lines.
          {!!playerHits.length && (
            <div className="mt-2 flex flex-wrap gap-2">
              {playerHits.map((p) => (
                <Link key={p.id} href={`/props/mlb/${p.id}?name=${encodeURIComponent(p.name)}`} className="rounded-full bg-surface px-3 py-1 text-gold">
                  {p.name}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
      {loading && <div className="text-sm text-muted">Loading props and hit rates…</div>}
      {!loading && !unavailable && (
        <p className="text-sm text-muted">
          Showing {sortedRows.length} prop{sortedRows.length === 1 ? "" : "s"}
          {book !== "all" ? ` with a posted ${bookDisplayName(book)} line` : " for the current slate"}.
        </p>
      )}
      {unavailable && <div className="rounded-xl bg-surface p-3 text-sm text-muted">{unavailable}</div>}
      {book !== "all" && !loading && !rows.length && !unavailable && (
        <MissingBookNote bookName={bookDisplayName(book)} noun="player props" onShowAll={() => savePreferredBook("all")} />
      )}
      <div className="grid gap-3 md:hidden">
        {sortedRows.map((row) => {
          const side = selectedSide(row, analyticsSides[row.id]);
          const view = propSideView(row, side);
          const matched = gameForMatchup(games, row.matchup);
          const href = propHref(row, side, matched);
          const locked = lockedGameForMatchup(games, row.matchup);
          const tdNote = touchdownHitNote(row, side);
          return (
            <article key={row.id} className="rounded-2xl border border-white/5 bg-surface p-3">
              <Link href={href} className="inline-flex items-center gap-2 font-semibold tracking-tight hover:text-gold">
                <PlayerHeadshot name={row.playerName} league={row.league} playerId={row.espnPlayerId} headshot={row.headshot} />
                {row.playerName}
              </Link>
              <div className="mt-1 text-xs text-muted">
                {row.teamHint || row.position ? `${[row.teamHint, row.position].filter(Boolean).join(" · ")} · ` : ""}
                {row.matchup} · {row.market}
              </div>
              {tdNote && <div className="mt-1 text-[11px] text-honey">{tdNote}</div>}
              <SideAnalyticsToggle row={row} side={side} onChange={(next) => setAnalyticsSides((prev) => ({ ...prev, [row.id]: next }))} />
              {view.model && view.model.sample >= 5 && (
                <div className="mt-1 text-[11px] tabular-nums text-muted">
                  {view.side === "under" ? "Under" : "Over"} model hit {view.model.hitProbability}% · Score {view.model.compositeScore} · {view.marketReferenceLabel}
                  {view.sampleUsed ? ` · ${view.sampleUsed === "l10" ? "Last 10" : "Season"}` : ""}
                </div>
              )}
              {!view.model && view.hitRates && (
                <div className="mt-1 text-[11px] text-muted">
                  Historical {view.side === "under" ? "Under" : "Over"} hit rate {historicalHitRate(row, side) == null ? "—" : `${historicalHitRate(row, side)}%`}
                </div>
              )}
              <div className="mt-2">
                <PropSideTiles row={row} href={href} matched={matched} locked={locked} />
              </div>
              <div className="mt-2 grid grid-cols-5 gap-1">
                <HitPill label="L5" window={view.hitRates?.l5} />
                <HitPill label="L10" window={view.hitRates?.l10} />
                <HitPill label="L20" window={view.hitRates?.l20} />
                <HitPill label="Season" window={view.hitRates?.season} />
                <HitPill label="H2H" window={view.hitRates?.h2h} />
              </div>
            </article>
          );
        })}
      </div>
      <div className="hidden overflow-x-auto rounded-2xl border border-white/5 md:block">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-surface-2 text-xs tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Player</th>
              <th className="px-3 py-2">
                <TermLabel term="overUnder">Best Over / Under</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="last5">Last 5</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="last10">Last 10</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="last20">Last 20</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="season">Season</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="h2h">Head-to-Head</TermLabel>
              </th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row) => {
              const side = selectedSide(row, analyticsSides[row.id]);
              const view = propSideView(row, side);
              const matched = gameForMatchup(games, row.matchup);
              const href = propHref(row, side, matched);
              const locked = lockedGameForMatchup(games, row.matchup);
              const tdNote = touchdownHitNote(row, side);
              return (
                <tr key={row.id} className="border-t border-white/5 bg-surface">
                  <td className="px-3 py-3">
                    <Link href={href} className="inline-flex items-center gap-2 font-medium hover:text-gold">
                      <PlayerHeadshot name={row.playerName} league={row.league} playerId={row.espnPlayerId} headshot={row.headshot} />
                      {row.playerName}
                    </Link>
                    <div className="text-xs text-muted">
                      {row.teamHint || row.position ? `${[row.teamHint, row.position].filter(Boolean).join(" · ")} · ` : ""}
                      {row.matchup} · {row.market}
                    </div>
                    {tdNote && <div className="mt-1 text-[11px] text-honey">{tdNote}</div>}
                    <SideAnalyticsToggle row={row} side={side} onChange={(next) => setAnalyticsSides((prev) => ({ ...prev, [row.id]: next }))} />
                    {looksLikeAltPropLine(row.over.line, row.under.line) && (
                      <div className="mt-1 text-[11px] text-muted">One side looks like an alternate line, so the model uses the main number only.</div>
                    )}
                    {view.model && view.model.sample >= 5 && (
                      <div className="mt-1 text-[11px] text-muted">
                        {view.side === "under" ? "Under" : "Over"} · Mean {view.model.mean} · Median {view.model.median} · Middle 80% {view.model.p10}–{view.model.p90} · Model hit {view.model.hitProbability}% · Score {view.model.compositeScore} · {view.marketReferenceLabel}
                        {view.sampleUsed ? ` · ${view.sampleUsed === "l10" ? "Last 10 window" : "Season window"}` : ""}
                        {!view.model.eligible ? " · Below the workload or injury gate" : ""}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <ProvenanceBadge provenance={row.provenance} />
                      <FavoritePlayerStar
                        player={{
                          league: row.league,
                          id: row.espnPlayerId ?? `name:${row.playerName.toLowerCase()}`,
                          name: row.playerName,
                        }}
                      />
                      <DeepStatSearch league={row.league} query={`${row.playerName} last 5 games`} />
                    </div>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <PropSideTiles row={row} href={href} matched={matched} locked={locked} />
                  </td>
                  <td className="px-3 py-2"><HitPill label="" window={view.hitRates?.l5} /></td>
                  <td className="px-3 py-2"><HitPill label="" window={view.hitRates?.l10} /></td>
                  <td className="px-3 py-2"><HitPill label="" window={view.hitRates?.l20} /></td>
                  <td className="px-3 py-2"><HitPill label="" window={view.hitRates?.season} /></td>
                  <td className="px-3 py-2"><HitPill label="" window={view.hitRates?.h2h} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function PropsPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading props…</div>}>
      <PropsInner />
    </Suspense>
  );
}
