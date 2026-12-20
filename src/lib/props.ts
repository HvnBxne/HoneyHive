import { LEAGUE_MAP } from "./leagues";
import { cached, fetchText, nowIso, parseAmerican } from "./http";
import type { LeagueId, PropRow } from "./types";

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
    const matchup = chunk.match(/class="bold small gray">([^<]+)</)?.[1]?.trim();
    const market = chunk.match(/data-market="([^"]+)"/g)?.map((m) => m.replace(/data-market="|"/g, "")).find((m) => /[a-z]/i.test(m));
    const over = parseSide(chunk, "o");
    const under = parseSide(chunk, "u");
    if (over.line === null && under.line === null) continue;
    const name = display?.[3] ?? playerName.replace(/\b\w/g, (c) => c.toUpperCase());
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
    const matchup = chunk.match(/class="bold small gray">([^<]+)</)?.[1]?.trim();
    const oddsMatch = chunk.match(/<span class="data-moneyline">([^<]+)<\/span>/);
    const book = chunk.match(/sportsbooks\/icn-[^"]+" alt="([^"]+)"/)?.[1] ?? chunk.match(/alt="([^"]+)"/)?.[1] ?? null;
    const odds = parseAmerican(oddsMatch?.[1] ?? "");
    if (odds == null) continue;
    const name = display?.[3] ?? playerName.replace(/\b\w/g, (c) => c.toUpperCase());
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
  const res = await fetchText(url);
  if (!res.ok) return { rows: [] as PropRow[], unavailable: `ScoresAndOdds returned HTTP ${res.status}` };
  if (market.key === "touchdowns") return { rows: parseAnytimeTouchdowns(res.text, league) };
  const rows = parsePropsHtml(res.text, league, market.key, market.label).map((row) =>
    market.key === "passing-tds" ? { ...row, market: "Passing Touchdowns" } : row,
  );
  return { rows };
}

async function loadPropMarket(league: LeagueId, marketKey: string) {
  const meta = LEAGUE_MAP[league];
  if (marketKey === "all" && league === "nfl") {
    const groups = await Promise.all(meta.propMarkets.map((market) => getProps(league, market.key)));
    const rows = groups.flatMap((group) => group.rows);
    return {
      rows,
      fetchedAt: nowIso(),
      unavailable: rows.length ? undefined : "Live NFL prop lines were not available from ScoresAndOdds.",
    };
  }
  if (marketKey === "touchdowns" && league === "nfl") {
    const [anytime, passing] = await Promise.all([fetchMarketRows(league, "touchdowns"), fetchMarketRows(league, "passing-tds")]);
    const rows = [...passing.rows, ...anytime.rows];
    return {
      rows,
      fetchedAt: nowIso(),
      unavailable: rows.length ? undefined : anytime.unavailable || passing.unavailable || "Live touchdown props were not available.",
    };
  }
  const fetched = await fetchMarketRows(league, marketKey);
  if (!fetched.rows.length) {
    return {
      rows: [],
      fetchedAt: nowIso(),
      unavailable:
        fetched.unavailable ??
        (league === "mlb"
          ? "MLB is in the offseason, so live player-prop lines are not posted."
          : "Live prop lines were not available from ScoresAndOdds for this market."),
    };
  }
  return { rows: fetched.rows, fetchedAt: nowIso() };
}

export async function getProps(league: LeagueId, marketKey: string): Promise<{
  rows: PropRow[];
  fetchedAt: string;
  unavailable?: string;
}> {
  const meta = LEAGUE_MAP[league];
  const resolved =
    marketKey === "all" && league === "nfl"
      ? "all"
      : marketKey === "touchdowns" && league === "nfl"
        ? "touchdowns"
        : (meta.propMarkets.find((market) => market.key === marketKey) ?? meta.propMarkets[0]).key;
  return cached(`sao:props:${league}:${resolved}`, PROPS_TTL, () => loadPropMarket(league, resolved));
}
