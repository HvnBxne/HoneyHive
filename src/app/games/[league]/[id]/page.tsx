"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ProvenanceBadge, SignalBadgeTip } from "@/components/Badges";
import { uniqueSignals } from "@/lib/signal-utils";
import { SplitPanel } from "@/components/SplitPanel";
import { FavoriteTeamStar } from "@/components/FavoriteStar";
import { GameParlayButtons } from "@/components/GameParlayButtons";
import { TermLabel } from "@/components/InfoTip";
import { WatchlistButton } from "@/components/WatchlistButton";
import { api, formatWhen } from "@/lib/client";
import { formatOdds } from "@/lib/http";
import type { Game, SplitGame, SplitSignal } from "@/lib/types";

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

export default function GameDetailPage() {
  const params = useParams<{ league: string; id: string }>();
  const [data, setData] = useState<Payload | null>(null);
  const [source, setSource] = useState<"primary" | "dk">("primary");
  const [error, setError] = useState("");

  useEffect(() => {
    api<Payload>(`/api/game?league=${params.league}&id=${params.id}`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [params.league, params.id]);

  if (error) return <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Live data unavailable. {error}</div>;
  if (!data) return <div className="text-sm text-muted">Loading game…</div>;
  const { game } = data;
  const split = source === "dk" ? data.dkSplit : data.split;

  return (
    <div className="space-y-4">
      <Link href={`/games?league=${game.league}`} className="text-sm text-gold">
        ← Games
      </Link>
      <div className="rounded-2xl border border-white/5 bg-surface p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">
              {game.away.name} at {game.home.name}
            </h1>
            <p className="text-sm text-muted">
              {game.headline ? `${game.headline} · ` : ""}
              {formatWhen(game.startUtc)} · {game.statusDetail}
            </p>
            {game.statusState !== "pre" && (
              <p className="mt-2 text-2xl font-semibold tabular">
                {game.away.abbr} {game.away.score ?? "—"} – {game.home.score ?? "—"} {game.home.abbr}
                <span className="ml-2 text-sm font-medium text-gold">{game.statusDetail}</span>
              </p>
            )}
          </div>
          <div className="flex flex-col items-end gap-2">
            <ProvenanceBadge provenance={game.provenance} />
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
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-surface-2 p-3">
            <div className="text-xs text-muted">
              <TermLabel term="spread">Spread</TermLabel>
            </div>
            <div className="text-lg font-semibold">{game.odds?.details ?? "—"}</div>
            <div className="text-xs text-muted">
              Open {game.odds?.spreadAway?.openLine != null ? `${game.odds.spreadAway.openLine > 0 ? "+" : ""}${game.odds.spreadAway.openLine}` : "—"} → {game.odds?.spreadAway?.line != null ? `${game.odds.spreadAway.line > 0 ? "+" : ""}${game.odds.spreadAway.line}` : "—"}
              {game.odds?.spreadAway?.openLine != null && game.odds.spreadAway.line != null && Math.sign(game.odds.spreadAway.openLine) !== Math.sign(game.odds.spreadAway.line) && Math.sign(game.odds.spreadAway.line) !== 0
                ? " · favorite flipped"
                : ""}
            </div>
            <div className="mt-1 text-[11px] text-honey">{game.odds?.lineLabel ?? game.odds?.provider ?? "Line unavailable"}</div>
          </div>
          <div className="rounded-xl bg-surface-2 p-3">
            <div className="text-xs text-muted">
              <TermLabel term="total">Total</TermLabel>
            </div>
            <div className="text-lg font-semibold">{game.odds?.total ?? "—"}</div>
            <div className="text-xs text-muted">
              Open {game.odds?.over?.openLine ?? "—"} → {game.odds?.total ?? "—"}
            </div>
            <div className="mt-1 text-[11px] text-honey">{game.odds?.lineLabel ?? game.odds?.provider ?? "Line unavailable"}</div>
          </div>
          <div className="rounded-xl bg-surface-2 p-3">
            <div className="text-xs text-muted">
              <TermLabel term="moneyline">Moneyline</TermLabel>
            </div>
            <div className="text-lg font-semibold">
              {formatOdds(game.odds?.mlAway?.odds)} / {formatOdds(game.odds?.mlHome?.odds)}
            </div>
            <div className="text-xs text-muted">{game.odds?.lineLabel ?? game.odds?.provider ?? "Line unavailable"}</div>
          </div>
        </div>
        <GameParlayButtons game={game} />
        {!!data.signals.length && (
          <div className="mt-3 flex flex-wrap gap-2">
            {uniqueSignals(data.signals).map((s) => (
              <SignalBadgeTip key={`${s.type}-${s.market}`} signal={s} />
            ))}
          </div>
        )}
      </div>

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
          {!data.summary?.injuries?.length && <p className="text-sm text-muted">No injury report on this summary.</p>}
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
