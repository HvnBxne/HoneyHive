import { getActionNetworkProps } from "./action-props";
import { LEAGUE_MAP } from "./leagues";
import { cached, fetchText, normalizeName, nowIso, parseAmerican } from "./http";
import { attachIndexQuotes, buildQuoteIndex } from "./prop-quotes";
import type { LeagueId, PropRow, PropSide } from "./types";

const PROPS_TTL = 6 * 60_000;

function attr(chunk: string, name: string) {
  const match = chunk.match(new RegExp(`${name}="([^"]*)"`));
  return match?.[1] ?? "";
}

function parseSide(chunk: string, prefix: "o" | "u") {
  const re = new RegExp(
    `data-moneyline">${prefix}([0-9.]+)</span>\\s*<small class="data-odds[^"]*">([^<]+)</small>[\\s\\S]*?alt="([^"]+)"`,
  );
  const match = chunk.match(re);
  if (!match) return { line: null, odds: null, book: null };
  return {
    line: Number(match[1]),
    odds: parseAmerican(match[2]),
    book: match[3],
  };
}

export function parsePropsHtml(html: string, league: LeagueId, marketKey: string, marketLabel: string): PropRow[] {
  const rows: PropRow[] = [];
  const parts = html.split('<li class="border"');
  for (const part of parts.slice(1)) {
    const chunk = part.slice(0, 6000);
    const playerName = attr(chunk, "data-name");
    if (!playerName) continue;
    const display =
      chunk.match(/props-name">\s*<a href="\/prop-bets\/(\d+)\/([^"]+)">([^<]+)<\/a>/) ??
      chunk.match(/<a href="\/prop-bets\/(\d+)\/([^"]+)">([^<]+)<\/a>/);
    const spanName = chunk.match(/props-name">\s*<span>([^<]+)<\/span>/)?.[1]?.trim();
    const matchup = chunk.match(/class="bold small gray">([^<]+)</)?.[1]?.trim();
    const market = chunk.match(/data-market="([^"]+)"/g)?.map((m) => m.replace(/data-market="|"/g, "")).find((m) => /[a-z]/i.test(m));
    const over = parseSide(chunk, "o");
    const under = parseSide(chunk, "u");
    if (over.line === null && under.line === null) continue;
    const name = display?.[3] ?? spanName ?? playerName.replace(/\b\w/g, (c) => c.toUpperCase());
    rows.push({
      id: `${league}-${marketKey}-${display?.[1] ?? name}-${over.line ?? under.line}`,
      league,
      playerName: name,
      playerSlug: display?.[2],
      saoPlayerId: display?.[1],
      matchup,
      market: market ?? marketLabel,
      marketKey,
      over,
      under,
      provenance: { kind: "LIVE", source: "ScoresAndOdds", fetchedAt: nowIso() },
    });
  }
  return rows;
}

function impliedChance(odds: number | null) {
  if (odds == null || !Number.isFinite(odds) || odds === 0) return 0;
  return odds < 0 ? Math.abs(odds) / (Math.abs(odds) + 100) : 100 / (odds + 100);
}

function parseAnytimeTouchdowns(html: string, league: LeagueId): PropRow[] {
  const rows: PropRow[] = [];
  const parts = html.split('<li class="border"');
  for (const part of parts.slice(1)) {
    const chunk = part.slice(0, 6000);
    const state = attr(chunk, "data-state");
    if (/postgame/i.test(state)) continue;
    const playerName = attr(chunk, "data-name");
    if (!playerName) continue;
    const display =
      chunk.match(/props-name">\s*<a href="\/prop-bets\/(\d+)\/([^"]+)">([^<]+)<\/a>/) ??
      chunk.match(/<a href="\/prop-bets\/(\d+)\/([^"]+)">([^<]+)<\/a>/);
    const spanName = chunk.match(/props-name">\s*<span>([^<]+)<\/span>/)?.[1]?.trim();
    const matchup = chunk.match(/class="bold small gray">([^<]+)</)?.[1]?.trim();
    const oddsMatch = chunk.match(/<span class="data-moneyline">([^<]+)<\/span>/);
    const book = chunk.match(/sportsbooks\/icn-[^"]+" alt="([^"]+)"/)?.[1] ?? chunk.match(/alt="([^"]+)"/)?.[1] ?? null;
    const odds = parseAmerican(oddsMatch?.[1] ?? "");
    if (odds == null) continue;
    const name = display?.[3] ?? spanName ?? playerName.replace(/\b\w/g, (c) => c.toUpperCase());
    rows.push({
      id: `${league}-touchdowns-${display?.[1] ?? name}-0.5`,
      league,
      playerName: name,
      playerSlug: display?.[2],
      saoPlayerId: display?.[1],
      matchup,
      market: "Anytime Touchdown",
      marketKey: "touchdowns",
      over: { line: 0.5, odds, book },
      under: { line: null, odds: null, book: null },
      provenance: { kind: "LIVE", source: "ScoresAndOdds", fetchedAt: nowIso() },
    });
  }
  return rows.sort((a, b) => impliedChance(b.over.odds) - impliedChance(a.over.odds));
}

async function fetchMarketRows(league: LeagueId, marketKey: string) {
  const meta = LEAGUE_MAP[league];
  const market = meta.propMarkets.find((item) => item.key === marketKey);
  if (!market) return { rows: [] as PropRow[], unavailable: "That prop market is not available." };
  const path = market.path ? `/${market.path}` : "";
  const url = `https://www.scoresandodds.com/${meta.saoLeague}/props${path}`;
  const res = await fetchText(url, { timeoutMs: 5000 });
  if (!res.ok) return { rows: [] as PropRow[], unavailable: `ScoresAndOdds returned HTTP ${res.status}` };
  if (market.key === "touchdowns") return { rows: parseAnytimeTouchdowns(res.text, league) };
  const rows = parsePropsHtml(res.text, league, market.key, market.label).map((row) =>
    market.key === "passing-tds" ? { ...row, market: "Passing Touchdowns" } : row,
  );
  return { rows };
}

function sideScore(side: PropSide) {
  return side.odds == null ? Number.NEGATIVE_INFINITY : side.odds;
}

function mergeBookLines(left?: PropRow["bookLines"], right?: PropRow["bookLines"]) {
  if (!left && !right) return undefined;
  const out: NonNullable<PropRow["bookLines"]> = { ...(left ?? {}) };
  for (const [book, lines] of Object.entries(right ?? {})) {
    if (!lines) continue;
    const prev = out[book];
    out[book] = {
      over: lines.over.odds != null || lines.over.line != null ? lines.over : prev?.over ?? lines.over,
      under: lines.under.odds != null || lines.under.line != null ? lines.under : prev?.under ?? lines.under,
    };
  }
  return out;
}

function sameLine(left: number | null, right: number | null) {
  return left != null && right != null && Math.abs(left - right) < 0.01;
}

function pickSide(current: PropSide, next: PropSide, lockedLine: number | null) {
  if (next.line == null || next.odds == null) return current;
  if (lockedLine != null && !sameLine(next.line, lockedLine) && current.line != null) return current;
  if (current.line != null && !sameLine(current.line, next.line)) return current;
  return sideScore(next) > sideScore(current) ? next : current;
}

function bookCount(row: PropRow) {
  return Object.keys(row.bookLines ?? {}).length || 1;
}

function vigBalance(row: PropRow) {
  const over = row.over.odds;
  const under = row.under.odds;
  if (over == null && under == null) return 999;
  return Math.abs((over ?? -110) + 110) + Math.abs((under ?? -110) + 110);
}

function betterMainLine(current: PropRow, next: PropRow) {
  const books = bookCount(next) - bookCount(current);
  if (books !== 0) return books > 0 ? next : current;
  return vigBalance(next) < vigBalance(current) ? next : current;
}

function collapseMainLines(rows: PropRow[]) {
  const best = new Map<string, PropRow>();
  for (const row of rows) {
    const key = `${row.league}:${normalizeName(row.playerName)}:${row.marketKey}:${(row.matchup ?? "").toLowerCase()}`;
    const prev = best.get(key);
    best.set(key, prev ? betterMainLine(prev, row) : row);
  }
  return [...best.values()];
}

function dedupePrimary(rows: PropRow[]) {
  const seen = new Map<string, PropRow>();
  for (const row of rows) {
    const key = `${row.league}:${row.matchup ?? ""}:${normalizeName(row.playerName)}:${row.marketKey}:${row.over.line ?? row.under.line ?? ""}`;
    if (!seen.has(key)) seen.set(key, row);
  }
  return collapseMainLines([...seen.values()]);
}

export function uniquePropRows(rows: PropRow[]) {
  const seen = new Set<string>();
  const unique: PropRow[] = [];
  for (const row of rows) {
    const key = `${row.league}:${normalizeName(row.playerName)}:${row.marketKey}:${(row.matchup ?? "").toLowerCase()}:${row.over.line ?? row.under.line ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  return collapseMainLines(unique);
}

function mergePropRows(primary: PropRow[], extra: PropRow[]) {
  const raw = [...primary, ...extra];
  const index = buildQuoteIndex(raw);
  const merged = new Map<string, PropRow>();
  for (const row of [...dedupePrimary(primary), ...extra]) {
    const key = `${row.league}:${(row.matchup ?? "").toLowerCase()}:${normalizeName(row.playerName)}:${row.marketKey}:${row.over.line ?? row.under.line ?? ""}`;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, row);
      continue;
    }
    const lockedLine = prev.over.line ?? prev.under.line;
    merged.set(key, {
      ...prev,
      playerName: prev.playerName || row.playerName,
      matchup: prev.matchup || row.matchup,
      espnPlayerId: prev.espnPlayerId || row.espnPlayerId,
      eventId: prev.eventId || row.eventId,
      over: pickSide(prev.over, row.over, lockedLine),
      under: pickSide(prev.under, row.under, lockedLine),
      bookLines: mergeBookLines(prev.bookLines, row.bookLines),
      gameState: prev.gameState ?? row.gameState,
      provenance: prev.provenance.source === "ScoresAndOdds" ? prev.provenance : row.provenance.source === "ScoresAndOdds" ? row.provenance : prev.provenance,
    });
  }
  return attachIndexQuotes(collapseMainLines([...merged.values()]), index);
}

async function withActionNetwork(league: LeagueId, marketKey: string, marketLabel: string, saoRows: PropRow[]) {
  const actionRows = await getActionNetworkProps(league, marketKey, marketLabel).catch(() => [] as PropRow[]);
  return mergePropRows(saoRows, actionRows);
}

async function loadPropMarket(league: LeagueId, marketKey: string) {
  const meta = LEAGUE_MAP[league];
  if (marketKey === "all") {
    const groups = await Promise.all(meta.propMarkets.map((market) => getProps(league, market.key)));
    const rows = uniquePropRows(groups.flatMap((group) => group.rows));
    return {
      rows,
      fetchedAt: nowIso(),
      unavailable: rows.length ? undefined : `Live ${meta.label} prop lines were not available.`,
    };
  }
  if (marketKey === "touchdowns" && league === "nfl") {
    const [anytime, passing] = await Promise.all([fetchMarketRows(league, "touchdowns"), fetchMarketRows(league, "passing-tds")]);
    const [anytimeRows, passingRows] = await Promise.all([
      withActionNetwork(league, "touchdowns", "Anytime Touchdown", anytime.rows),
      withActionNetwork(league, "passing-tds", "Passing Touchdowns", passing.rows),
    ]);
    const rows = [...passingRows, ...anytimeRows];
    return {
      rows,
      fetchedAt: nowIso(),
      unavailable: rows.length ? undefined : anytime.unavailable || passing.unavailable || "Live touchdown props were not available.",
    };
  }
  const fetched = await fetchMarketRows(league, marketKey);
  const market = meta.propMarkets.find((item) => item.key === marketKey);
  const rows = await withActionNetwork(league, marketKey, market?.label ?? marketKey, fetched.rows);
  if (!rows.length) {
    return {
      rows: [],
      fetchedAt: nowIso(),
      unavailable:
        fetched.unavailable ??
        (league === "mlb"
          ? "MLB is in the offseason, so live player-prop lines are not posted."
          : "Live prop lines were not available for this market."),
    };
  }
  return { rows, fetchedAt: nowIso() };
}

export async function getProps(league: LeagueId, marketKey: string): Promise<{
  rows: PropRow[];
  fetchedAt: string;
  unavailable?: string;
}> {
  const meta = LEAGUE_MAP[league];
  const resolved =
    marketKey === "all"
      ? "all"
      : marketKey === "touchdowns" && league === "nfl"
        ? "touchdowns"
        : (meta.propMarkets.find((market) => market.key === marketKey) ?? meta.propMarkets[0]).key;
  return cached(`props:${league}:${resolved}`, PROPS_TTL, () => loadPropMarket(league, resolved));
}

export async function getPropsForScan(league: LeagueId) {
  return getProps(league, "all");
}
