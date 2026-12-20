import { marketAnchor, type MarketAnchor } from "./model/sharp";
import type { PropRow, PropSide } from "./types";

export type PropQuote = {
  eventId: string;
  league: string;
  playerId: string;
  market: string;
  period: string;
  settlementRules: string;
  threshold: number;
  sportsbook: string;
  side: "over" | "under";
  odds: number;
  provider: string;
  capturedAt: string;
};

export function quoteKey(quote: PropQuote) {
  return [
    quote.eventId,
    quote.league,
    quote.playerId,
    quote.market,
    quote.period,
    quote.settlementRules,
    quote.threshold,
    quote.sportsbook,
    quote.side,
  ].join("|");
}

function finiteOdds(odds: number | null | undefined): odds is number {
  return odds != null && Number.isFinite(odds) && odds !== 0;
}

function sameThreshold(left: number | null | undefined, right: number | null | undefined) {
  return left != null && right != null && Math.abs(left - right) < 0.001;
}

export function quotesFromRow(row: PropRow): PropQuote[] {
  const quotes: PropQuote[] = [...(row.quotes ?? [])];
  const push = (side: "over" | "under", offer: PropSide) => {
    if (offer.line == null || !finiteOdds(offer.odds) || !offer.book) return;
    quotes.push({
      eventId: row.id,
      league: row.league,
      playerId: row.espnPlayerId || row.saoPlayerId || row.playerName,
      market: row.marketKey,
      period: "game",
      settlementRules: "standard",
      threshold: offer.line,
      sportsbook: offer.book,
      side,
      odds: offer.odds,
      provider: row.provenance.source,
      capturedAt: row.provenance.fetchedAt ?? "",
    });
  };
  push("over", row.over);
  push("under", row.under);
  for (const [book, lines] of Object.entries(row.bookLines ?? {})) {
    if (!lines) continue;
    if (lines.over.line != null && finiteOdds(lines.over.odds)) {
      quotes.push({
        eventId: row.id,
        league: row.league,
        playerId: row.espnPlayerId || row.saoPlayerId || row.playerName,
        market: row.marketKey,
        period: "game",
        settlementRules: "standard",
        threshold: lines.over.line,
        sportsbook: lines.over.book || book,
        side: "over",
        odds: lines.over.odds,
        provider: row.provenance.source,
        capturedAt: row.provenance.fetchedAt ?? "",
      });
    }
    if (lines.under.line != null && finiteOdds(lines.under.odds)) {
      quotes.push({
        eventId: row.id,
        league: row.league,
        playerId: row.espnPlayerId || row.saoPlayerId || row.playerName,
        market: row.marketKey,
        period: "game",
        settlementRules: "standard",
        threshold: lines.under.line,
        sportsbook: lines.under.book || book,
        side: "under",
        odds: lines.under.odds,
        provider: row.provenance.source,
        capturedAt: row.provenance.fetchedAt ?? "",
      });
    }
  }
  const unique = new Map<string, PropQuote>();
  for (const quote of quotes) unique.set(quoteKey(quote), quote);
  return [...unique.values()];
}

export function oppositeQuote(quotes: PropQuote[], offer: PropQuote) {
  const matches = quotes.filter(
    (quote) =>
      quote.eventId === offer.eventId &&
      quote.league === offer.league &&
      quote.playerId === offer.playerId &&
      quote.market === offer.market &&
      quote.period === offer.period &&
      quote.settlementRules === offer.settlementRules &&
      sameThreshold(quote.threshold, offer.threshold) &&
      quote.sportsbook === offer.sportsbook &&
      quote.side !== offer.side &&
      finiteOdds(quote.odds),
  );
  matches.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt) || a.provider.localeCompare(b.provider));
  return matches[0] ?? null;
}

export function pairedOtherOdds(row: PropRow, side: "over" | "under") {
  const offerSide = side === "over" ? row.over : row.under;
  if (offerSide.line == null || !finiteOdds(offerSide.odds) || !offerSide.book) return null;
  const quotes = quotesFromRow(row);
  const offer = quotes.find(
    (quote) =>
      quote.side === side &&
      quote.sportsbook === offerSide.book &&
      sameThreshold(quote.threshold, offerSide.line) &&
      quote.odds === offerSide.odds,
  );
  if (!offer) return null;
  return oppositeQuote(quotes, offer)?.odds ?? null;
}

export function evaluateQuotedSide(modelPct: number, sideOdds: number | null | undefined, otherOdds: number | null | undefined, cap = 0.08): MarketAnchor {
  return marketAnchor(modelPct, sideOdds, otherOdds, cap);
}
