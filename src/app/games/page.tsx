"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { LeaguePills, ProvenanceBadge, SignalBadgeTip } from "@/components/Badges";
import { FavoriteTeamStar } from "@/components/FavoriteStar";
import { GameParlayButtons } from "@/components/GameParlayButtons";
import { TermLabel } from "@/components/InfoTip";
import { SplitPanel } from "@/components/SplitPanel";
import { api, formatWhen } from "@/lib/client";
import { formatOdds } from "@/lib/http";
import { uniqueSignals } from "@/lib/signal-utils";
import { useLoad } from "@/lib/use-load";
import type { Game, SplitGame, SplitSignal } from "@/lib/types";

type GameRow = Game & { split?: SplitGame | null; signals?: SplitSignal[] };

function GamesInner() {
  const params = useSearchParams();
  const [league, setLeague] = useState(params.get("league") || "nfl");
  const [q, setQ] = useState(params.get("q") || "");
  const { data, error, loading } = useLoad(`scoreboard:${league}`, () =>
    api<{
      games: GameRow[];
      researchGames?: Game[];
      offseason: boolean;
    }>(`/api/scoreboard?league=${league}`),
  );
  const offseason = data?.offseason ?? false;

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
          <TermLabel term="spread" /> · <TermLabel term="total" /> · <TermLabel term="moneyline" />
        </p>
      </div>
      <LeaguePills value={league} onChange={setLeague} />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Filter by team, matchup, bowl…"
        className="w-full rounded-full border border-white/10 bg-surface px-4 py-2 text-sm outline-none"
      />
      {offseason && league === "mlb" && (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          MLB is in the offseason. Live odds and splits are paused. Below is the most recent completed slate so you can still research teams and results. Player game logs remain available from Props search.
        </div>
      )}
      {loading && <div className="text-sm text-muted">Loading games…</div>}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Live data unavailable. {error}</div>}
      <div className="grid gap-3">
        {filtered.map((game) => (
          <div key={game.id} className="rounded-2xl border border-white/5 bg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Link href={`/games/${game.league}/${game.id}`} className="text-lg font-semibold hover:text-gold">
                  {game.away.abbr} @ {game.home.abbr}
                </Link>
                <div className="text-sm text-muted">
                  {game.away.name} at {game.home.name}
                </div>
                <div className="mt-1 text-xs text-muted">
                  {game.headline ? `${game.headline} · ` : ""}
                  {game.statusDetail || formatWhen(game.startUtc)}
                  {game.away.record ? ` · ${game.away.abbr} ${game.away.record}` : ""}
                  {game.home.record ? ` · ${game.home.abbr} ${game.home.record}` : ""}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xl font-semibold tabular">
                  {game.completed || game.statusState !== "pre" ? `${game.away.score ?? "—"} – ${game.home.score ?? "—"}` : game.odds?.details ?? "—"}
                </div>
                <div className="text-xs text-muted">
                  {game.statusState === "pre" ? "" : `${game.odds?.details ?? "Line"} · `}
                  Total {game.odds?.total ?? "—"} · Moneyline {formatOdds(game.odds?.mlAway?.odds)} / {formatOdds(game.odds?.mlHome?.odds)}
                </div>
                {game.odds?.lineLabel && <div className="text-[11px] text-honey">{game.odds.lineLabel}</div>}
                <div className="mt-1">
                  <ProvenanceBadge provenance={game.provenance} />
                </div>
              </div>
            </div>
                {game.odds?.spreadAway?.openLine != null && (
              <div className="mt-2 text-xs text-muted">
                Spread open {game.odds.spreadAway.openLine > 0 ? "+" : ""}
                {game.odds.spreadAway.openLine} → {game.odds.spreadAway.line != null && game.odds.spreadAway.line > 0 ? "+" : ""}
                {game.odds.spreadAway.line} · Total open {game.odds.over?.openLine ?? "—"} → {game.odds.total ?? "—"}
              </div>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <FavoriteTeamStar team={{ league: game.league, id: game.away.id, name: game.away.name, abbr: game.away.abbr }} />
              <FavoriteTeamStar team={{ league: game.league, id: game.home.id, name: game.home.name, abbr: game.home.abbr }} />
            </div>
            <GameParlayButtons game={game} />
            {!!game.signals?.length && (
              <div className="mt-2 flex flex-wrap gap-2">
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
