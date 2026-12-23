"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { GameMarketStrip } from "@/components/GameParlayButtons";
import { HeroAnswer } from "@/components/HeroAnswer";
import { ParlayButton } from "@/components/ParlayButton";
import { SearchChips } from "@/components/SearchChips";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { StatTable } from "@/components/StatTable";
import { api } from "@/lib/client";
import { lockedGameForMatchup } from "@/lib/game-lock";
import { MARKET_STAT } from "@/lib/leagues";
import { fullPropMarket } from "@/lib/pick-label";
import { useLoad } from "@/lib/use-load";
import type { AskAnswer } from "@/lib/ask-types";
import type { Game, PropRow } from "@/lib/types";

function AskInner() {
  const params = useSearchParams();
  const league = params.get("league") || "nfl";
  const question = (params.get("q") || "").trim();
  const { data, error, loading } = useLoad(question ? `ask:${league}:${question}` : "ask:idle", () =>
    question
      ? api<AskAnswer>(`/api/statmuse/ask?league=${encodeURIComponent(league)}&q=${encodeURIComponent(question)}`)
      : Promise.resolve(null),
  );
  const hits = useMemo(() => data?.hits ?? [], [data]);
  const propHit = hits.find((hit) => hit.type === "prop" || hit.type === "player") ?? null;
  const gameHit = hits.find((hit) => hit.type === "game") ?? null;
  const askProps = useLoad(propHit ? `ask-props:${league}:${propHit.title}` : "ask-props:skip", () =>
    propHit
      ? api<{ rows: PropRow[] }>(`/api/props?league=${league}&market=all&q=${encodeURIComponent(propHit.title)}&enrich=0`)
      : Promise.resolve(null),
  );
  const askGames = useLoad(gameHit || propHit ? `ask-games:${league}` : "ask-games:skip", () =>
    gameHit || propHit ? api<{ games: Game[] }>(`/api/scoreboard?league=${league}&splits=0`) : Promise.resolve(null),
  );
  const askGamesList = askGames.data?.games ?? [];
  const askPropRows = (askProps.data?.rows ?? [])
    .filter((row) => !propHit || row.playerName.toLowerCase() === propHit.title.toLowerCase())
    .filter((row) => !lockedGameForMatchup(askGamesList, row.matchup))
    .slice(0, 4);
  const askGame = askGamesList.find((game) => gameHit && (game.id === gameHit.id || `${game.away.abbr} @ ${game.home.abbr}` === gameHit.title)) ?? null;
  const askHasLegs =
    Boolean(askGame && askGame.statusState !== "post" && !askGame.completed && askGame.odds) ||
    askPropRows.some((row) => (row.over.line != null && row.over.odds != null) || (row.under.line != null && row.under.odds != null));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Ask</h1>
        <p className="mt-1 text-sm text-muted">Ask about a player, team, matchup, or prop. HoneyHive answers in plain English.</p>
      </div>
      <SearchChips league={league} />
      {!question && <div className="rounded-2xl border border-white/10 bg-surface p-4 text-sm text-muted">Type a question in the ask bar, or tap an example.</div>}
      {loading && <div className="text-sm text-muted">Looking up the answer…</div>}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</div>}
      {data && (
        <>
          {askHasLegs ? <BetSlipHint /> : null}
          <HeroAnswer answer={data} />
          {askHasLegs ? (
            <div className="rounded-2xl border border-white/5 bg-surface p-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">Lines you can add</div>
              {askGame ? (
                <div className="mt-2">
                  <div className="text-sm font-semibold">
                    {askGame.away.abbr} @ {askGame.home.abbr}
                  </div>
                  <GameMarketStrip game={askGame} />
                </div>
              ) : null}
              {askPropRows.map((row) => {
                return (
                  <div key={row.id} className="mt-2">
                    <div className="text-sm font-semibold">{row.playerName} · {fullPropMarket(row.market, row.marketKey)}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {row.over.line != null && row.over.odds != null ? (
                        <ParlayButton
                          compact
                          leg={{
                            id: `ask:${row.id}:over`,
                            league: row.league,
                            kind: "prop",
                            title: `${row.playerName} ${fullPropMarket(row.market, row.marketKey)}`,
                            matchup: row.matchup ?? row.playerName,
                            selection: row.marketKey === "touchdowns" ? "Anytime TD" : `Over ${row.over.line} ${fullPropMarket(row.market, row.marketKey)}`,
                            line: row.over.line,
                            odds: row.over.odds,
                            book: row.over.book,
                            playerName: row.playerName,
                            playerId: row.espnPlayerId,
                            headshot: row.headshot,
                            href: row.espnPlayerId ? `/props/${row.league}/${row.espnPlayerId}` : `/props?q=${encodeURIComponent(row.playerName)}`,
                            side: "over",
                            statType: MARKET_STAT[row.marketKey] ?? row.marketKey,
                          }}
                        />
                      ) : null}
                      {row.under.line != null && row.under.odds != null ? (
                        <ParlayButton
                          compact
                          leg={{
                            id: `ask:${row.id}:under`,
                            league: row.league,
                            kind: "prop",
                            title: `${row.playerName} ${fullPropMarket(row.market, row.marketKey)}`,
                            matchup: row.matchup ?? row.playerName,
                            selection: `Under ${row.under.line} ${fullPropMarket(row.market, row.marketKey)}`,
                            line: row.under.line,
                            odds: row.under.odds,
                            book: row.under.book,
                            playerName: row.playerName,
                            playerId: row.espnPlayerId,
                            headshot: row.headshot,
                            href: row.espnPlayerId ? `/props/${row.league}/${row.espnPlayerId}` : `/props?q=${encodeURIComponent(row.playerName)}`,
                            side: "under",
                            statType: MARKET_STAT[row.marketKey] ?? row.marketKey,
                          }}
                        />
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
          <StatTable columns={data.columns} rows={data.rows} average={data.average} total={data.total} league={data.league} />
          {!!hits.length && (
            <div className="rounded-2xl border border-white/10 bg-surface p-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">Related</div>
              <div className="mt-2 space-y-2">
                {hits.slice(0, 6).map((hit) => (
                  <Link key={`${hit.type}-${hit.href}`} href={hit.href} className="flex items-center gap-2 text-sm hover:text-gold">
                    {hit.type === "player" || hit.type === "prop" ? (
                      <PlayerHeadshot name={hit.title} league={hit.league} playerId={hit.type === "player" ? hit.id : undefined} headshot={hit.headshot} />
                    ) : null}
                    <span>
                      {hit.title}
                      <span className="ml-2 text-xs text-muted">{hit.subtitle}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function AskPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading ask…</div>}>
      <AskInner />
    </Suspense>
  );
}
