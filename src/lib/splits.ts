import { marketLabel } from "./glossary";
import { LEAGUE_MAP } from "./leagues";
import { cached, fetchJson, fetchText, normalizeName, nowIso, parseAmerican, parseLine } from "./http";
import type { Game, LeagueId, SplitGame, SplitMarket, SplitSide, SplitSignal } from "./types";

const SPLITS_TTL = 4 * 60_000;

type AnOutcome = {
  side?: string;
  value?: number;
  odds?: number;
  bet_info?: { tickets?: { percent?: number }; money?: { percent?: number } } | null;
};

function splitWeight(side: SplitSide) {
  const hasSample = side.betsPct != null || side.moneyPct != null ? 1 : 0;
  return hasSample * 1000 + (side.betsPct ?? 0) + (side.moneyPct ?? 0);
}

export function collapseSplitSides(sides: SplitSide[]): SplitSide[] {
  const best = new Map<string, SplitSide>();
  for (const side of sides) {
    const prev = best.get(side.side);
    if (!prev || splitWeight(side) > splitWeight(prev)) best.set(side.side, side);
  }
  const order = ["away", "home", "over", "under"];
  return order.map((side) => best.get(side)).filter((side): side is SplitSide => Boolean(side));
}

export function collapseSplitGame(split: SplitGame): SplitGame {
  return {
    ...split,
    markets: split.markets.map((market) => ({ ...market, sides: collapseSplitSides(market.sides) })),
  };
}

function anSide(outcome: AnOutcome, label: string): SplitSide {
  const side = (outcome.side ?? "home") as SplitSide["side"];
  return {
    side,
    label,
    line: outcome.value ?? null,
    price: outcome.odds ?? null,
    betsPct: outcome.bet_info?.tickets?.percent ?? null,
    moneyPct: outcome.bet_info?.money?.percent ?? null,
  };
}

export async function getActionNetworkSplits(league: LeagueId): Promise<SplitGame[]> {
  const meta = LEAGUE_MAP[league];
  return cached(`an:splits:${league}`, SPLITS_TTL, async () => {
    const data = await fetchJson<{
      games?: {
        id?: number;
        start_time?: string;
        home_team_id?: number;
        away_team_id?: number;
        num_bets?: number;
        teams?: { id?: number; full_name?: string; abbr?: string }[];
        markets?: Record<string, { event?: Record<string, AnOutcome[]> }>;
      }[];
    }>(`https://api.actionnetwork.com/web/v2/scoreboard/${meta.anLeague}?period=game&bookIds=15,30`, {
      headers: { Origin: "https://www.actionnetwork.com", Referer: "https://www.actionnetwork.com/" },
    });
    const fetchedAt = nowIso();
    return (data.games ?? []).map((game) => {
      const home = game.teams?.find((t) => t.id === game.home_team_id);
      const away = game.teams?.find((t) => t.id === game.away_team_id);
      const event = game.markets?.["15"]?.event ?? {};
      const markets: SplitMarket[] = [];
      for (const market of ["spread", "total", "moneyline"] as const) {
        const outcomes = event[market] ?? [];
        if (!outcomes.length) continue;
        markets.push({
          market,
          sides: collapseSplitSides(
            outcomes.map((o) => {
              const label =
                o.side === "home"
                  ? home?.abbr ?? "Home"
                  : o.side === "away"
                    ? away?.abbr ?? "Away"
                    : o.side === "over"
                      ? "Over"
                      : "Under";
              return anSide(o, label);
            }),
          ),
        });
      }
      return {
        league,
        sourceGameId: String(game.id ?? ""),
        away: away?.full_name ?? "",
        home: home?.full_name ?? "",
        awayAbbr: away?.abbr,
        homeAbbr: home?.abbr,
        startUtc: game.start_time,
        numBets: game.num_bets ?? null,
        markets,
        source: "ActionNetwork" as const,
        fetchedAt,
      };
    });
  });
}

function stripTags(html: string) {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

function parseDkCard(card: string, league: LeagueId, fetchedAt: string): SplitGame | null {
  const eventId = card.match(/draftkings\.com\/event\/(\d+)/)?.[1] ?? card.match(/data-event="(\d+)"/)?.[1];
  const title = stripTags(card.match(/<h5[\s\S]*?<\/h5>/)?.[0] ?? "");
  if (!title) return null;
  const parts = title.split("@").map((s) => s.trim());
  const away = parts[0] ?? title;
  const home = parts[1] ?? "";
  const markets: SplitMarket[] = [];
  const marketBlocks = card.split(/tb-market-wrap|Moneyline|Spread|Total/);
  const labels = [...card.matchAll(/uppercase tracking-wide text-brand-orange">\s*([^<]+)/g)].map((m) =>
    m[1].trim().toLowerCase(),
  );
  const chunks = card.split(/uppercase tracking-wide text-brand-orange">/);
  for (let i = 1; i < chunks.length; i++) {
    const label = (labels[i - 1] ?? "").toLowerCase();
    const market: SplitMarket["market"] | null = label.includes("money")
      ? "moneyline"
      : label.includes("spread")
        ? "spread"
        : label.includes("total")
          ? "total"
          : null;
    if (!market) continue;
    const body = chunks[i];
    const rows = [...body.matchAll(/tb-slipline[^>]*>([^<]+)<[\s\S]*?tb-odd-s[^>]*>\s*([^<]+)<[\s\S]*?<div>(\d+)%[\s\S]*?<div>(\d+)%/g)];
    const sides: SplitSide[] = rows.map((row, idx) => {
      const name = row[1].trim();
      const isOver = /^over/i.test(name) || /^o\s/i.test(name);
      const isUnder = /^under/i.test(name) || /^u\s/i.test(name);
      let side: SplitSide["side"] = idx === 0 ? (market === "total" ? "over" : "away") : market === "total" ? "under" : "home";
      if (isOver) side = "over";
      if (isUnder) side = "under";
      if (!isOver && !isUnder) {
        if (normalizeName(name).includes(normalizeName(home).split(" ").slice(-1)[0] ?? "___")) side = "home";
        if (normalizeName(name).includes(normalizeName(away).split(" ").slice(-1)[0] ?? "___")) side = "away";
      }
      return {
        side,
        label: name,
        line: parseLine(name),
        price: parseAmerican(row[2]),
        moneyPct: Number(row[3]),
        betsPct: Number(row[4]),
      };
    });
    if (sides.length) markets.push({ market, sides });
  }
  void marketBlocks;
  if (!markets.length) return null;
  return {
    league,
    sourceGameId: eventId ?? title,
    dkEventId: eventId,
    away,
    home,
    markets,
    source: "DraftKingsNetwork",
    fetchedAt,
  };
}

export async function getDraftKingsSplits(league: LeagueId): Promise<SplitGame[]> {
  const meta = LEAGUE_MAP[league];
  return cached(`dk:splits:${league}`, SPLITS_TTL, async () => {
    const fetchedAt = nowIso();
    const pages = [1, 2, 3, 4, 5];
    const games: SplitGame[] = [];
    for (const page of pages) {
      const url = `https://dknetwork.draftkings.com/draftkings-sportsbook-betting-splits/?tb_eg=${meta.dkEventGroup}&tb_edate=n7days&tb_emt=0&tb_page=${page}`;
      const res = await fetchText(url);
      if (!res.ok) break;
      if (/No events match/i.test(res.text) && page === 1) return [];
      const cards = res.text.split('<div class="tb-se ');
      let found = 0;
      for (const card of cards.slice(1)) {
        const parsed = parseDkCard(card, league, fetchedAt);
        if (parsed) {
          games.push(parsed);
          found += 1;
        }
      }
      if (found === 0) break;
    }
    return games;
  });
}

export async function getScoresAndOddsSplits(league: LeagueId): Promise<SplitGame[]> {
  const meta = LEAGUE_MAP[league];
  return cached(`sao:splits:${league}`, SPLITS_TTL, async () => {
    const res = await fetchText(`https://www.scoresandodds.com/${meta.saoLeague}/consensus-picks`);
    if (!res.ok) return [];
    const fetchedAt = nowIso();
    const games = new Map<string, SplitGame>();
    const blocks = res.text.split("data-event=\"");
    for (const block of blocks.slice(1)) {
      const eventId = block.slice(0, block.indexOf('"'));
      const market = (block.match(/data-market="(spread|total|moneyline)"/)?.[1] ?? "") as SplitMarket["market"];
      if (!market) continue;
      const names = [...block.matchAll(/<strong>\s*([^<]+?)\s*<\/strong>/g)].map((m) => m[1].trim()).filter(Boolean);
      const widths = [...block.matchAll(/percentage-[ab]"[^>]*style="width:([0-9.]+)%/g)].map((m) => Number(m[1]));
      const texts = [...block.matchAll(/percentage-[ab]"[^>]*>([^<]*)</g)].map((m) => m[1].replace("%", "").trim());
      const pct = (idx: number) => {
        const t = texts[idx];
        if (t && t !== "&nbsp;" && Number.isFinite(Number(t))) return Number(t);
        return Number.isFinite(widths[idx]) ? widths[idx] : null;
      };
      const awayLabel = (names[0] ?? "Away").replace(/\s+/g, " ").trim();
      const homeLabel = (names[1] ?? "Home").replace(/\s+/g, " ").trim();
      const sides: SplitSide[] =
        market === "total"
          ? [
              { side: "over", label: "Over", betsPct: pct(0), moneyPct: pct(2) },
              { side: "under", label: "Under", betsPct: pct(1), moneyPct: pct(3) },
            ]
          : [
              { side: "away", label: awayLabel, betsPct: pct(0), moneyPct: pct(2) },
              { side: "home", label: homeLabel, betsPct: pct(1), moneyPct: pct(3) },
            ];
      const key = eventId;
      const existing = games.get(key) ?? {
        league,
        sourceGameId: eventId,
        away: awayLabel,
        home: homeLabel,
        markets: [],
        source: "ScoresAndOdds" as const,
        fetchedAt,
      };
      existing.markets.push({ market, sides });
      if (market !== "total") {
        existing.away = awayLabel;
        existing.home = homeLabel;
      }
      games.set(key, existing);
    }
    return [...games.values()];
  });
}

export async function getSplits(
  league: LeagueId,
  source: "ActionNetwork" | "DraftKingsNetwork" | "ScoresAndOdds" | "auto" = "auto",
): Promise<{ games: SplitGame[]; source: SplitGame["source"] | null; fetchedAt: string; error?: string }> {
  const fetchedAt = nowIso();
  const trySource = async (name: SplitGame["source"]) => {
    if (name === "ActionNetwork") return getActionNetworkSplits(league);
    if (name === "DraftKingsNetwork") return getDraftKingsSplits(league);
    return getScoresAndOddsSplits(league);
  };
  const order: SplitGame["source"][] =
    source === "auto" ? ["ActionNetwork", "DraftKingsNetwork", "ScoresAndOdds"] : [source];
  let lastError = "";
  for (const name of order) {
    try {
      const games = (await trySource(name)).map(collapseSplitGame);
      if (games.length) return { games, source: name, fetchedAt };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  return {
    games: [],
    source: null,
    fetchedAt,
    error:
      league === "mlb"
        ? "MLB is in the offseason, so live public splits are not posted."
        : lastError || "Live splits unavailable from Action Network, DraftKings Network, and ScoresAndOdds.",
  };
}

export async function getDkMovement(eventId: string) {
  return cached(`dk:move:${eventId}`, SPLITS_TTL, async () => {
    return fetchJson<Record<string, unknown>>(
      `https://dknetwork.draftkings.com/wp-json/dkn-splits/v1/movement/${eventId}`,
    );
  });
}

function namesMatch(a: string, b: string) {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  return na.includes(nb) || nb.includes(na) || na.split(" ").slice(-1)[0] === nb.split(" ").slice(-1)[0];
}

export function matchSplitToGame(game: Game, splits: SplitGame[]): SplitGame | undefined {
  const hit = splits.find((s) => {
    const homeHit =
      namesMatch(s.home, game.home.name) ||
      namesMatch(s.home, game.home.shortName) ||
      (s.homeAbbr && s.homeAbbr === game.home.abbr) ||
      namesMatch(s.home, game.home.abbr);
    const awayHit =
      namesMatch(s.away, game.away.name) ||
      namesMatch(s.away, game.away.shortName) ||
      (s.awayAbbr && s.awayAbbr === game.away.abbr) ||
      namesMatch(s.away, game.away.abbr);
    return Boolean(homeHit && awayHit);
  });
  return hit ? collapseSplitGame(hit) : undefined;
}

export function deriveSignals(game: Game, split?: SplitGame): SplitSignal[] {
  const signals: SplitSignal[] = [];
  if (!split) return signals;
  split = collapseSplitGame(split);
  if ((split.numBets ?? 0) > 0 && (split.numBets ?? 0) < 500) {
    signals.push({
      type: "LOW_SAMPLE",
      market: "spread",
      label: "Few bets so far",
      detail: `Only ${split.numBets} tracked bets on this game, so the percentages can swing a lot.`,
    });
  }
  for (const market of split.markets) {
    for (const side of market.sides) {
      if (side.moneyPct == null || side.betsPct == null) continue;
      const divergence = side.moneyPct - side.betsPct;
      if (Math.abs(divergence) >= 10) {
        signals.push({
          type: "SHARP_DIVERGENCE",
          market: market.market,
          side: side.label,
          label: "Big Money vs. Crowd",
          detail:
            divergence > 0
              ? `More of the dollar volume is on ${side.label} than the number of bets — a sign of larger bettors backing this side. ${side.label} ${marketLabel(market.market)}: ${side.moneyPct}% of money vs ${side.betsPct}% of bets.`
              : `More people picked ${side.label} than the share of dollars on that side. Larger bettors are leaning the other way. ${side.label} ${marketLabel(market.market)}: ${side.moneyPct}% of money vs ${side.betsPct}% of bets.`,
        });
      }
    }
  }
  const spread = game.odds;
  const spreadSplit = split.markets.find((m) => m.market === "spread");
  if (spread?.spreadAway?.line != null && spread.spreadAway.openLine != null && spreadSplit) {
    const move = spread.spreadAway.line - spread.spreadAway.openLine;
    const awayTickets = spreadSplit.sides.find((s) => s.side === "away")?.betsPct;
    if (awayTickets != null && Math.abs(move) >= 0.5) {
      const publicOnAway = awayTickets >= 60;
      const publicOnHome = awayTickets <= 40;
      const movedTowardHome = move > 0; // away line becoming less negative / more positive means home steam? 
      // ESPN away spread: open +1.5 close -11.5 means line moved toward away (away became more favored)
      const movedTowardAway = spread.spreadAway.line < spread.spreadAway.openLine;
      if ((publicOnAway && !movedTowardAway && move !== 0) || (publicOnHome && movedTowardAway)) {
        signals.push({
          type: "REVERSE_LINE_MOVE",
          market: "spread",
          label: "Line Moved Against Crowd",
          detail: `The line shifted toward the less-popular side. Spread opened ${spread.spreadAway.openLine} and sits at ${spread.spreadAway.line} while ${awayTickets}% of bets are on ${game.away.abbr}.`,
        });
      }
      void movedTowardHome;
    }
    if (Math.abs(move) >= 1) {
      signals.push({
        type: "STEAM",
        market: "spread",
        label: "Fast Line Move",
        detail: `The line shifted quickly across sportsbooks. Spread moved from ${spread.spreadAway.openLine} to ${spread.spreadAway.line}.`,
      });
    }
  }
  if (spread?.total != null && spread.over?.openLine != null) {
    const openTotal = spread.over.openLine;
    const move = spread.total - openTotal;
    const totalSplit = split.markets.find((m) => m.market === "total");
    const overTickets = totalSplit?.sides.find((s) => s.side === "over")?.betsPct;
    if (overTickets != null && Math.abs(move) >= 0.5) {
      if ((overTickets >= 60 && move < 0) || (overTickets <= 40 && move > 0)) {
        signals.push({
          type: "REVERSE_LINE_MOVE",
          market: "total",
          label: "Line Moved Against Crowd",
          detail: `The line shifted toward the less-popular side. Total opened ${openTotal} and sits at ${spread.total} while ${overTickets}% of bets are on the Over.`,
        });
      }
    }
    if (Math.abs(move) >= 1.5) {
      signals.push({
        type: "STEAM",
        market: "total",
        label: "Fast Line Move",
        detail: `The line shifted quickly across sportsbooks. Total moved from ${openTotal} to ${spread.total}.`,
      });
    }
  }
  const seen = new Set<string>();
  return signals.filter((signal) => {
    const key = `${signal.type}:${signal.market}:${signal.side ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
