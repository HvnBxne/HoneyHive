"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ProvenanceBadge } from "@/components/Badges";
import { HeroAnswer } from "@/components/HeroAnswer";
import { StatTable } from "@/components/StatTable";
import { FavoritePlayerStar } from "@/components/FavoriteStar";
import { BetSlipHint } from "@/components/BetSlipHint";
import { ParlayButton } from "@/components/ParlayButton";
import { PregameLock } from "@/components/PregameLock";
import { DeepStatSearch } from "@/components/DeepStatSearch";
import { HitPill } from "@/components/HitPill";
import { TermLabel } from "@/components/InfoTip";
import { ModelStrip } from "@/components/ModelStrip";
import { PropChart } from "@/components/PropChart";
import { WatchlistButton } from "@/components/WatchlistButton";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { SportsbookFilter } from "@/components/SportsbookFilter";
import { api } from "@/lib/client";
import { isPregameLocked } from "@/lib/game-lock";
import { computeHitRates, seriesStats, valuesFor } from "@/lib/hit-rates";
import { fallbackReasonLabel, marketReferenceLabel } from "@/lib/prop-quotes";
import { findGameFromMatchup } from "@/lib/pick-legs";
import { normalizeTeamAbbr } from "@/lib/hit-rates";
import { fullPropMarket, shortPropMarket, statDisplayLabel } from "@/lib/pick-label";
import { shortStatLabel } from "@/lib/player-stats";
import { bookQuery } from "@/lib/sportsbooks";
import { usePreferredBook } from "@/lib/use-preferred-book";
import type { Game, GameLogEntry, LeagueId, PlayerProfile, PropModelView, PropRow } from "@/lib/types";

type Payload = {
  player: PlayerProfile;
  games: GameLogEntry[];
  names: string[];
  season?: string;
  stat: string;
  line: number | null;
  lineProvenance: { kind: "LIVE" | "MODEL" | "USER"; source: string; note?: string; fetchedAt?: string };
  liveProp: PropRow | null;
  gamesToday: Game[];
  model?: PropModelView | null;
  side?: "over" | "under";
  sampleUsed?: "l10" | "season" | null;
  marketReference?: "paired" | "single_price_estimate" | "none";
  opponentAbbr?: string | null;
  selection?: Selection;
  sides?: {
    over?: { model?: PropModelView | null; hitRates?: ReturnType<typeof computeHitRates> | null; sampleUsed?: "l10" | "season" | null; marketReference?: "paired" | "single_price_estimate" | "none" } | null;
    under?: { model?: PropModelView | null; hitRates?: ReturnType<typeof computeHitRates> | null; sampleUsed?: "l10" | "season" | null; marketReference?: "paired" | "single_price_estimate" | "none" } | null;
  };
};

type Selection = {
  mode: "posted" | "hypothetical" | "unavailable";
  evaluation: {
    model?: PropModelView | null;
    hitRates?: ReturnType<typeof computeHitRates> | null;
    sampleUsed?: "l10" | "season" | null;
    marketReference?: "paired" | "single_price_estimate" | "none";
    fallbackReason?: string | null;
  } | null;
  offer: { side: "over" | "under"; threshold: number; odds: number; book: string } | null;
  opponentAbbr: string | null;
  playerId: string;
  eventId: string;
  stat: string;
  side: "over" | "under";
  line: number | null;
  book: string;
};

function selectionKey(playerId: string, stat: string, side: string, line: number, book: string) {
  return [playerId, stat, side, Number.isFinite(line) ? line.toFixed(3) : "", book].join("|");
}

function matchesSelection(selection: Selection | undefined, activeKey: string) {
  if (!selection) return false;
  return selectionKey(selection.playerId, selection.stat, selection.side, selection.line ?? Number.NaN, selection.book) === activeKey;
}

function PropDetailInner() {
  const params = useParams<{ league: string; id: string }>();
  const search = useSearchParams();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [stat, setStat] = useState(search.get("stat") || "");
  const [line, setLine] = useState(search.get("line") ? Number(search.get("line")) : Number.NaN);
  const [side, setSide] = useState<"over" | "under">(search.get("side") === "under" ? "under" : "over");
  const [split, setSplit] = useState<"all" | "home" | "away" | "h2h">("all");
  const [windowSize, setWindowSize] = useState(10);
  const book = usePreferredBook();
  const seq = useRef(0);
  const [reply, setReply] = useState<{ key: string; payload: Payload } | null>(null);
  const activeKey = selectionKey(params.id, stat || search.get("stat") || "", side, line, book);

  useEffect(() => {
    const qs = new URLSearchParams({
      league: params.league,
      id: params.id,
      name: search.get("name") || "",
      stat: search.get("stat") || "",
      line: search.get("line") || "",
      side: search.get("side") || "",
    });
    const requestSeq = ++seq.current;
    const controller = new AbortController();
    api<Payload>(`/api/player?${qs.toString()}${bookQuery(book)}`, { signal: controller.signal })
      .then((payload) => {
        if (requestSeq !== seq.current) return;
        setData(payload);
        setStat(payload.stat);
        setLine(payload.line ?? Number.NaN);
        setSide(payload.side === "under" ? "under" : "over");
        const key = selectionKey(params.id, payload.stat, payload.side === "under" ? "under" : "over", payload.line ?? Number.NaN, book);
        if (matchesSelection(payload.selection, key)) setReply({ key, payload });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err.message);
      });
    return () => controller.abort();
  }, [params.league, params.id, search, book]);

  useEffect(() => {
    if (!data || !stat || !Number.isFinite(line)) return;
    const key = selectionKey(params.id, stat, side, line, book);
    const timer = window.setTimeout(() => {
      const requestSeq = ++seq.current;
      const controller = new AbortController();
      const qs = new URLSearchParams({
        league: params.league,
        id: params.id,
        name: search.get("name") || data.player.name,
        stat,
        line: String(line),
        side,
      });
      api<Payload>(`/api/player?${qs.toString()}${bookQuery(book)}`, { signal: controller.signal })
        .then((payload) => {
          if (requestSeq !== seq.current) return;
          if (!matchesSelection(payload.selection, key)) return;
          setReply({ key, payload });
        })
        .catch(() => undefined);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [data, stat, line, side, book, params.id, params.league, search]);

  const current = reply?.key === activeKey ? reply.payload.selection ?? null : null;

  const filteredGames = useMemo(() => {
    if (!data) return [];
    let games = data.games;
    if (split === "home") games = games.filter((g) => g.home);
    if (split === "away") games = games.filter((g) => !g.home);
    if (split === "h2h") {
      const opp = normalizeTeamAbbr(current?.opponentAbbr || data.opponentAbbr || data.selection?.opponentAbbr);
      games = opp ? games.filter((g) => normalizeTeamAbbr(g.opponentAbbr) === opp) : [];
    }
    return games.slice(0, windowSize === 99 ? games.length : windowSize);
  }, [data, split, windowSize, current]);

  const rates = useMemo(() => {
    if (!data || !Number.isFinite(line)) return null;
    return computeHitRates(data.games, stat, line, side, current?.opponentAbbr || data.opponentAbbr || undefined);
  }, [data, stat, line, side, current]);

  const stats = useMemo(() => seriesStats(valuesFor(filteredGames, stat)), [filteredGames, stat]);
  const selectedEval = current?.evaluation ?? null;
  const projection = useMemo(() => {
    const model = selectedEval?.model ?? null;
    if (!model) return null;
    return {
      mean: model.mean,
      median: model.median,
      p10: model.p10,
      p90: model.p90,
      hitProbability: model.hitProbability,
      sample: model.sample,
    };
  }, [selectedEval]);

  if (error) return <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Live data unavailable. {error}</div>;
  if (!data) return <div className="text-sm text-muted">Loading player research…</div>;

  const min = Math.min(...data.games.map((g) => g.stats[stat] ?? 0), line || 0);
  const max = Math.max(...data.games.map((g) => g.stats[stat] ?? 0), line || 0);
  const todayGame =
    findGameFromMatchup(data.gamesToday, data.liveProp?.matchup) ??
    data.gamesToday.find((game) => game.home.abbr === data.player.team || game.away.abbr === data.player.team);
  const locked = todayGame ? isPregameLocked(todayGame.statusState, todayGame.completed) : false;
  const unit = fullPropMarket(null, stat);
  const unitShort = shortPropMarket(null, stat);

  const recent = data.games.slice(0, 10);
  const recentValues = recent.map((game) => game.stats[stat]).filter((value): value is number => typeof value === "number");
  const recentAvg = recentValues.length ? recentValues.reduce((sum, value) => sum + value, 0) / recentValues.length : null;
  const recentTotal = recentValues.reduce((sum, value) => sum + value, 0);
  let streak = 0;
  if (recentAvg != null) {
    const threshold = Math.round(recentAvg * 2) / 2;
    for (const game of data.games) {
      if ((game.stats[stat] ?? 0) > threshold) streak += 1;
      else break;
    }
  }
  const hits = recentAvg == null ? 0 : recentValues.filter((value) => value > Math.round(recentAvg * 2) / 2).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <Link href={`/props?league=${params.league}`} className="shrink-0 text-sm text-gold">
          ← Lines
        </Link>
        <SportsbookFilter />
      </div>
      {recentAvg != null && (
        <>
          <HeroAnswer
            answer={{
              league: params.league as LeagueId,
              question: data.player.name,
              source: "honeyhive",
              provenance: { kind: "LIVE", source: "ESPN game log" },
              answer: `${data.player.name} has averaged ${recentAvg.toFixed(1)} ${unit} over the last ${recentValues.length} games.`,
              emblem: { name: data.player.name, color: data.player.color, image: data.player.headshot },
              callout:
                streak >= 3
                  ? `Cleared ${Math.round(recentAvg * 2) / 2} ${unit} in ${streak} straight games`
                  : `Cleared ${Math.round(recentAvg * 2) / 2} ${unit} in ${hits} of last ${recentValues.length}`,
              columns: [],
              rows: [],
              hits: [],
            }}
          />
          <StatTable
            league={params.league as LeagueId}
            columns={[
              { key: "date", label: "Date" },
              { key: "opp", label: "Opp" },
              { key: "result", label: "Result" },
              { key: "stat", label: unitShort },
            ]}
            rows={recent.map((game) => ({
              id: game.eventId,
              label: `${game.atVs} ${game.opponentAbbr}`,
              sublabel: game.date.slice(0, 10),
              cells: {
                date: game.date.slice(0, 10),
                opp: game.opponentAbbr,
                result: `${game.result ?? ""} ${game.score ?? ""}`.trim() || "—",
                stat: game.stats[stat] == null ? "—" : String(game.stats[stat]),
              },
            }))}
            average={{ date: "", opp: "", result: "", stat: recentAvg.toFixed(1) }}
            total={{ date: "", opp: "", result: "", stat: String(recentTotal) }}
          />
        </>
      )}
      <div className="rounded-2xl border border-white/5 bg-surface p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 font-[family-name:var(--font-space)] text-2xl font-semibold">
              <PlayerHeadshot name={data.player.name} league={params.league as LeagueId} playerId={data.player.id} headshot={data.player.headshot} size={32} />
              {data.player.name}
            </h1>
            <p className="text-sm text-muted">
              {params.league.toUpperCase()} · {data.season ?? "Current season"} · {statDisplayLabel(stat, "full")}
            </p>
            <div className="mt-2">
              <BetSlipHint />
            </div>
            <div className="mt-2">
              <DeepStatSearch league={params.league} query={`${data.player.name} last 5 games`} />
            </div>
          </div>
          <div className="flex flex-row flex-wrap items-center gap-2 sm:flex-col sm:items-end">
            <ProvenanceBadge provenance={reply?.key === activeKey ? reply.payload.lineProvenance : data.lineProvenance} />
            <WatchlistButton
              league={params.league as LeagueId}
              kind="prop"
              title={`${data.player.name} ${stat} ${line}`}
              href={`/props/${params.league}/${params.id}?name=${encodeURIComponent(data.player.name)}&stat=${encodeURIComponent(stat)}&line=${line}`}
            />
            <FavoritePlayerStar player={{ league: params.league as LeagueId, id: params.id, name: data.player.name }} />
          </div>
        </div>
        {data.liveProp?.matchup && <p className="mt-2 text-sm text-muted">{data.liveProp.matchup}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {data.names.slice(0, 8).map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => {
                setStat(name);
                if (name === data.stat && data.line != null) {
                  setLine(data.line);
                  return;
                }
                const values = data.games.map((g) => g.stats[name]).filter((v): v is number => typeof v === "number");
                const sorted = [...values].sort((a, b) => a - b);
                const mid = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
                setLine(Math.round(mid * 2) / 2);
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${stat === name ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}
            >
              {shortStatLabel(name)}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {(["all", "home", "away", "h2h"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSplit(s)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${split === s ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}
            >
              {s === "h2h" ? "Head-to-Head" : s === "all" ? "All games" : s === "home" ? "Home" : "Away"}
            </button>
          ))}
          {[5, 10, 20, 99].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setWindowSize(n)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${windowSize === n ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}
            >
              {n === 99 ? "Season" : `Last ${n}`}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              const next = side === "over" ? "under" : "over";
              setSide(next);
              const posted = next === "under" ? data.liveProp?.under.line : data.liveProp?.over.line;
              if (posted != null) setLine(posted);
            }}
            className="rounded-full bg-surface-2 px-3 py-1 text-xs font-semibold text-muted"
          >
            Side: {side === "under" ? "Under" : "Over"}
          </button>
        </div>
        <div className="mt-4">
          <label className="text-xs text-muted">
            <TermLabel term="altLine">Try a different line</TermLabel>
          </label>
          <input
            type="range"
            min={Math.floor(min - 2)}
            max={Math.ceil(max + 2)}
            step={0.5}
            value={Number.isFinite(line) ? line : 0}
            onChange={(e) => setLine(Number(e.target.value))}
            className="mt-2 w-full accent-[#F5B301]"
          />
          <div className="text-sm">
            Line {Number.isFinite(line) ? line : "—"} · Avg {stats.average?.toFixed(1) ?? "—"} · Median {stats.median ?? "—"}
          </div>
          <ModelStrip
            projection={projection}
            kind="prop"
            compositeScore={current?.mode === "posted" ? selectedEval?.model?.compositeScore : null}
          />
          {current?.mode === "hypothetical" ? <p className="mt-2 text-xs font-semibold text-honey">Research only</p> : null}
          {selectedEval?.model ? (
            <p className="mt-2 text-xs text-muted">
              {selectedEval.model.eligibility} {selectedEval.model.availability}
              {selectedEval.marketReference ? ` · ${marketReferenceLabel(selectedEval.marketReference)}` : ""}
              {selectedEval.sampleUsed ? ` · ${selectedEval.sampleUsed === "l10" ? "Last 10 window" : "Season window"}` : ""}
              {current?.mode === "posted" && current.offer ? ` · ${current.offer.book} ${current.offer.odds}` : ""}
              {current?.mode === "posted" && !selectedEval.model.eligible ? " This player stays off ranked picks until workload and injury status are clear." : ""}
            </p>
          ) : current?.evaluation?.fallbackReason ? (
            <p className="mt-2 text-xs text-muted">{fallbackReasonLabel(current.evaluation.fallbackReason)}</p>
          ) : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {locked && todayGame ? (
            <PregameLock
              statusState={todayGame.statusState}
              completed={todayGame.completed}
              league={todayGame.league}
              eventId={todayGame.id}
              player={data.player.name}
            />
          ) : current?.mode === "posted" && current.offer && current.offer.side === side && current.line === line ? (
            <ParlayButton
              leg={{
                id: `${params.league}:${params.id}:${stat}:${side}:${line}`,
                league: params.league as LeagueId,
                kind: "prop",
                title: `${data.player.name} ${stat}`,
                matchup: data.liveProp?.matchup ?? data.player.name,
                selection: `${data.player.name} ${side === "under" ? "Under" : "Over"} ${line} ${unit}`,
                line,
                odds: current.offer.odds,
                book: current.offer.book,
                playerName: data.player.name,
                playerId: data.player.id,
                headshot: data.player.headshot,
                side,
                statType: stat,
                eventId: todayGame?.id,
                homeAbbr: todayGame?.home.abbr,
                awayAbbr: todayGame?.away.abbr,
              }}
            />
          ) : current?.mode === "hypothetical" ? (
            <p className="text-xs text-muted">Research only</p>
          ) : null}
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <HitPill label="Last 5" window={rates?.l5} />
          <HitPill label="Last 10" window={rates?.l10} />
          <HitPill label="Last 20" window={rates?.l20} />
          <HitPill label="Season" window={rates?.season} />
          <HitPill label="Head-to-Head" window={rates?.h2h} />
          <HitPill label="Home" window={rates?.home} />
          <HitPill label="Away" window={rates?.away} />
        </div>
        <div className="mt-4">
          <PropChart games={filteredGames} stat={stat} line={line} side={side} />
        </div>
      </div>
      <div className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="mb-2 font-semibold">Game log</h2>
        <div className="space-y-1 text-sm">
          {filteredGames.map((g) => (
            <div key={g.eventId} className="flex justify-between border-b border-white/5 py-1 text-muted">
              <span>
                {g.date.slice(0, 10)} {g.atVs} {g.opponentAbbr} {g.result} {g.score}
              </span>
              <span className="tabular text-text">{g.stats[stat] ?? "—"}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function PropDetailPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading player…</div>}>
      <PropDetailInner />
    </Suspense>
  );
}
