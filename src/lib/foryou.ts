import { findPlayerId, getPlayerGameLog, getPlayerPosition } from "./espn";
import { getBoardWithLines, getMlbResearchWithLines } from "./lines";
import { computeHitRates } from "./hit-rates";
import { nowIso, normalizeName } from "./http";
import { LEAGUE_MAP, MARKET_STAT } from "./leagues";
import { choosePlayerStat, resolveRole, statAllowed } from "./player-stats";
import { fullPropMarket } from "./pick-label";
import { getProps } from "./props";
import { deriveSignals, getSplits, matchSplitToGame } from "./splits";
import type { FavoritePlayer, FavoriteTeam, Favorites, Game, InsightCard, LeagueId } from "./types";

function teamMatches(game: Game, team: FavoriteTeam) {
  if (game.league !== team.league) return false;
  const ids = [game.home.id, game.away.id];
  const names = [game.home.name, game.away.name, game.home.abbr, game.away.abbr, game.home.shortName, game.away.shortName, game.home.nickname, game.away.nickname]
    .filter(Boolean)
    .map((value) => normalizeName(String(value)));
  return ids.includes(team.id) || names.includes(normalizeName(team.name)) || names.includes(normalizeName(team.abbr));
}

function tag(card: InsightCard, reason: string): InsightCard {
  return { ...card, reason, id: `${card.id}:${reason}` };
}

async function boardFor(league: LeagueId) {
  if (league === "mlb") {
    const current = await getBoardWithLines("mlb");
    if (current.offseason) return getMlbResearchWithLines();
    return current;
  }
  return getBoardWithLines(league);
}

async function cardsForGame(game: Game, reason: string): Promise<InsightCard[]> {
  const cards: InsightCard[] = [];
  cards.push(
    tag(
      {
        id: `${game.id}-matchup`,
        league: game.league,
        title: `${game.away.abbr} @ ${game.home.abbr}`,
        body: `${game.away.name} at ${game.home.name}. ${game.statusDetail || "Upcoming game"}. Open the game page for lines, public betting splits, and injuries.`,
        href: `/games/${game.league}/${game.id}`,
        tags: ["matchup"],
        provenance: { kind: "LIVE", source: "ESPN", fetchedAt: game.provenance.fetchedAt },
        matchup: `${game.away.abbr} @ ${game.home.abbr}`,
        startUtc: game.startUtc,
        eventId: game.id,
        homeAbbr: game.home.abbr,
        awayAbbr: game.away.abbr,
      },
      reason,
    ),
  );

  if (game.odds?.spreadAway?.openLine != null && game.odds.spreadAway.line != null) {
    const move = game.odds.spreadAway.line - game.odds.spreadAway.openLine;
    if (Math.abs(move) >= 1) {
      const open = game.odds.spreadAway.openLine;
      const close = game.odds.spreadAway.line;
      cards.push(
        tag(
          {
            id: `${game.id}-move`,
            league: game.league,
            title: `Line move: ${game.away.abbr} spread`,
            body: `${game.away.abbr} opened ${open > 0 ? "+" : ""}${open} and is now ${close > 0 ? "+" : ""}${close} (${game.odds.provider}).`,
            href: `/games/${game.league}/${game.id}`,
            tags: ["line-move"],
            provenance: { kind: "LIVE", source: "ESPN / DraftKings", fetchedAt: game.provenance.fetchedAt },
            matchup: `${game.away.abbr} @ ${game.home.abbr}`,
            startUtc: game.startUtc,
            eventId: game.id,
            homeAbbr: game.home.abbr,
            awayAbbr: game.away.abbr,
            kind: "spread",
            side: game.away.abbr,
            line: close,
            odds: game.odds.spreadAway.odds ?? null,
            pickLabel: `${game.away.abbr} ${close > 0 ? "+" : ""}${close}`,
            book: game.odds.provider ?? null,
          },
          reason,
        ),
      );
    }
  }

  try {
    const splits = await getSplits(game.league);
    const split = matchSplitToGame(game, splits.games);
    const signals = deriveSignals(game, split);
    const featured =
      signals.find((s) => s.type === "SHARP_DIVERGENCE") ??
      signals.find((s) => s.type === "REVERSE_LINE_MOVE") ??
      signals.find((s) => s.type === "STEAM") ??
      signals[0];
    if (featured) {
      cards.push(
        tag(
          {
            id: `${game.id}-${featured.type}-${featured.market}`,
            league: game.league,
            title: `${featured.label}: ${game.away.abbr} @ ${game.home.abbr}`,
            body: featured.detail,
            href: `/games/${game.league}/${game.id}`,
            tags: [featured.type, "splits"],
            provenance: { kind: "MODEL", source: "HoneyHive", fetchedAt: nowIso(), note: "Derived from live splits and ESPN lines" },
            matchup: `${game.away.abbr} @ ${game.home.abbr}`,
            startUtc: game.startUtc,
            eventId: game.id,
            homeAbbr: game.home.abbr,
            awayAbbr: game.away.abbr,
          },
          reason,
        ),
      );
    }
  } catch {
    // splits optional
  }
  return cards;
}

async function cardsForPlayer(player: FavoritePlayer): Promise<InsightCard[]> {
  const reason = `★ ${player.name}`;
  const cards: InsightCard[] = [];
  try {
    const playerId = player.id && !player.id.startsWith("name:") ? player.id : await findPlayerId(player.league, player.name);
    const position = playerId ? await getPlayerPosition(player.league, playerId).catch(() => null) : null;
    const logForRole = playerId ? await getPlayerGameLog(player.league, playerId).catch(() => null) : null;
    const role = resolveRole(player.league, position, logForRole?.games ?? []);
    const chosen = choosePlayerStat(player.league, role, "", logForRole?.games ?? []);
    const markets = LEAGUE_MAP[player.league].propMarkets.filter((item) => statAllowed(role, item.stat));
    const market = markets.find((item) => item.stat === chosen.stat) ?? markets[0] ?? LEAGUE_MAP[player.league].propMarkets[0];
    const props = await getProps(player.league, market.key);
    const row = props.rows.find((item) => normalizeName(item.playerName) === normalizeName(player.name));
    if (!playerId) {
      if (row) {
        cards.push({
          id: `${player.league}-${player.name}-prop`,
          league: player.league,
          title: `${player.name} ${fullPropMarket(row.market, row.marketKey)}`,
          body: `${player.name} has a posted ${fullPropMarket(row.market, row.marketKey)} line of ${row.over.line ?? row.under.line ?? "—"}. Open Props to see recent hit rates.`,
          href: `/props?league=${player.league}&q=${encodeURIComponent(player.name)}`,
          tags: ["prop"],
          provenance: row.provenance,
          reason,
        });
      }
      return cards;
    }
    const log = logForRole ?? (await getPlayerGameLog(player.league, playerId));
    const line = row?.over.line ?? row?.under.line ?? null;
    const stat = row ? MARKET_STAT[row.marketKey] ?? MARKET_STAT[row.market] ?? MARKET_STAT[market.key] ?? market.stat : chosen.stat;
    if (line != null) {
      const rates = computeHitRates(log.games, stat, line, "over");
      cards.push({
        id: `${playerId}-hit-rate`,
        league: player.league,
        title: `${player.name} ${row?.market ?? market.label} Over ${line}`,
        body: `${player.name} has cleared ${line} in ${rates.l10.hits} of the last ${rates.l10.total} games. That is a Last 10 hit rate of ${rates.l10.pct ?? "—"}%.`,
            href: `/props/${player.league}/${playerId}?stat=${encodeURIComponent(stat)}&line=${line}&name=${encodeURIComponent(player.name)}`,
        tags: ["hit-rate", "prop"],
        provenance: { kind: "MODEL", source: "HoneyHive + ESPN game log", fetchedAt: nowIso() },
        reason,
        playerName: player.name,
        playerId,
        headshot: row?.headshot,
        matchup: row?.matchup,
        pickLabel: `Over ${line}`,
        hitPct: rates.l10.pct,
        line,
        odds: row?.over.odds ?? null,
        side: "over",
        statType: row?.marketKey ?? market.key,
        book: row?.over.book ?? null,
        kind: "prop",
      });
    } else {
      cards.push({
        id: `${playerId}-log`,
        league: player.league,
        title: `${player.name} recent games`,
        body: `Open ${player.name}'s game log to review recent stats, home/away splits, and head-to-head history.`,
        href: `/props/${player.league}/${playerId}?name=${encodeURIComponent(player.name)}`,
        tags: ["player"],
        provenance: { kind: "LIVE", source: "ESPN", fetchedAt: nowIso() },
        reason,
      });
    }
  } catch {
    cards.push({
      id: `${player.league}-${player.name}-fallback`,
      league: player.league,
      title: `${player.name}`,
      body: `Open ${player.name}'s player page to review recent games and hit rates.`,
      href: player.id && !player.id.startsWith("name:")
        ? `/props/${player.league}/${player.id}?name=${encodeURIComponent(player.name)}`
        : `/props?league=${player.league}&q=${encodeURIComponent(player.name)}`,
      tags: ["player"],
      provenance: { kind: "LIVE", source: "ESPN", fetchedAt: nowIso() },
      reason,
    });
  }
  return cards;
}

export async function buildForYou(favorites: Favorites): Promise<InsightCard[]> {
  const cards: InsightCard[] = [];
  const sports = favorites.sports.length ? favorites.sports : [];
  const teamLeagues = [...new Set(favorites.teams.map((team) => team.league))];
  const playerLeagues = [...new Set(favorites.players.map((player) => player.league))];
  const leagues = [...new Set([...sports, ...teamLeagues, ...playerLeagues])];

  const boards = await Promise.all(leagues.map(async (league) => ({ league, board: await boardFor(league).catch(() => null) })));

  const teamGroups = await Promise.all(
    favorites.teams.slice(0, 8).map(async (team) => {
      const board = boards.find((item) => item.league === team.league)?.board;
      const games = board?.games.filter((game) => teamMatches(game, team)).slice(0, 2) ?? [];
      if (!games.length) {
        return [
          {
            id: `${team.league}-${team.id}-note`,
            league: team.league,
            title: `${team.name} is on your favorites`,
            body: `No live ${team.league.toUpperCase()} game for ${team.name} is posted right now. Check Games for the next matchup.`,
            href: `/games?league=${team.league}&q=${encodeURIComponent(team.abbr || team.name)}`,
            tags: ["favorite-team"],
            provenance: { kind: "LIVE", source: "ESPN", fetchedAt: nowIso() },
            reason: `★ ${team.abbr || team.name}`,
          } satisfies InsightCard,
        ];
      }
      const groups = await Promise.all(games.map((game) => cardsForGame(game, `★ ${team.abbr || team.name}`)));
      return groups.flat();
    }),
  );
  cards.push(...teamGroups.flat());

  const playerGroups = await Promise.all(favorites.players.slice(0, 6).map((player) => cardsForPlayer(player)));
  cards.push(...playerGroups.flat());

  for (const sport of sports) {
    const board = boards.find((item) => item.league === sport)?.board;
    if (!board) continue;
    if (sport === "mlb") {
      const current = await getBoardWithLines("mlb").catch(() => null);
      if (current?.offseason) {
        cards.push({
          id: "mlb-offseason-foryou",
          league: "mlb",
          title: "MLB is in the offseason",
          body: "Live MLB games, props, and public splits are paused. You can still research 2026 player game logs and last-season results.",
          href: "/games?league=mlb",
          tags: ["offseason"],
          provenance: { kind: "LIVE", source: "ESPN", fetchedAt: current.fetchedAt },
          reason: "★ MLB",
        });
        continue;
      }
    }
    for (const game of board.games.slice(0, 4)) {
      cards.push(...(await cardsForGame(game, `★ ${sport.toUpperCase()}`)));
    }
  }

  const seen = new Set<string>();
  return cards.filter((card) => {
    const key = `${card.href}:${card.title}:${card.reason ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 40);
}
