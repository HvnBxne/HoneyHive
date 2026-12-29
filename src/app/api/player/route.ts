import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { getPlayerGameLog, getPlayerPosition, getScoreboard, getTeams } from "@/lib/espn";
import { computeHitRates, normalizeTeamAbbr, seriesStats, valuesFor } from "@/lib/hit-rates";
import { LEAGUE_MAP, MARKET_STAT, parseLeague } from "@/lib/leagues";
import { fallbackAllowed } from "@/lib/model";
import { loadMergedLeagueInjuries } from "@/lib/league-injuries";
import { getModelRatingsSlate } from "@/lib/data-engine";
import { statyxLeagueAllowed, statyxOpponentAllowed, statyxUsageFactor } from "@/lib/statyx";
import { findGameFromMatchup } from "@/lib/pick-legs";
import { filterPropForBook, parseBookParam } from "@/lib/sportsbooks";
import { oppositeQuote, offerQuoteFromRow, PROP_MODEL_VERSION } from "@/lib/prop-quotes";
import { evaluateOffer, evaluateResearchLine, finiteThreshold, offerFromRow } from "@/lib/prop-evaluation";
import { loadPropSnapshot } from "@/lib/prop-snapshot";
import { median } from "@/lib/http";
import { choosePlayerStat, resolveRole, statAllowed, withDerivedStats } from "@/lib/player-stats";
import { resolveStatKey } from "@/lib/pick-label";
import type { Evaluation, Game, Offer, Side } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

function parseLineParam(raw: string | null) {
  if (raw == null || raw.trim() === "") return { omitted: true as const, value: null };
  const value = Number(raw);
  if (!Number.isFinite(value)) return { omitted: false as const, value: null, invalid: true as const };
  return { omitted: false as const, value, invalid: false as const };
}

function opponentFromGame(game: Game | null | undefined, team: string | undefined) {
  if (!game || !team) return "";
  const hint = normalizeTeamAbbr(team);
  if (normalizeTeamAbbr(game.home.abbr) === hint) return normalizeTeamAbbr(game.away.abbr);
  if (normalizeTeamAbbr(game.away.abbr) === hint) return normalizeTeamAbbr(game.home.abbr);
  return "";
}

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const id = request.nextUrl.searchParams.get("id");
  const name = request.nextUrl.searchParams.get("name") ?? "";
  const statParam = request.nextUrl.searchParams.get("stat");
  const season = request.nextUrl.searchParams.get("season") ?? undefined;
  if (!id) return jsonError({ error: "Missing player id" }, 400);
  const lineQuery = parseLineParam(request.nextUrl.searchParams.get("line"));
  if ("invalid" in lineQuery && lineQuery.invalid) return jsonError({ error: "Invalid line" }, 400);
  const book = parseBookParam(request.nextUrl.searchParams.get("book"));
  const sideParam = request.nextUrl.searchParams.get("side");
  const requestedSide: Side | null = sideParam === "under" ? "under" : sideParam === "over" ? "over" : null;
  try {
    const log = await getPlayerGameLog(league, id, season);
    const games = withDerivedStats(log.games);
    const position = await getPlayerPosition(league, id).catch(() => null);
    const role = resolveRole(league, position, games);
    const chosen = choosePlayerStat(league, role, statParam ?? "", games);
    const requestedStat = resolveStatKey(statParam) ?? statParam;
    const defaultStat = requestedStat && statAllowed(role, requestedStat) ? requestedStat : chosen.stat;
    const requestedLine = lineQuery.omitted ? null : lineQuery.value;
    let liveProp = null as Awaited<ReturnType<typeof loadPropSnapshot>>["rows"][number] | null;
    let quoteIndex = null as Awaited<ReturnType<typeof loadPropSnapshot>>["index"] | null;
    let boardGames: Game[] = [];
    let fetchedAt = new Date().toISOString();
    if (name) {
      const market = LEAGUE_MAP[league].propMarkets.find((item) => item.stat === defaultStat);
      if (market && statAllowed(role, market.stat)) {
        const snapshot = await loadPropSnapshot(league, market.key, book);
        quoteIndex = snapshot.index;
        boardGames = snapshot.games;
        fetchedAt = snapshot.fetchedAt;
        const match = snapshot.rows.find((row) => row.espnPlayerId === id || row.playerName.toLowerCase() === name.toLowerCase());
        liveProp = match ? filterPropForBook(match, book) ?? match : null;
        if (liveProp) liveProp = { ...liveProp, espnPlayerId: id, playerName: name || log.player.name };
      }
    }
    const underOnly = liveProp != null && liveProp.over.line == null && liveProp.under.line != null;
    const side: Side = requestedSide ?? (underOnly ? "under" : "over");
    const postedOffer = liveProp ? offerFromRow(liveProp, side, boardGames) : null;
    const values = valuesFor(games, defaultStat);
    const referenceMedian = median(values);
    const postedLine = postedOffer?.threshold ?? (liveProp ? (side === "under" ? liveProp.under.line : liveProp.over.line) : null);
    const line = requestedLine ?? postedLine ?? referenceMedian;
    if (!boardGames.length) {
      const board = await getScoreboard(league).catch(() => null);
      boardGames = board?.games ?? [];
    }
    const [mergedInjuries, teams, statyx] = await Promise.all([
      loadMergedLeagueInjuries(league).catch(() => []),
      getTeams(league).catch(() => []),
      getModelRatingsSlate(league),
    ]);
    const teamRef = teams.find((team) => team.abbr === log.player.team);
    const matchedGame =
      findGameFromMatchup(boardGames, liveProp?.matchup) ??
      boardGames.find((game) => normalizeTeamAbbr(game.home.abbr) === normalizeTeamAbbr(log.player.team) || normalizeTeamAbbr(game.away.abbr) === normalizeTeamAbbr(log.player.team)) ??
      null;
    const opponentAbbr = opponentFromGame(matchedGame, liveProp?.teamHint || log.player.team) || normalizeTeamAbbr(request.nextUrl.searchParams.get("opp")) || undefined;
    const stubGame: Game =
      matchedGame ??
      ({
        id: liveProp?.eventId || id,
        league,
        name: name || log.player.name,
        shortName: name || log.player.name,
        startUtc: fetchedAt,
        status: "",
        statusState: "pre",
        statusDetail: "",
        completed: false,
        home: { id: "", abbr: "", name: "", shortName: "" },
        away: { id: "", abbr: "", name: "", shortName: "" },
        provenance: { kind: "MODEL", source: "HoneyHive" },
      } satisfies Game);
    const marketKey = liveProp?.marketKey ?? LEAGUE_MAP[league].propMarkets.find((item) => item.stat === defaultStat)?.key ?? defaultStat;
    const evalContext = {
      league,
      games,
      stat: defaultStat,
      marketKey,
      playerName: name || log.player.name,
      game: stubGame,
      injuries: mergedInjuries,
      opponentAllowed: opponentAbbr ? statyxOpponentAllowed(statyx, opponentAbbr, position ?? log.player.position, marketKey) : null,
      leagueAvgAllowed: statyxLeagueAllowed(statyx, marketKey, position ?? log.player.position) ?? fallbackAllowed(league),
      opponentAbbr,
      teamHint: log.player.team,
      usageFactor: statyxUsageFactor(statyx, name || log.player.name, marketKey, mergedInjuries, log.player.team, league),
      snapshotId: quoteIndex?.snapshotId,
      modelVersion: PROP_MODEL_VERSION,
      memoKey: `prop:${league}:${id}:${defaultStat}`,
    };
    const exactPosted =
      postedOffer != null &&
      finiteThreshold(line) &&
      Math.abs(postedOffer.threshold - line) < 0.001 &&
      (requestedLine == null || Math.abs(requestedLine - postedOffer.threshold) < 0.001);
    let evaluation: Evaluation | null = null;
    let offer: Offer | null = null;
    let mode: "posted" | "hypothetical" | "unavailable" = "unavailable";
    if (exactPosted && postedOffer && liveProp) {
      const quote = offerQuoteFromRow(liveProp, side, boardGames);
      const opposite = quote && quoteIndex ? oppositeQuote(quoteIndex.quotes, quote) : null;
      evaluation = evaluateOffer(postedOffer, {
        ...evalContext,
        otherOdds: opposite?.odds ?? null,
        pairedCapturedAt: opposite?.capturedAt ?? quote?.capturedAt ?? null,
      });
      offer = postedOffer;
      mode = evaluation ? "posted" : "unavailable";
    } else if (finiteThreshold(line)) {
      evaluation = evaluateResearchLine(evalContext, side, line);
      mode = "hypothetical";
    }
    const sideEval = (offerSide: Side) => {
      if (!liveProp) return null;
      const posted = offerFromRow(liveProp, offerSide, boardGames);
      if (!posted) return null;
      const quote = offerQuoteFromRow(liveProp, offerSide, boardGames);
      const opposite = quote && quoteIndex ? oppositeQuote(quoteIndex.quotes, quote) : null;
      return evaluateOffer(posted, { ...evalContext, otherOdds: opposite?.odds ?? null, pairedCapturedAt: opposite?.capturedAt ?? quote?.capturedAt ?? null });
    };
    const sides = { over: sideEval("over"), under: sideEval("under") };
    const hitRates = evaluation?.hitRates ?? (finiteThreshold(line) ? computeHitRates(games, defaultStat, line, side, opponentAbbr) : null);
    const lineProvenance =
      requestedLine != null && !exactPosted
        ? { kind: "USER" as const, source: "USER" }
        : exactPosted && postedOffer
          ? { kind: "LIVE" as const, source: liveProp?.provenance.source || postedOffer.book, fetchedAt: liveProp?.provenance.fetchedAt }
          : { kind: "MODEL" as const, source: "HoneyHive recent median", note: "No live prop line found; showing recent median as a reference line." };
    return jsonOk(
      {
        player: { ...log.player, name: name || log.player.name, position: position ?? log.player.position, logo: teamRef?.logo, color: teamRef?.color, headshot: log.player.headshot },
        games,
        labels: log.labels,
        names: log.names,
        season: log.season,
        stat: defaultStat,
        line,
        lineProvenance,
        liveProp,
        hitRates,
        side,
        sides,
        sampleUsed: evaluation?.sampleUsed ?? null,
        marketReference: evaluation?.marketReference ?? "none",
        stats: seriesStats(values),
        model: evaluation?.model ?? null,
        marketStatMap: MARKET_STAT,
        gamesToday: boardGames,
        opponentAbbr: opponentAbbr ?? null,
        selection: {
          mode,
          evaluation,
          offer,
          opponentAbbr: opponentAbbr ?? null,
          playerId: id,
          eventId: stubGame.id,
          stat: defaultStat,
          side,
          line,
          book,
          inputVersion: quoteIndex?.snapshotId ?? null,
          capturedAt: exactPosted ? liveProp?.provenance.fetchedAt ?? null : null,
          evaluatedAt: new Date().toISOString(),
        },
        provenance: { kind: "LIVE", source: "ESPN", fetchedAt: new Date().toISOString() },
      },
      120,
    );
  } catch (err) {
    return jsonError({
      error: "Live data unavailable",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
