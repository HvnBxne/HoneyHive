"use client";

import Link from "next/link";
import { LineSourceBadge, SignalBadgeTip } from "./Badges";
import { DeepStatSearch } from "./DeepStatSearch";
import { FavoriteTeamStar } from "./FavoriteStar";
import { LineSummary } from "./LineSummary";
import { LiveBadge } from "./LiveBadge";
import { LivePlayerProps } from "./LivePlayerProps";
import { ParlayButton } from "./ParlayButton";
import { PlayerHeadshot } from "./PlayerHeadshot";
import { SplitPanel } from "./SplitPanel";
import { TeamScoreboard } from "./TeamScoreboard";
import { formatWhen } from "@/lib/client";
import { americanToImplied, formatOdds } from "@/lib/http";
import { findGameFromMatchup } from "@/lib/pick-legs";
import { fullPropMarket, shortPropMarket, signedLine } from "@/lib/pick-label";
import { propSideView, type SidedPropRow } from "@/lib/prop-side";
import { uniqueSignals } from "@/lib/signal-utils";
import type { ParlayLeg } from "@/lib/parlay";
import type { Game, LiveGameCard, LivePick, OverviewPick, SplitGame, SplitSignal } from "@/lib/types";

type GameRow = Game & { split?: SplitGame | null; signals?: SplitSignal[] };
type PropHitRow = SidedPropRow;

type LegCard = {
  key: string;
  title: string;
  leg: ParlayLeg | null;
  hit: number | null;
  hitLabel: string;
  why: string;
  playerName?: string;
  playerId?: string;
  headshot?: string;
};

function propStatKey(stat?: string | null) {
  const key = (stat ?? "").toLowerCase();
  if (key === "touchdowns" || key === "anytimetouchdowns") return "td";
  if (key === "passing-tds" || key === "passingtouchdowns") return "ptd";
  return key;
}

function shortWhy(text: string) {
  const sentence = text.split(/(?<=\.)\s/)[0] ?? text;
  return sentence.length > 140 ? `${sentence.slice(0, 137).trim()}…` : sentence;
}

function impliedHit(odds?: number | null) {
  if (odds == null || !Number.isFinite(odds) || odds === 0) return null;
  return Math.round(americanToImplied(odds) * 1000) / 10;
}

function splitWhy(split: SplitGame | null | undefined, market: "spread" | "total" | "moneyline", side: string) {
  const block = split?.markets.find((item) => item.market === market);
  const row = block?.sides.find((item) => item.side === side || item.label.toLowerCase().includes(side.toLowerCase()));
  if (row?.moneyPct != null && row.betsPct != null && row.moneyPct - row.betsPct >= 8) {
    return `Bigger bets are backing this side more than the crowd (${Math.round(row.moneyPct)}% of the money).`;
  }
  if (row?.moneyPct != null) return `${Math.round(row.moneyPct)}% of the money is on this side.`;
  return "";
}

function fillHit(leg: LegCard): LegCard {
  if (leg.hit != null) return leg;
  const implied = impliedHit(leg.leg?.odds);
  if (implied == null) return leg;
  return { ...leg, hit: implied, hitLabel: "Hit" };
}

function marketLegs(game: GameRow): LegCard[] {
  if (game.statusState === "post" || game.completed || !game.odds) return [];
  const live = game.statusState === "in";
  const matchup = `${game.away.abbr} @ ${game.home.abbr}`;
  const book = game.odds.provider;
  const shared = {
    league: game.league,
    title: matchup,
    matchup,
    href: `/games/${game.league}/${game.id}`,
    eventId: game.id,
    homeAbbr: game.home.abbr,
    awayAbbr: game.away.abbr,
    live,
    book,
  };
  const odds = game.odds;
  const legs: LegCard[] = [];
  const push = (
    key: string,
    title: string,
    leg: ParlayLeg | null,
    why: string,
    market: "spread" | "total" | "moneyline",
    splitSide: string,
  ) => {
    const splitLine = splitWhy(game.split, market, splitSide);
    legs.push({
      key,
      title,
      leg,
      hit: null,
      hitLabel: "Hit",
      why: splitLine || why,
    });
  };
  if (odds.spreadAway?.line != null && odds.spreadAway.odds != null) {
    const title = `${live ? "Live " : ""}${game.away.abbr} ${signedLine(odds.spreadAway.line)}`;
    push(
      `spread:${game.away.abbr}`,
      title,
      { ...shared, id: `${game.id}:spread:away`, kind: "spread", selection: title, line: odds.spreadAway.line, odds: odds.spreadAway.odds, side: game.away.abbr },
      live
        ? `Live ${game.away.abbr} spread is ${signedLine(odds.spreadAway.line)} at ${formatOdds(odds.spreadAway.odds)}.`
        : `${game.away.abbr} is ${signedLine(odds.spreadAway.line)} at ${formatOdds(odds.spreadAway.odds)}.`,
      "spread",
      "away",
    );
  }
  if (odds.spreadHome?.line != null && odds.spreadHome.odds != null) {
    const title = `${live ? "Live " : ""}${game.home.abbr} ${signedLine(odds.spreadHome.line)}`;
    push(
      `spread:${game.home.abbr}`,
      title,
      { ...shared, id: `${game.id}:spread:home`, kind: "spread", selection: title, line: odds.spreadHome.line, odds: odds.spreadHome.odds, side: game.home.abbr },
      live
        ? `Live ${game.home.abbr} spread is ${signedLine(odds.spreadHome.line)} at ${formatOdds(odds.spreadHome.odds)}.`
        : `${game.home.abbr} is ${signedLine(odds.spreadHome.line)} at ${formatOdds(odds.spreadHome.odds)}.`,
      "spread",
      "home",
    );
  }
  if (odds.total != null && odds.over?.odds != null) {
    const title = `${live ? "Live " : ""}Over ${odds.total}`;
    push(
      "total:over",
      title,
      { ...shared, id: `${game.id}:total:over`, kind: "total", selection: title, line: odds.total, odds: odds.over.odds, side: "over" },
      live ? `Live pace is working against a ${odds.total} total.` : `The posted total is ${odds.total}.`,
      "total",
      "over",
    );
  }
  if (odds.total != null && odds.under?.odds != null) {
    const title = `${live ? "Live " : ""}Under ${odds.total}`;
    push(
      "total:under",
      title,
      { ...shared, id: `${game.id}:total:under`, kind: "total", selection: title, line: odds.total, odds: odds.under.odds, side: "under" },
      live ? `Live pace is working against a ${odds.total} total.` : `The posted total is ${odds.total}.`,
      "total",
      "under",
    );
  }
  if (odds.mlAway?.odds != null) {
    const title = `${live ? "Live " : ""}${game.away.abbr} ML`;
    push(
      `moneyline:${game.away.abbr}`,
      title,
      { ...shared, id: `${game.id}:ml:away`, kind: "moneyline", selection: title, odds: odds.mlAway.odds, side: game.away.abbr },
      live ? `Live ${game.away.abbr} moneyline is ${formatOdds(odds.mlAway.odds)}.` : `${game.away.abbr} moneyline is ${formatOdds(odds.mlAway.odds)}.`,
      "moneyline",
      "away",
    );
  }
  if (odds.mlHome?.odds != null) {
    const title = `${live ? "Live " : ""}${game.home.abbr} ML`;
    push(
      `moneyline:${game.home.abbr}`,
      title,
      { ...shared, id: `${game.id}:ml:home`, kind: "moneyline", selection: title, odds: odds.mlHome.odds, side: game.home.abbr },
      live ? `Live ${game.home.abbr} moneyline is ${formatOdds(odds.mlHome.odds)}.` : `${game.home.abbr} moneyline is ${formatOdds(odds.mlHome.odds)}.`,
      "moneyline",
      "home",
    );
  }
  return legs;
}

function propHit(row: PropHitRow, side: "over" | "under") {
  const view = propSideView(row, side);
  const model = view.model?.hitProbability;
  const historical = view.hitRates?.l10.pct ?? view.hitRates?.season.pct ?? null;
  if (typeof model === "number" && Number.isFinite(model)) return { hit: model, hitLabel: "Model Hit Chance" };
  if (historical != null) return { hit: historical, hitLabel: "Hit" };
  return { hit: null as number | null, hitLabel: "Hit" };
}

function propWhy(row: PropHitRow, side: "over" | "under", line: number) {
  const window = propSideView(row, side).hitRates?.l10;
  if (window && window.total > 0 && window.pct != null) {
    if (side === "over") return `${row.playerName} cleared ${line} in ${window.hits} of the last ${window.total} games.`;
    return `${row.playerName} stayed under ${line} in ${window.hits} of the last ${window.total} games.`;
  }
  return `${row.playerName} has a posted ${fullPropMarket(row.market, row.marketKey)} line of ${line}.`;
}

function propLegs(game: Game, rows: PropHitRow[]): LegCard[] {
  if (game.statusState === "post" || game.completed) return [];
  const matchup = `${game.away.abbr} @ ${game.home.abbr}`;
  const legs: LegCard[] = [];
  for (const row of rows) {
    if (!findGameFromMatchup([game], row.matchup)) continue;
    const sides: { side: "over" | "under"; line: number | null; odds: number | null; book: string | null }[] = [
      { side: "over", line: row.over.line, odds: row.over.odds, book: row.over.book },
      { side: "under", line: row.under.line, odds: row.under.odds, book: row.under.book },
    ];
    for (const side of sides) {
      if (side.line == null || side.odds == null) continue;
      const unit = shortPropMarket(row.market, row.marketKey);
      const title =
        row.marketKey === "touchdowns"
          ? `${row.playerName} Anytime TD`
          : `${row.playerName} ${side.side === "over" ? "Over" : "Under"} ${side.line} ${unit}`;
      const chance = propHit(row, side.side);
      legs.push({
        key: `prop:${row.playerName.toLowerCase()}:${propStatKey(row.marketKey)}:${side.side}`,
        title,
        leg: {
          id: `${game.id}:prop:${row.id}:${side.side}`,
          league: game.league,
          kind: "prop",
          title: `${row.playerName} ${fullPropMarket(row.market, row.marketKey)}`,
          matchup,
          selection: title,
          line: side.line,
          odds: side.odds,
          playerName: row.playerName,
          playerId: row.espnPlayerId,
          headshot: row.headshot,
          href: row.espnPlayerId ? `/props/${game.league}/${row.espnPlayerId}` : `/games/${game.league}/${game.id}`,
          side: side.side,
          statType: row.marketKey,
          eventId: game.id,
          homeAbbr: game.home.abbr,
          awayAbbr: game.away.abbr,
          book: side.book,
        },
        hit: chance.hit,
        hitLabel: chance.hitLabel,
        why: propWhy(row, side.side, side.line),
        playerName: row.playerName,
        playerId: row.espnPlayerId,
        headshot: row.headshot,
      });
    }
  }
  return legs;
}

function applyOverview(legs: LegCard[], picks: OverviewPick[]) {
  return legs.map((leg) => {
    const match = picks.find((pick) => {
      if (leg.leg?.kind === "prop") {
        return pick.kind === "prop" && pick.playerName === leg.playerName && pick.side === leg.leg.side && (pick.statType === leg.leg.statType || pick.label.includes(leg.playerName ?? ""));
      }
      return pick.kind === leg.leg?.kind && pick.side === leg.leg?.side;
    });
    if (!match) return leg;
    const model = match.projection?.hitProbability;
    return {
      ...leg,
      hit: model ?? match.hitRate.pct ?? leg.hit,
      hitLabel: model != null ? "Model Hit Chance" : "Hit",
      why: shortWhy(match.why || leg.why),
      headshot: leg.headshot ?? match.headshot,
      playerId: leg.playerId ?? match.playerId,
    };
  });
}

function applyLive(legs: LegCard[], picks: LivePick[], liveCard?: LiveGameCard | null) {
  const next = [...legs];
  for (const pick of picks) {
    const side = (pick.side ?? "").toLowerCase();
    const key =
      pick.kind === "prop"
        ? `prop:${(pick.playerName ?? "").toLowerCase()}:${propStatKey(pick.statType)}:${side === "under" ? "under" : "over"}`
        : `${pick.kind}:${pick.kind === "total" ? side : pick.side}`;
    const existing = next.find((leg) => leg.key === key);
    const win =
      pick.kind !== "prop" && pick.kind !== "total" && liveCard
        ? pick.side === liveCard.game.home.abbr
          ? liveCard.winProbHome
          : liveCard.winProbAway
        : null;
    const hit = win == null ? null : Math.round(win * 1000) / 10;
    if (existing) {
      existing.why = shortWhy(pick.why || existing.why);
      if (hit != null) {
        existing.hit = hit;
        existing.hitLabel = "Live win chance";
      } else if (existing.hit == null && pick.score) {
        existing.hit = Math.round(pick.score);
        existing.hitLabel = pick.kind === "total" || pick.kind === "prop" ? "Live pace" : "Live lean";
      }
      continue;
    }
    if (pick.odds == null || (pick.kind !== "moneyline" && pick.line == null)) continue;
    next.push({
      key,
      title: pick.selection,
      leg: {
        id: pick.id,
        league: pick.league,
        kind: pick.kind,
        title: pick.title,
        matchup: pick.matchup,
        selection: pick.selection,
        line: pick.line,
        odds: pick.odds,
        playerName: pick.playerName,
        playerId: pick.playerId ?? pick.espnPlayerId,
        headshot: pick.headshot,
        eventId: pick.eventId,
        side: pick.side,
        statType: pick.statType,
        homeAbbr: pick.homeAbbr,
        awayAbbr: pick.awayAbbr,
        href: `/games/${pick.league}/${pick.eventId}`,
        live: true,
        book: pick.book ?? liveCard?.game.odds?.provider,
      },
      hit: hit ?? Math.round(pick.score),
      hitLabel: hit != null ? "Live win chance" : pick.kind === "prop" || pick.kind === "total" ? "Live pace" : "Live lean",
      why: shortWhy(pick.why),
      playerName: pick.playerName,
      playerId: pick.playerId ?? pick.espnPlayerId,
      headshot: pick.headshot,
    });
  }
  const seen = new Set<string>();
  return next.filter((leg) => {
    if (seen.has(leg.key)) return false;
    seen.add(leg.key);
    return true;
  });
}

export function buildGameLegs({
  game,
  props,
  overviewPicks,
  livePicks,
  liveCard,
}: {
  game: GameRow;
  props: PropHitRow[];
  overviewPicks: OverviewPick[];
  livePicks: LivePick[];
  liveCard?: LiveGameCard | null;
}) {
  const base = [...marketLegs(game), ...propLegs(game, props)];
  const withOverview = applyOverview(base, overviewPicks.filter((pick) => pick.eventId === game.id));
  const legs = game.statusState === "in" ? applyLive(withOverview, livePicks, liveCard) : withOverview;
  const seen = new Set<string>();
  return legs
    .filter((leg) => {
      if (seen.has(leg.key)) return false;
      seen.add(leg.key);
      return Boolean(leg.leg);
    })
    .map(fillHit);
}

export function GameSlateCard({
  game,
  expanded,
  onToggle,
  legs,
  legsLoading,
  livePicks = [],
}: {
  game: GameRow;
  expanded: boolean;
  onToggle: () => void;
  legs: LegCard[];
  legsLoading: boolean;
  livePicks?: LivePick[];
}) {
  const live = game.statusState === "in";
  const final = game.statusState === "post" || game.completed;
  const status = live ? game.statusDetail || "Live" : final ? "Final" : formatWhen(game.startUtc);
  const visibleLegs = live ? legs.filter((leg) => leg.leg?.kind !== "prop") : legs;
  return (
    <article className={`rounded-2xl border bg-surface p-3 ${live ? "border-miss/40" : "border-white/5"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/games/${game.league}/${game.id}`} className="text-base font-semibold tracking-tight hover:text-gold">
              {game.away.abbr} @ {game.home.abbr}
            </Link>
            {live ? <LiveBadge /> : null}
            {final ? <span className="text-[10px] font-bold uppercase tracking-wide text-muted">Final</span> : null}
          </div>
          <div className="mt-0.5 text-xs font-medium tabular-nums text-muted">{status}</div>
        </div>
        <div className="shrink-0">
          <LineSourceBadge label={game.odds?.lineLabel ?? game.odds?.provider ?? game.provenance.source} />
        </div>
      </div>
      <TeamScoreboard game={game} />
      <LineSummary game={game} compact />
      {expanded ? (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap gap-2">
            <FavoriteTeamStar team={{ league: game.league, id: game.away.id, name: game.away.name, abbr: game.away.abbr }} />
            <FavoriteTeamStar team={{ league: game.league, id: game.home.id, name: game.home.name, abbr: game.home.abbr }} />
            <DeepStatSearch league={game.league} query={`${game.away.shortName || game.away.abbr} vs ${game.home.shortName || game.home.abbr}`} label="Ask HoneyHive" />
          </div>
          {legsLoading ? <div className="text-xs text-muted">Loading picks and hit chances…</div> : null}
          {live ? <LivePlayerProps picks={livePicks} game={game} /> : null}
          {visibleLegs.map((leg) => (
            <div key={leg.key} className="rounded-xl border border-white/10 bg-surface-2 px-3 py-2">
              <div className="flex items-start gap-2">
                {leg.playerName ? (
                  <PlayerHeadshot name={leg.playerName} league={game.league} playerId={leg.playerId} headshot={leg.headshot} />
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold tracking-tight">{leg.title}</span>
                    {leg.hit != null ? (
                      <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold tabular-nums text-honey">
                        {Math.round(leg.hit)}% {leg.hitLabel}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs leading-4 text-muted">{leg.why}</p>
                  {leg.leg ? (
                    <div className="mt-2">
                      <ParlayButton compact leg={leg.leg} />
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          ))}
          {!legsLoading && !visibleLegs.length && !(live && livePicks.some((pick) => pick.kind === "prop")) && !final ? (
            <div className="text-xs text-muted">No posted lines are available for this game right now.</div>
          ) : null}
          {!!game.signals?.length && (
            <div className="flex flex-wrap items-center gap-2">
              {uniqueSignals(game.signals).map((signal) => (
                <SignalBadgeTip key={`${signal.type}-${signal.market}`} signal={signal} />
              ))}
            </div>
          )}
          {game.split ? <SplitPanel split={game.split} signals={game.signals} compact /> : null}
        </div>
      ) : null}
      <button
        type="button"
        onClick={onToggle}
        className="mt-2 flex w-full items-center justify-center gap-1 rounded-full bg-surface-2 px-3 py-2 text-xs font-semibold text-honey"
      >
        {expanded ? "Hide details ▴" : "Show picks & details ▾"}
      </button>
    </article>
  );
}
