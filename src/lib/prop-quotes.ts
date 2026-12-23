import { normalizeName } from "./http";
import { marketAnchor, type MarketAnchor } from "./model/sharp";
import { canonicalSportsbookId, formatBookName } from "./sportsbooks";
import type { Game, PropRow, PropSide, Side } from "./types";

export const PROP_MODEL_VERSION = "prop-eval-v1";
export const QUOTE_STALE_MS = 6 * 60 * 60_000;

export type PropQuote = {
  eventId: string;
  league: string;
  playerId: string;
  market: string;
  period: string;
  settlementRules: string;
  threshold: number;
  sportsbook: string;
  side: Side;
  odds: number;
  provider: string;
  capturedAt: string;
  sourceId?: string;
  suspended?: boolean;
};

export type QuoteIndex = {
  snapshotId: string;
  snapshotAt: string;
  quotes: PropQuote[];
};

const SOURCE_RANK: Record<string, number> = {
  ScoresAndOdds: 0,
  ActionNetwork: 1,
  DraftKingsNetwork: 2,
};

export function quoteKey(quote: PropQuote) {
  return [
    quote.league,
    quote.eventId,
    quote.playerId,
    quote.market,
    quote.period,
    quote.settlementRules,
    normalizeThreshold(quote.threshold),
    canonicalSportsbookId(quote.sportsbook) || quote.sportsbook,
    quote.side,
  ].join("|");
}

export function pairingKey(quote: PropQuote) {
  return [
    quote.league,
    quote.eventId,
    quote.playerId,
    quote.market,
    quote.period,
    quote.settlementRules,
    normalizeThreshold(quote.threshold),
    canonicalSportsbookId(quote.sportsbook) || quote.sportsbook,
  ].join("|");
}

function finiteOdds(odds: number | null | undefined): odds is number {
  return odds != null && Number.isFinite(odds) && odds !== 0;
}

function finiteThreshold(line: number | null | undefined): line is number {
  return line != null && Number.isFinite(line);
}

function normalizeThreshold(value: number) {
  return (Math.round(value * 1000) / 1000).toFixed(3);
}

/** Compact deterministic digest so slate fingerprints stay short in API payloads. */
export function compactDigest(value: string) {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0xabcdef01;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

function sameThreshold(left: number | null | undefined, right: number | null | undefined) {
  return finiteThreshold(left) && finiteThreshold(right) && Math.abs(left - right) < 0.001;
}

export function canonicalPlayerId(row: Pick<PropRow, "espnPlayerId" | "saoPlayerId" | "playerName">) {
  if (row.espnPlayerId) return `espn:${row.espnPlayerId}`;
  return `name:${normalizeName(row.playerName)}`;
}

export function canonicalEventId(
  row: Pick<PropRow, "id" | "eventId" | "league" | "matchup" | "playerName" | "espnPlayerId" | "saoPlayerId" | "marketKey">,
  games?: Pick<Game, "id" | "away" | "home">[],
) {
  if (row.eventId) return row.eventId;
  if (games?.length && row.matchup) {
    const needle = row.matchup.toLowerCase();
    const matches = games.filter((game) => {
      const away = game.away.abbr.toLowerCase();
      const home = game.home.abbr.toLowerCase();
      return needle.includes(away) && needle.includes(home);
    });
    if (matches.length === 1) return matches[0].id;
    if (matches.length > 1) return "";
  }
  if (row.matchup) return `${row.league}:${normalizeName(row.matchup)}`;
  return `local:${row.league}:${canonicalPlayerId(row)}:${row.marketKey}`;
}

function sourceRank(provider: string) {
  return SOURCE_RANK[provider] ?? 9;
}

function betterQuote(left: PropQuote, right: PropQuote) {
  const leftTime = Date.parse(left.capturedAt) || 0;
  const rightTime = Date.parse(right.capturedAt) || 0;
  if (leftTime !== rightTime) return leftTime > rightTime ? left : right;
  const leftRank = sourceRank(left.provider);
  const rightRank = sourceRank(right.provider);
  if (leftRank !== rightRank) return leftRank < rightRank ? left : right;
  return (left.sourceId ?? "") <= (right.sourceId ?? "") ? left : right;
}

function quoteEligible(quote: PropQuote, snapshotAt: string) {
  if (!finiteThreshold(quote.threshold) || !finiteOdds(quote.odds) || !quote.sportsbook || quote.suspended) return false;
  if (!quote.eventId || !quote.playerId) return false;
  const captured = Date.parse(quote.capturedAt);
  const snapshot = Date.parse(snapshotAt);
  if (Number.isFinite(captured) && Number.isFinite(snapshot)) {
    if (captured - snapshot > 120_000) return false;
    if (snapshot - captured > QUOTE_STALE_MS) return false;
  }
  return true;
}

function pushQuote(
  quotes: PropQuote[],
  row: PropRow,
  side: Side,
  offer: PropSide,
  eventId: string,
  playerId: string,
) {
  if (!finiteThreshold(offer.line) || !finiteOdds(offer.odds) || !offer.book) return;
  quotes.push({
    eventId,
    league: row.league,
    playerId,
    market: row.marketKey,
    period: "game",
    settlementRules: "standard",
    threshold: offer.line,
    sportsbook: formatBookName(offer.book) || offer.book,
    side,
    odds: offer.odds,
    provider: row.provenance.source,
    capturedAt: row.provenance.fetchedAt ?? "",
    sourceId: `${row.id}:${side}:${offer.book}:${offer.line}`,
    suspended: row.gameState === "post",
  });
}

export function quotesFromRow(row: PropRow, games?: Pick<Game, "id" | "away" | "home">[]): PropQuote[] {
  const eventId = canonicalEventId(row, games);
  const playerId = canonicalPlayerId(row);
  const quotes: PropQuote[] = (row.quotes ?? []).map((quote) => ({
    ...quote,
    eventId: quote.eventId && !quote.eventId.startsWith(row.id) ? quote.eventId : eventId || quote.eventId,
    playerId: quote.playerId || playerId,
    sportsbook: formatBookName(quote.sportsbook) || quote.sportsbook,
  }));
  pushQuote(quotes, row, "over", row.over, eventId, playerId);
  pushQuote(quotes, row, "under", row.under, eventId, playerId);
  for (const [book, lines] of Object.entries(row.bookLines ?? {})) {
    if (!lines) continue;
    pushQuote(quotes, row, "over", { ...lines.over, book: lines.over.book || book }, eventId, playerId);
    pushQuote(quotes, row, "under", { ...lines.under, book: lines.under.book || book }, eventId, playerId);
  }
  return quotes;
}

export function buildQuoteIndex(
  rows: PropRow[],
  options?: { snapshotAt?: string; games?: Pick<Game, "id" | "away" | "home">[] },
): QuoteIndex {
  const snapshotAt = options?.snapshotAt ?? rows[0]?.provenance.fetchedAt ?? new Date().toISOString();
  const chosen = new Map<string, PropQuote>();
  for (const row of rows) {
    for (const quote of quotesFromRow(row, options?.games)) {
      if (!quoteEligible(quote, snapshotAt)) continue;
      const key = quoteKey(quote);
      const prev = chosen.get(key);
      chosen.set(key, prev ? betterQuote(prev, quote) : quote);
    }
  }
  const quotes = [...chosen.values()].sort((a, b) => quoteKey(a).localeCompare(quoteKey(b)));
  const fingerprint = quotes.map((quote) => `${quoteKey(quote)}:${quote.odds}:${quote.capturedAt}`).join(";") || `empty:${snapshotAt}`;
  return { snapshotId: compactDigest(fingerprint), snapshotAt, quotes };
}

export function oppositeQuote(quotes: PropQuote[], offer: PropQuote) {
  const matches = quotes.filter(
    (quote) =>
      quote.league === offer.league &&
      quote.eventId === offer.eventId &&
      quote.playerId === offer.playerId &&
      quote.market === offer.market &&
      quote.period === offer.period &&
      quote.settlementRules === offer.settlementRules &&
      sameThreshold(quote.threshold, offer.threshold) &&
      (canonicalSportsbookId(quote.sportsbook) || quote.sportsbook) === (canonicalSportsbookId(offer.sportsbook) || offer.sportsbook) &&
      quote.side !== offer.side &&
      finiteOdds(quote.odds),
  );
  matches.sort(
    (a, b) =>
      (Date.parse(b.capturedAt) || 0) - (Date.parse(a.capturedAt) || 0) ||
      sourceRank(a.provider) - sourceRank(b.provider) ||
      (a.sourceId ?? "").localeCompare(b.sourceId ?? ""),
  );
  return matches[0] ?? null;
}

export function offerQuoteFromRow(row: PropRow, side: Side, games?: Pick<Game, "id" | "away" | "home">[]): PropQuote | null {
  const posted = side === "over" ? row.over : row.under;
  if (!finiteThreshold(posted.line) || !finiteOdds(posted.odds) || !posted.book) return null;
  const eventId = canonicalEventId(row, games);
  if (!eventId) return null;
  return {
    eventId,
    league: row.league,
    playerId: canonicalPlayerId(row),
    market: row.marketKey,
    period: "game",
    settlementRules: "standard",
    threshold: posted.line,
    sportsbook: formatBookName(posted.book) || posted.book,
    side,
    odds: posted.odds,
    provider: row.provenance.source,
    capturedAt: row.provenance.fetchedAt ?? "",
    sourceId: row.id,
  };
}

export function pairedOtherOdds(row: PropRow, side: Side, index?: QuoteIndex, games?: Pick<Game, "id" | "away" | "home">[]) {
  return pairedQuote(row, side, index, games)?.odds ?? null;
}

function sameBook(left: string, right: string) {
  return (canonicalSportsbookId(left) || left) === (canonicalSportsbookId(right) || right);
}

function oppositeSideQuote(quotes: PropQuote[], offer: PropQuote) {
  const matches = quotes.filter(
    (quote) =>
      quote.league === offer.league &&
      quote.eventId === offer.eventId &&
      quote.playerId === offer.playerId &&
      quote.market === offer.market &&
      quote.period === offer.period &&
      quote.settlementRules === offer.settlementRules &&
      quote.side !== offer.side &&
      sameThreshold(quote.threshold, offer.threshold) &&
      finiteOdds(quote.odds),
  );
  matches.sort(
    (a, b) =>
      Number(sameBook(b.sportsbook, offer.sportsbook)) - Number(sameBook(a.sportsbook, offer.sportsbook)) ||
      (Date.parse(b.capturedAt) || 0) - (Date.parse(a.capturedAt) || 0) ||
      sourceRank(a.provider) - sourceRank(b.provider) ||
      (a.sourceId ?? "").localeCompare(b.sourceId ?? ""),
  );
  return matches[0] ?? null;
}

export function pairedQuote(row: PropRow, side: Side, index?: QuoteIndex, games?: Pick<Game, "id" | "away" | "home">[]) {
  const offer = offerQuoteFromRow(row, side, games);
  if (!offer) return null;
  const quotes = index?.quotes ?? quotesFromRow(row, games);
  const paired = oppositeQuote(quotes, offer) ?? oppositeSideQuote(quotes, offer);
  if (!paired || !sameThreshold(paired.threshold, offer.threshold)) return null;
  return paired;
}

export function evaluateQuotedSide(modelPct: number, sideOdds: number | null | undefined, otherOdds: number | null | undefined, cap = 0.08): MarketAnchor {
  return marketAnchor(modelPct, sideOdds, otherOdds, cap);
}

export function attachIndexQuotes(rows: PropRow[], index: QuoteIndex) {
  return rows.map((row) => {
    const eventId = canonicalEventId(row);
    const playerId = canonicalPlayerId(row);
    const quotes = index.quotes.filter(
      (quote) => quote.eventId === eventId && quote.playerId === playerId && quote.market === row.marketKey && quote.league === row.league,
    );
    return { ...row, eventId: eventId || row.eventId, quotes };
  });
}

export function marketReferenceLabel(reference?: "paired" | "single_price_estimate" | "none" | null) {
  if (reference === "paired") return "Both sides priced";
  if (reference === "single_price_estimate") return "One side priced";
  return "No market price";
}

export function fallbackReasonLabel(reason?: string | null) {
  if (!reason) return "";
  if (reason === "min_sample") return "Not enough recent games to score this line yet.";
  if (reason === "unanchored") return "No market price is posted for this line.";
  if (reason === "single_price_estimate") return "Only one side of this line is priced.";
  if (reason === "blocked") return "This player is held out of ranked picks until workload and injury status are clear.";
  if (reason === "hypothetical") return "Research only. This is not a posted sportsbook line.";
  return reason;
}
