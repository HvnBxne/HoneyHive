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

export async function getProps(league: LeagueId, marketKey: string): Promise<{
  rows: PropRow[];
  fetchedAt: string;
  unavailable?: string;
}> {
  const meta = LEAGUE_MAP[league];
  const market = meta.propMarkets.find((m) => m.key === marketKey) ?? meta.propMarkets[0];
  const path = market.path ? `/${market.path}` : "";
  const url = `https://www.scoresandodds.com/${meta.saoLeague}/props${path}`;
  return cached(`sao:props:${league}:${market.key}`, PROPS_TTL, async () => {
    const res = await fetchText(url);
    if (!res.ok) {
      return { rows: [], fetchedAt: nowIso(), unavailable: `ScoresAndOdds returned HTTP ${res.status}` };
    }
    const rows = parsePropsHtml(res.text, league, market.key, market.label);
    if (!rows.length) {
      return {
        rows: [],
        fetchedAt: nowIso(),
        unavailable:
          league === "mlb"
            ? "MLB is in the offseason, so live player-prop lines are not posted."
            : "Live prop lines were not available from ScoresAndOdds for this market.",
      };
    }
    return { rows, fetchedAt: nowIso() };
  });
}
