"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { LineSourceBadge, SignalBadgeTip } from "@/components/Badges";
import { uniqueSignals } from "@/lib/signal-utils";
import { SplitPanel } from "@/components/SplitPanel";
import { FavoriteTeamStar } from "@/components/FavoriteStar";
import { LineSummary } from "@/components/LineSummary";
import { LiveBadge } from "@/components/LiveBadge";
import { TeamScoreboard } from "@/components/TeamScoreboard";
import { LiveGamePickActions } from "@/components/LivePicksPanel";
import { DeepStatSearch } from "@/components/DeepStatSearch";
import { BetSlipHint } from "@/components/BetSlipHint";
import { GameMarketStrip } from "@/components/GameParlayButtons";
import { GameBreakdownLoader } from "@/components/GameBreakdownLoader";
import { WatchlistButton } from "@/components/WatchlistButton";
import { SportsbookFilter } from "@/components/SportsbookFilter";
import { api, formatWhen } from "@/lib/client";
import { bookQuery } from "@/lib/sportsbooks";
import { usePreferredBook } from "@/lib/use-preferred-book";
import type { Game, LivePicksPayload, SplitGame, SplitSignal } from "@/lib/types";

type Payload = {
  game: Game;
  summary: {
    injuries: { team: string; items: { name: string; status: string; detail: string }[] }[];
    lastFive: { team: string; games: { opponent: string; result: string; score: string; atVs: string }[] }[];
    predictor: { home?: string; away?: string } | null;
  } | null;
  split: SplitGame | null;
  dkSplit: SplitGame | null;
  signals: SplitSignal[];
  splitsSource: string | null;
};

function GameDetailInner() {
  const params = useParams<{ league: string; id: string }>();
  const search = useSearchParams();
  const [data, setData] = useState<Payload | null>(null);
  const [source, setSource] = useState<"primary" | "dk">("primary");
  const [error, setError] = useState("");
  const [live, setLive] = useState<LivePicksPayload | null>(null);
  const [liveError, setLiveError] = useState("");
  const showLive = search.get("live") === "1" || data?.game.statusState === "in";
  const book = usePreferredBook();

  useEffect(() => {
    api<Payload>(`/api/game?league=${params.league}&id=${params.id}${bookQuery(book)}`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [params.league, params.id, book]);

  useEffect(() => {
    if (data?.game.statusState !== "in") return;
    const timer = window.setInterval(() => {
      api<Payload>(`/api/game?league=${params.league}&id=${params.id}${bookQuery(book)}`)
        .then(setData)
        .catch(() => undefined);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [data?.game.statusState, params.league, params.id, book]);

  useEffect(() => {
    if (!showLive) return;
    let cancelled = false;
    const load = () => {
      api<LivePicksPayload>(`/api/live-picks?league=${params.league}&eventId=${params.id}`)
        .then((payload) => {
          if (!cancelled) {
            setLive(payload);
            setLiveError("");
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) setLiveError(err instanceof Error ? err.message : String(err));
        });
    };
    void (async () => {
      await Promise.resolve();
      if (!cancelled) load();
    })();
    const timer = window.setInterval(() => load(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [params.league, params.id, showLive]);

  if (error) return <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Live data unavailable. {error}</div>;
  if (!data) return <div className="text-sm text-muted">Loading game…</div>;
  const { game } = data;
  const split = source === "dk" ? data.dkSplit : data.split;

  return (
    <div className="space-y-4">
      <Link href={`/breakdowns?league=${game.league}`} className="text-sm text-gold">
        ← Game Breakdowns
      </Link>
      <SportsbookFilter />
      <BetSlipHint />
      <div className={`rounded-2xl border bg-surface p-4 ${game.statusState === "in" ? "border-miss/40" : "border-white/5"}`}>
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0 w-full md:flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-[family-name:var(--font-space)] text-xl font-semibold sm:text-2xl">
                {game.away.abbr} @ {game.home.abbr}
              </h1>
              {game.statusState === "in" && <LiveBadge />}
            </div>
            <p className="mt-1 text-xs text-muted">
              {game.headline ? `${game.headline} · ` : ""}
              {formatWhen(game.startUtc)} · {game.statusDetail}
            </p>
            <TeamScoreboard game={game} />
            {game.statusState === "in" && game.situation && <p className="mt-2 text-sm text-honey">{game.situation}</p>}
          </div>
          <div className="flex flex-row flex-wrap items-center gap-2 md:flex-col md:items-end">
            <LineSourceBadge label={game.odds?.lineLabel ?? game.odds?.provider ?? game.provenance.source} />
            <WatchlistButton
              league={game.league}
              kind="game"
              title={`${game.away.abbr} @ ${game.home.abbr}`}
              href={`/games/${game.league}/${game.id}`}
            />
            <div className="flex flex-wrap justify-end gap-2">
              <FavoriteTeamStar team={{ league: game.league, id: game.away.id, name: game.away.name, abbr: game.away.abbr }} />
              <FavoriteTeamStar team={{ league: game.league, id: game.home.id, name: game.home.name, abbr: game.home.abbr }} />
            </div>
          </div>
        </div>
        <LineSummary game={game} />
        <GameMarketStrip game={game} />
        {showLive && game.statusState === "in" && (
          <LiveGamePickActions
            picks={live?.games.find((card) => card.game.id === params.id)?.picks ?? live?.picks ?? []}
            game={game}
            loading={!live && !liveError}
          />
        )}
        {liveError && game.statusState === "in" && (
          <div className="mt-2 rounded-xl bg-miss/10 p-3 text-sm text-miss">Live picks unavailable. {liveError}</div>
        )}
        <div className="mt-3">
          <DeepStatSearch league={game.league} query={`${game.away.shortName || game.away.abbr} vs ${game.home.shortName || game.home.abbr}`} label="Ask HoneyHive" />
        </div>
        {!!data.signals.length && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {uniqueSignals(data.signals).map((s) => (
              <SignalBadgeTip key={`${s.type}-${s.market}`} signal={s} />
            ))}
          </div>
        )}
      </div>

      <GameBreakdownLoader league={game.league} eventId={game.id} defaultExpanded />

      <div className="flex gap-2">
        <button type="button" onClick={() => setSource("primary")} className={`rounded-full px-3 py-1 text-xs font-semibold ${source === "primary" ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}>
          {data.splitsSource ?? "Main public numbers"}
        </button>
        <button type="button" onClick={() => setSource("dk")} className={`rounded-full px-3 py-1 text-xs font-semibold ${source === "dk" ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}>
          DraftKings Network
        </button>
      </div>
      <SplitPanel split={split} signals={data.signals} />

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-2xl border border-white/5 bg-surface p-4">
          <h2 className="mb-2 font-semibold">Injuries</h2>
          {!data.summary?.injuries?.length && <p className="text-sm text-muted">No injury report is posted for this game.</p>}
          {data.summary?.injuries?.map((block) => (
            <div key={block.team} className="mb-3">
              <div className="text-sm font-medium">{block.team}</div>
              {block.items.slice(0, 8).map((item) => (
                <div key={item.name} className="text-xs text-muted">
                  {item.name} · {item.status} {item.detail}
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="rounded-2xl border border-white/5 bg-surface p-4">
          <h2 className="mb-2 font-semibold">Last 5</h2>
          {data.summary?.lastFive?.map((block) => (
            <div key={block.team} className="mb-3">
              <div className="text-sm font-medium">{block.team}</div>
              {block.games.map((g, i) => (
                <div key={`${g.opponent}-${i}`} className="text-xs text-muted">
                  {g.result} {g.atVs} {g.opponent} {g.score}
                </div>
              ))}
            </div>
          ))}
          {data.summary?.predictor && (
            <p className="mt-2 text-xs text-muted">
              ESPN predictor: {game.away.abbr} {data.summary.predictor.away ?? "—"}% · {game.home.abbr} {data.summary.predictor.home ?? "—"}%
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function GameDetailPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading game…</div>}>
      <GameDetailInner />
    </Suspense>
  );
}
