import { getGameSummary, getMlbResearchSlate, getScoreboard } from "./espn";
import { cached, nowIso, parseAmerican, parseLine } from "./http";
import { loadSnapshot, findSnapshotGame, snapshotLeague } from "./snapshot";
import { getDkMovement, getDraftKingsSplits, matchSplitToGame } from "./splits";
import type { Game, GameOdds, LeagueId, LineKind, MarketLine, SplitGame } from "./types";

const LINES_TTL = 90_000;

export function hasUsableOdds(odds?: GameOdds | null) {
  if (!odds) return false;
  return (
    odds.spreadAway?.line != null ||
    odds.spreadHome?.line != null ||
    odds.total != null ||
    odds.mlAway?.odds != null ||
    odds.mlHome?.odds != null ||
    Boolean(odds.details)
  );
}

function lineKindFor(game: Game, liveAvailable = false): LineKind {
  if (game.statusState === "in" && liveAvailable) return "live";
  if (game.statusState === "in" || game.statusState === "post" || game.completed) return "closing";
  return "pregame";
}

function kindLabel(kind: LineKind) {
  if (kind === "live") return "Live";
  if (kind === "closing") return "Closing Line";
  return "Pre-Game";
}

export function withLineLabel(game: Game, odds: GameOdds, source: string, kind?: LineKind): GameOdds {
  const lineKind = kind ?? odds.lineKind ?? lineKindFor(game);
  return {
    ...odds,
    provider: odds.provider || source,
    lineKind,
    lineLabel: `${kindLabel(lineKind)} · ${source}`,
    details: odds.details ?? formatSpreadDetails(game, odds),
  };
}

function formatSpreadDetails(game: Game, odds: GameOdds) {
  const away = odds.spreadAway?.line;
  const home = odds.spreadHome?.line;
  if (away != null && away < 0) return `${game.away.abbr} ${away}`;
  if (home != null && home < 0) return `${game.home.abbr} ${home}`;
  if (away === 0 || home === 0) return "PK";
  if (away != null) return `${game.away.abbr} ${away > 0 ? "+" : ""}${away}`;
  return undefined;
}

function mergeOdds(primary: GameOdds | null | undefined, fallback: GameOdds | null | undefined): GameOdds | null {
  if (!primary) return fallback ?? null;
  if (!fallback) return primary;
  return {
    ...fallback,
    ...primary,
    details: primary.details ?? fallback.details,
    spreadHome: primary.spreadHome?.line != null || primary.spreadHome?.odds != null ? primary.spreadHome : fallback.spreadHome,
    spreadAway: primary.spreadAway?.line != null || primary.spreadAway?.odds != null ? primary.spreadAway : fallback.spreadAway,
    total: primary.total ?? fallback.total,
    over: primary.over?.line != null || primary.over?.odds != null ? primary.over : fallback.over,
    under: primary.under?.line != null || primary.under?.odds != null ? primary.under : fallback.under,
    mlHome: primary.mlHome?.odds != null ? primary.mlHome : fallback.mlHome,
    mlAway: primary.mlAway?.odds != null ? primary.mlAway : fallback.mlAway,
    provider: primary.provider || fallback.provider,
  };
}

function sideLine(line?: number | null, odds?: number | null, openLine?: number | null, openOdds?: number | null): MarketLine {
  return { line: line ?? null, odds: odds ?? null, openLine: openLine ?? null, openOdds: openOdds ?? null };
}

function pickcenterSide(node: unknown, field: "close" | "open" | "live") {
  if (!node || typeof node !== "object") return { line: null as number | null, odds: null as number | null };
  const obj = node as Record<string, { line?: string; odds?: string } | undefined>;
  const chosen = obj[field] ?? (field === "close" ? obj.current : undefined);
  return {
    line: parseLine(chosen?.line),
    odds: parseAmerican(chosen?.odds),
  };
}

export function oddsFromPickcenter(game: Game, pickcenter: Record<string, unknown> | null | undefined): GameOdds | null {
  if (!pickcenter) return null;
  const started = game.statusState === "in" || game.statusState === "post" || game.completed;
  const field = started ? "close" : "close";
  const spread = pickcenter.pointSpread as { home?: unknown; away?: unknown } | undefined;
  const total = pickcenter.total as { over?: unknown; under?: unknown } | undefined;
  const moneyline = pickcenter.moneyline as { home?: unknown; away?: unknown } | undefined;
  const homeSpread = pickcenterSide(spread?.home, field);
  const awaySpread = pickcenterSide(spread?.away, field);
  const over = pickcenterSide(total?.over, field);
  const under = pickcenterSide(total?.under, field);
  const homeMl = pickcenterSide(moneyline?.home, field);
  const awayMl = pickcenterSide(moneyline?.away, field);
  const homeOpenSpread = pickcenterSide(spread?.home, "open");
  const awayOpenSpread = pickcenterSide(spread?.away, "open");
  const overOpen = pickcenterSide(total?.over, "open");
  const underOpen = pickcenterSide(total?.under, "open");
  const homeOpenMl = pickcenterSide(moneyline?.home, "open");
  const awayOpenMl = pickcenterSide(moneyline?.away, "open");

  const odds: GameOdds = {
    provider: String((pickcenter.provider as { name?: string } | undefined)?.name ?? "DraftKings"),
    details: typeof pickcenter.details === "string" ? pickcenter.details : undefined,
    spreadHome: sideLine(homeSpread.line, homeSpread.odds, homeOpenSpread.line, homeOpenSpread.odds),
    spreadAway: sideLine(awaySpread.line, awaySpread.odds, awayOpenSpread.line, awayOpenSpread.odds),
    total: over.line ?? (typeof pickcenter.overUnder === "number" ? pickcenter.overUnder : parseLine(pickcenter.overUnder as string)),
    over: sideLine(over.line ?? (typeof pickcenter.overUnder === "number" ? pickcenter.overUnder : null), over.odds ?? parseAmerican(pickcenter.overOdds as number), overOpen.line, overOpen.odds),
    under: sideLine(under.line ?? (typeof pickcenter.overUnder === "number" ? pickcenter.overUnder : null), under.odds ?? parseAmerican(pickcenter.underOdds as number), underOpen.line, underOpen.odds),
    mlHome: sideLine(null, homeMl.odds ?? parseAmerican((pickcenter.homeTeamOdds as { moneyLine?: number } | undefined)?.moneyLine), null, homeOpenMl.odds),
    mlAway: sideLine(null, awayMl.odds ?? parseAmerican((pickcenter.awayTeamOdds as { moneyLine?: number } | undefined)?.moneyLine), null, awayOpenMl.odds),
  };

  return hasUsableOdds(odds) ? odds : null;
}

function headerPoint(node: unknown, key: "open" | "close" | "current") {
  if (!node || typeof node !== "object") return { line: null as number | null, odds: null as number | null, ml: null as number | null };
  const block = (node as Record<string, unknown>)[key] as
    | {
        pointSpread?: { american?: string };
        spread?: { american?: string };
        moneyLine?: { american?: string };
      }
    | undefined;
  return {
    line: parseLine(block?.pointSpread?.american),
    odds: parseAmerican(block?.spread?.american),
    ml: parseAmerican(block?.moneyLine?.american),
  };
}

export function oddsFromHeader(game: Game, headerOdds: unknown): GameOdds | null {
  const raw = Array.isArray(headerOdds) ? headerOdds[0] : headerOdds;
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { awayTeamOdds?: unknown; homeTeamOdds?: unknown };
  const started = game.statusState !== "pre";
  const key = started ? "close" : "current";
  const away = headerPoint(obj.awayTeamOdds, key);
  const home = headerPoint(obj.homeTeamOdds, key);
  const awayOpen = headerPoint(obj.awayTeamOdds, "open");
  const homeOpen = headerPoint(obj.homeTeamOdds, "open");
  const odds: GameOdds = {
    provider: "DraftKings",
    spreadAway: sideLine(away.line, away.odds, awayOpen.line, awayOpen.odds),
    spreadHome: sideLine(home.line, home.odds, homeOpen.line, homeOpen.odds),
    mlAway: sideLine(null, away.ml, null, awayOpen.ml),
    mlHome: sideLine(null, home.ml, null, homeOpen.ml),
  };
  return hasUsableOdds(odds) ? odds : null;
}

function anOutcomes(split: SplitGame | undefined, market: "spread" | "total" | "moneyline") {
  return split?.markets.find((m) => m.market === market)?.sides ?? [];
}

export function oddsFromSplit(game: Game, split: SplitGame | undefined, source: string): GameOdds | null {
  if (!split) return null;
  const spread = anOutcomes(split, "spread");
  const total = anOutcomes(split, "total");
  const ml = anOutcomes(split, "moneyline");
  const awaySpread = spread.find((s) => s.side === "away");
  const homeSpread = spread.find((s) => s.side === "home");
  const over = total.find((s) => s.side === "over");
  const under = total.find((s) => s.side === "under");
  const awayMl = ml.find((s) => s.side === "away");
  const homeMl = ml.find((s) => s.side === "home");
  const odds: GameOdds = {
    provider: source,
    spreadAway: sideLine(awaySpread?.line, awaySpread?.price),
    spreadHome: sideLine(homeSpread?.line, homeSpread?.price),
    total: over?.line ?? under?.line ?? null,
    over: sideLine(over?.line, over?.price),
    under: sideLine(under?.line, under?.price),
    mlAway: sideLine(null, awayMl?.price),
    mlHome: sideLine(null, homeMl?.price),
  };
  return hasUsableOdds(odds) ? odds : null;
}

type AnRawOutcome = {
  side?: string;
  value?: number;
  odds?: number;
  is_live?: boolean;
};

export function oddsFromActionNetworkRaw(game: Game, rawGame: Record<string, unknown> | undefined): GameOdds | null {
  if (!rawGame) return null;
  const markets = rawGame.markets as Record<string, { event?: Record<string, AnRawOutcome[]> }> | undefined;
  const event = markets?.["15"]?.event ?? markets?.["30"]?.event;
  if (!event) return null;
  const started = game.statusState !== "pre";
  const pick = (rows: AnRawOutcome[] | undefined, side: string) => {
    const list = rows ?? [];
    const preferred = list.find((row) => row.side === side && Boolean(row.is_live) === false);
    const live = list.find((row) => row.side === side && row.is_live);
    const any = list.find((row) => row.side === side);
    if (started) return preferred ?? any ?? live;
    return preferred ?? live ?? any;
  };
  const spreadAway = pick(event.spread, "away");
  const spreadHome = pick(event.spread, "home");
  const over = pick(event.total, "over");
  const under = pick(event.total, "under");
  const mlAway = pick(event.moneyline, "away");
  const mlHome = pick(event.moneyline, "home");
  const odds: GameOdds = {
    provider: "Action Network",
    spreadAway: sideLine(spreadAway?.value, spreadAway?.odds),
    spreadHome: sideLine(spreadHome?.value, spreadHome?.odds),
    total: over?.value ?? under?.value ?? null,
    over: sideLine(over?.value, over?.odds),
    under: sideLine(under?.value, under?.odds),
    mlAway: sideLine(null, mlAway?.odds),
    mlHome: sideLine(null, mlHome?.odds),
  };
  return hasUsableOdds(odds) ? odds : null;
}

function lastPoint(side: { points?: { line?: number | null; odds?: number | null }[] } | undefined) {
  const points = side?.points ?? [];
  return points[points.length - 1];
}

function firstPoint(side: { points?: { line?: number | null; odds?: number | null }[] } | undefined) {
  return side?.points?.[0];
}

export function oddsFromDkMovement(game: Game, movement: Record<string, unknown> | null | undefined): GameOdds | null {
  if (!movement) return null;
  const markets = movement.markets as
    | Record<string, { sides?: { side?: string; points?: { line?: number | null; odds?: number | null }[] }[] }>
    | undefined;
  if (!markets) return null;
  const spreadAway = markets.spread?.sides?.find((s) => /away/i.test(s.side ?? ""));
  const spreadHome = markets.spread?.sides?.find((s) => /home/i.test(s.side ?? ""));
  const over = markets.total?.sides?.find((s) => /over/i.test(s.side ?? ""));
  const under = markets.total?.sides?.find((s) => /under/i.test(s.side ?? ""));
  const mlAway = markets.moneyline?.sides?.find((s) => /away/i.test(s.side ?? ""));
  const mlHome = markets.moneyline?.sides?.find((s) => /home/i.test(s.side ?? ""));
  const odds: GameOdds = {
    provider: "DraftKings Network",
    spreadAway: sideLine(lastPoint(spreadAway)?.line, lastPoint(spreadAway)?.odds, firstPoint(spreadAway)?.line, firstPoint(spreadAway)?.odds),
    spreadHome: sideLine(lastPoint(spreadHome)?.line, lastPoint(spreadHome)?.odds, firstPoint(spreadHome)?.line, firstPoint(spreadHome)?.odds),
    total: lastPoint(over)?.line ?? lastPoint(under)?.line ?? null,
    over: sideLine(lastPoint(over)?.line, lastPoint(over)?.odds, firstPoint(over)?.line, firstPoint(over)?.odds),
    under: sideLine(lastPoint(under)?.line, lastPoint(under)?.odds, firstPoint(under)?.line, firstPoint(under)?.odds),
    mlAway: sideLine(null, lastPoint(mlAway)?.odds, null, firstPoint(mlAway)?.odds),
    mlHome: sideLine(null, lastPoint(mlHome)?.odds, null, firstPoint(mlHome)?.odds),
  };
  return hasUsableOdds(odds) ? odds : null;
}

async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

async function loadActionRaw(league: LeagueId) {
  return cached(`an:raw:${league}`, LINES_TTL, async () => {
    const { LEAGUE_MAP } = await import("./leagues");
    const { fetchJson } = await import("./http");
    const meta = LEAGUE_MAP[league];
    return fetchJson<{ games?: Record<string, unknown>[] }>(
      `https://api.actionnetwork.com/web/v2/scoreboard/${meta.anLeague}?period=game&bookIds=15,30`,
      { headers: { Origin: "https://www.actionnetwork.com", Referer: "https://www.actionnetwork.com/" } },
    );
  });
}

function matchRawAnGame(game: Game, games: Record<string, unknown>[]) {
  return games.find((raw) => {
    const teams = (raw.teams as { id?: number; full_name?: string; abbr?: string }[]) ?? [];
    const home = teams.find((t) => t.id === raw.home_team_id);
    const away = teams.find((t) => t.id === raw.away_team_id);
    const homeHit = home?.abbr === game.home.abbr || (home?.full_name ?? "").includes(game.home.shortName);
    const awayHit = away?.abbr === game.away.abbr || (away?.full_name ?? "").includes(game.away.shortName);
    return Boolean(homeHit && awayHit);
  });
}

export async function enrichGameLines(game: Game, opts?: { summaryOdds?: GameOdds | null; headerOdds?: unknown; dkEventId?: string | null }): Promise<Game> {
  let odds = game.odds && hasUsableOdds(game.odds) ? withLineLabel(game, game.odds, game.odds.provider || "ESPN") : null;
  let dkEventId = opts?.dkEventId ?? null;

  if (!hasUsableOdds(odds)) {
    let summaryOdds = opts?.summaryOdds ?? null;
    let headerOdds = opts?.headerOdds;
    if (!summaryOdds) {
      const summary = await getGameSummary(game.league, game.id).catch(() => null);
      summaryOdds = summary?.odds ?? null;
      headerOdds = headerOdds ?? summary?.headerOdds;
      dkEventId = dkEventId ?? summary?.dkEventId ?? null;
    }
    const fromSummary = mergeOdds(summaryOdds, oddsFromHeader(game, headerOdds));
    if (fromSummary) odds = withLineLabel(game, fromSummary, `ESPN / ${fromSummary.provider}`, lineKindFor(game));
  }

  if (!hasUsableOdds(odds) || odds?.spreadAway?.openLine == null) {
    try {
      const raw = await loadActionRaw(game.league);
      const fromAn = oddsFromActionNetworkRaw(game, matchRawAnGame(game, raw.games ?? []));
      if (fromAn) {
        odds = hasUsableOdds(odds)
          ? withLineLabel(game, mergeOdds(odds, fromAn)!, odds?.provider || "ESPN")
          : withLineLabel(game, fromAn, "Action Network", lineKindFor(game));
      }
    } catch {
      // keep going
    }
  }

  if (!hasUsableOdds(odds)) {
    try {
      const dkGames = await getDraftKingsSplits(game.league);
      const dk = matchSplitToGame(game, dkGames);
      const fromDk = oddsFromSplit(game, dk, "DraftKings Network");
      if (fromDk) odds = withLineLabel(game, fromDk, "DraftKings Network", lineKindFor(game));
      const eventId = dkEventId ?? opts?.dkEventId ?? dk?.dkEventId;
      if (!hasUsableOdds(odds) && eventId) {
        const movement = await getDkMovement(eventId).catch(() => null);
        const fromMove = oddsFromDkMovement(game, movement);
        if (fromMove) odds = withLineLabel(game, fromMove, "DraftKings Network", lineKindFor(game));
      }
    } catch {
      // keep going
    }
  }

  if (!hasUsableOdds(odds)) {
    const snapshot = await loadSnapshot();
    const saved = findSnapshotGame(snapshot, game.league, game.id);
    if (saved?.odds && hasUsableOdds(saved.odds)) {
      odds = withLineLabel(game, saved.odds, saved.odds.provider || "Saved snapshot", saved.odds.lineKind ?? lineKindFor(game));
    }
  }

  if (!odds) return { ...game, odds: game.odds ?? null };
  return {
    ...game,
    odds,
    provenance: {
      ...game.provenance,
      source: odds.lineLabel ?? game.provenance.source,
      note: odds.lineLabel,
    },
  };
}

export async function enrichGames(league: LeagueId, games: Game[]): Promise<Game[]> {
  const missing = games.filter((game) => !hasUsableOdds(game.odds));
  const summaries = new Map<string, Awaited<ReturnType<typeof getGameSummary>>>();
  if (missing.length) {
    const loaded = await mapPool(missing, 4, async (game) => {
      const summary = await getGameSummary(league, game.id).catch(() => null);
      return [game.id, summary] as const;
    });
    for (const [id, summary] of loaded) {
      if (summary) summaries.set(id, summary);
    }
  }

  let anRaw: { games?: Record<string, unknown>[] } | null = null;
  let dkGames: SplitGame[] = [];
  if (missing.length) {
    anRaw = await loadActionRaw(league).catch(() => null);
    dkGames = await getDraftKingsSplits(league).catch(() => []);
  }
  const snapshot = missing.length ? await loadSnapshot() : null;

  return Promise.all(
    games.map(async (game) => {
      if (hasUsableOdds(game.odds) && game.odds) {
        return { ...game, odds: withLineLabel(game, game.odds, game.odds.provider || "ESPN") };
      }
      const summary = summaries.get(game.id);
      let odds = mergeOdds(summary?.odds, oddsFromHeader(game, summary?.headerOdds));
      let source = odds ? `ESPN / ${odds.provider}` : "";
      if (!hasUsableOdds(odds) && anRaw) {
        const fromAn = oddsFromActionNetworkRaw(game, matchRawAnGame(game, anRaw.games ?? []));
        if (fromAn) {
          odds = fromAn;
          source = "Action Network";
        }
      }
      if (!hasUsableOdds(odds)) {
        const dk = matchSplitToGame(game, dkGames);
        const fromDk = oddsFromSplit(game, dk, "DraftKings Network");
        if (fromDk) {
          odds = fromDk;
          source = "DraftKings Network";
        } else if (dk?.dkEventId || summary?.dkEventId) {
          const movement = await getDkMovement(dk?.dkEventId ?? summary?.dkEventId ?? "").catch(() => null);
          const fromMove = oddsFromDkMovement(game, movement);
          if (fromMove) {
            odds = fromMove;
            source = "DraftKings Network";
          }
        }
      }
      if (!hasUsableOdds(odds)) {
        const saved = findSnapshotGame(snapshot, league, game.id);
        if (saved?.odds && hasUsableOdds(saved.odds)) {
          odds = saved.odds;
          source = saved.odds.provider || "Saved snapshot";
        }
      }
      if (!odds || !hasUsableOdds(odds)) return game;
      return {
        ...game,
        odds: withLineLabel(game, odds, source, lineKindFor(game)),
        provenance: { ...game.provenance, source: `${kindLabel(lineKindFor(game))} · ${source}` },
      };
    }),
  );
}

export async function getBoardWithLines(league: LeagueId, dates?: string) {
  const key = `lines:board:${league}:${dates ?? "current"}`;
  return cached(key, LINES_TTL, async () => {
    try {
      const board = await getScoreboard(league, dates);
      return { ...board, games: await enrichGames(league, board.games), snapshotUpdatedAt: (await loadSnapshot())?.updatedAt ?? null };
    } catch (err) {
      const snapshot = await loadSnapshot();
      const saved = snapshotLeague(snapshot, league);
      if (!saved?.games.length) throw err;
      return {
        games: saved.games,
        seasonLabel: undefined,
        week: undefined,
        offseason: league === "mlb" && saved.games.every((g) => !g.odds),
        fetchedAt: snapshot?.updatedAt ?? nowIso(),
        snapshotUpdatedAt: snapshot?.updatedAt ?? null,
      };
    }
  });
}

export async function getMlbResearchWithLines() {
  const research = await getMlbResearchSlate();
  return { ...research, games: await enrichGames("mlb", research.games) };
}

export async function findGameWithLines(league: LeagueId, id: string): Promise<Game | null> {
  const board = await getBoardWithLines(league);
  let game = board.games.find((g) => g.id === id) ?? null;
  if (!game && league === "mlb") {
    const research = await getMlbResearchWithLines();
    game = research.games.find((g) => g.id === id) ?? null;
  }
  if (!game) {
    const snapshot = await loadSnapshot();
    game = findSnapshotGame(snapshot, league, id);
  }
  if (!game) return null;
  return enrichGameLines(game);
}
