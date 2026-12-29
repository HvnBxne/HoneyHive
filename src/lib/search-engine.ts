import { findPlayerId, getMlbResearchSlate, getPlayerGameLog, getPlayerPosition, getScoreboard, getTeams, searchPlayers } from "./espn";
import { resolveHeadshot } from "./headshots";
import { computeHitRates, normalizeTeamAbbr, valuesFor } from "./hit-rates";
import { cached, normalizeName } from "./http";
import { LEAGUE_MAP } from "./leagues";
import { getBoardWithLines } from "./lines";
import { projectGame } from "./model/evaluate";
import { marketLabel } from "./glossary";
import { fullPropMarket } from "./pick-label";
import { findGameFromMatchup } from "./pick-legs";
import { choosePlayerStat, requestedStat, resolveRole, shortStatLabel, withDerivedStats } from "./player-stats";
import { getProps } from "./props";
import { askCacheKey, HYPOTHETICAL_THRESHOLD, parsePlayerPropQuery, resolveTeamToken, routeAskIntent, summarizeLastFive, uniquePlayerMatch, usableStatMuse } from "./ask-prop";
import { attachIndexQuotes, buildQuoteIndex, PROP_MODEL_VERSION } from "./prop-quotes";
import { evaluateResearchLine, evaluateRowSides, offerFromRow } from "./prop-evaluation";
import { fallbackAllowed } from "./model/evaluate";
import { availabilityNote, filterAvailablePropRows, injuryBlocksPick, injuryForPlayer } from "./model/injuries";
import { loadMergedLeagueInjuries } from "./league-injuries";
import { getModelRatingsSlate } from "./data-engine";
import { statyxLeagueAllowed, statyxOpponentAllowed, statyxUsageFactor } from "./statyx";
import { filterPropForBook, parseBookParam } from "./sportsbooks";
import { buildResearch } from "./research";
import { searchAll } from "./search";
import { getSplits } from "./splits";
import { getTeamSeasonResults } from "./team-results";
import type { AskAnswer, AskColumn, AskRow } from "./ask-types";
import type { GameLogEntry, LeagueId, PropRow, TeamRef } from "./types";

const TEAM_ALIASES: Record<string, string[]> = {
  chiefs: ["kansas city", "kc"],
  bills: ["buffalo", "buf"],
  mavs: ["mavericks", "dallas", "dal"],
  mavericks: ["dallas", "dal"],
  celtics: ["boston", "bos"],
  bulls: ["chicago", "chi"],
  lakers: ["los angeles lakers", "lal"],
  warriors: ["golden state", "gs"],
  cowboys: ["dallas", "dal"],
  eagles: ["philadelphia", "phi"],
  seahawks: ["seattle", "sea"],
  packers: ["green bay", "gb"],
  niners: ["49ers", "san francisco", "sf"],
  dodgers: ["los angeles dodgers", "lad"],
  yankees: ["new york yankees", "nyy"],
};

const STAT_WORDS: { keys: string[]; stat: string; label: string; market?: string }[] = [
  { keys: ["passing touchdowns", "passing tds", "pass tds", "pass td"], stat: "passingTouchdowns", label: "passing touchdowns", market: "passing-tds" },
  { keys: ["passing yards", "pass yards", "pass yds", "passing"], stat: "passingYards", label: "passing yards", market: "passing-yards" },
  { keys: ["rushing yards", "rush yards", "rush yds", "rushing"], stat: "rushingYards", label: "rushing yards", market: "rushing-yards" },
  { keys: ["receiving yards", "rec yards", "rec yds", "receiving"], stat: "receivingYards", label: "receiving yards", market: "receiving-yards" },
  { keys: ["receptions", "catches"], stat: "receptions", label: "receptions", market: "receptions" },
  { keys: ["anytime touchdown", "anytime td"], stat: "anytimeTouchdowns", label: "anytime touchdown", market: "touchdowns" },
  { keys: ["points rebounds assists", "pts reb ast", "pra"], stat: "pra", label: "pts + reb + ast", market: undefined },
  { keys: ["3-pointers made", "3 pointers made", "three pointers made", "3pm"], stat: "threePointersMade", label: "3-pointers made" },
  { keys: ["points", "scoring", "pts"], stat: "points", label: "points", market: "points" },
  { keys: ["rebounds", "boards"], stat: "totalRebounds", label: "rebounds", market: "rebounds" },
  { keys: ["assists"], stat: "assists", label: "assists", market: "assists" },
  { keys: ["home runs", "homers", "hrs", "hr"], stat: "homeRuns", label: "home runs", market: "home-runs" },
  { keys: ["total bases"], stat: "totalBases", label: "total bases" },
  { keys: ["earned runs"], stat: "earnedRuns", label: "earned runs" },
  { keys: ["strikeouts", "ks", "k's"], stat: "strikeouts", label: "strikeouts", market: "strikeouts" },
  { keys: ["rbis", "rbi"], stat: "RBIs", label: "RBIs", market: "rbis" },
  { keys: ["hits"], stat: "hits", label: "hits", market: "hits" },
];

function fmt(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function nowAnswer(league: LeagueId, question: string, source: string, answer: string, extra: Partial<AskAnswer> = {}): AskAnswer {
  return {
    league,
    question,
    source: "honeyhive",
    provenance: { kind: "LIVE", source, fetchedAt: new Date().toISOString() },
    answer,
    columns: [],
    rows: [],
    hits: [],
    ...extra,
  };
}

export function inferLeague(question: string, fallback: LeagueId): LeagueId {
  const text = normalizeName(question);
  if (/\bncaaf\b|college football|\bcfb\b/.test(text)) return "ncaaf";
  if (/\bnba\b|basketball/.test(text)) return "nba";
  if (/\bmlb\b|baseball/.test(text)) return "mlb";
  if (/\bnfl\b/.test(text)) return "nfl";
  return fallback;
}

function detectStat(league: LeagueId, question: string) {
  const text = normalizeName(question);
  const markets = LEAGUE_MAP[league].propMarkets;
  const ranked = [...STAT_WORDS].sort((a, b) => Math.max(...b.keys.map((key) => key.length)) - Math.max(...a.keys.map((key) => key.length)));
  for (const item of ranked) {
    if (!item.keys.some((key) => text.includes(key))) continue;
    const market = markets.find((entry) => entry.stat === item.stat || entry.key === item.market);
    if (market || league === "nfl" || league === "ncaaf" || league === "nba" || league === "mlb") {
      if (market) return { stat: market.stat, label: market.label, marketKey: market.key };
      if (markets.some((entry) => entry.stat === item.stat)) {
        const found = markets.find((entry) => entry.stat === item.stat)!;
        return { stat: found.stat, label: found.label, marketKey: found.key };
      }
    }
  }
  const primary = markets[0];
  return { stat: primary.stat, label: primary.label, marketKey: primary.key };
}

function windowSize(question: string) {
  const match = normalizeName(question).match(/last (\d+)/);
  if (match) return Math.min(20, Math.max(1, Number(match[1])));
  if (/\bseason\b/.test(normalizeName(question))) return 99;
  return 10;
}

function teamMatches(team: TeamRef, needle: string) {
  const q = normalizeName(needle);
  if (!q) return false;
  const names = [team.name, team.shortName, team.abbr, team.location, team.nickname].filter(Boolean).map((value) => normalizeName(String(value)));
  const words = new Set(q.split(" ").filter(Boolean));
  if (names.some((name) => name === q || words.has(name) || (name.length > 3 && q.includes(name)))) return true;
  const aliasHit = Object.entries(TEAM_ALIASES).some(([alias, values]) => {
    if (!(words.has(alias) || q === alias || q.includes(alias))) return false;
    return names.some((name) => name === alias || values.some((value) => name.includes(value) || value.includes(name)));
  });
  return aliasHit;
}

async function boardFor(league: LeagueId) {
  if (league === "mlb") {
    const current = await getScoreboard("mlb");
    if (current.offseason) return getMlbResearchSlate();
    return current;
  }
  return getBoardWithLines(league);
}

function logRows(games: GameLogEntry[], stat: string, label: string, teams: TeamRef[], limit: number) {
  const columns: AskColumn[] = [
    { key: "date", label: "Date" },
    { key: "opp", label: "Opponent" },
    { key: "result", label: "Result" },
    { key: "stat", label },
  ];
  const slice = games.slice(0, limit === 99 ? 20 : limit);
  const rows: AskRow[] = slice.map((game) => {
    const opp = teams.find((team) => team.abbr === game.opponentAbbr);
    return {
      id: game.eventId,
      label: `${game.atVs} ${game.opponentAbbr || game.opponent}`,
      sublabel: game.date.slice(0, 10),
      logo: opp?.logo,
      cells: {
        date: game.date.slice(0, 10),
        opp: game.opponentAbbr || game.opponent,
        result: `${game.result ?? ""} ${game.score ?? ""}`.trim() || "—",
        stat: game.stats[stat] == null ? "—" : fmt(game.stats[stat]),
      },
    };
  });
  const values = slice.map((game) => game.stats[stat]).filter((value): value is number => typeof value === "number");
  const sum = values.reduce((acc, value) => acc + value, 0);
  return {
    columns,
    rows,
    average: { date: "", opp: "", result: "", stat: values.length ? fmt(sum / values.length) : "—" },
    total: { date: "", opp: "", result: "", stat: values.length ? fmt(sum) : "—" },
    values,
  };
}

async function answerPlayer(league: LeagueId, question: string, hits: AskAnswer["hits"], slate?: PropRow[]): Promise<AskAnswer | null> {
  const intent = parsePlayerPropQuery(question);
  const limit = intent.window ?? windowSize(question);
  const homeOnly = intent.venue === "home" || /\bhome\b/.test(normalizeName(question));
  const awayOnly = intent.venue === "away" || /\baway\b|\broad\b/.test(normalizeName(question));
  const cleaned = (intent.player || normalizeName(question)
    .replace(/\blast \d+ games?\b/g, " ")
    .replace(/\b(home|away|road|season|games?|stats?|splits?)\b/g, " ")
    .replace(new RegExp(STAT_WORDS.flatMap((item) => item.keys).sort((a, b) => b.length - a.length).join("|"), "g"), " ")
    .replace(/\b(nfl|nba|mlb|ncaaf|college football)\b/g, " "))
    .trim();
  const searched = cleaned.length >= 2 ? await searchPlayers(cleaned, league).catch(() => []) : [];
  const matched = uniquePlayerMatch(searched.map((player) => ({ id: player.id, name: player.name })), cleaned);
  if (matched.status === "ambiguous") {
    return nowAnswer(league, question, "HoneyHive search", `Several players match “${cleaned}”: ${matched.names.slice(0, 4).join(", ")}. Ask with the full player name.`, { hits });
  }
  const playerHit = hits.find((hit) => hit.type === "player");
  const playerId = matched.id ?? (playerHit?.type === "player" ? playerHit.id : null) ?? (cleaned ? await findPlayerId(league, cleaned) : null);
  if (!playerId) {
    if (intent.isProp || intent.player) {
      return nowAnswer(league, question, "HoneyHive search", `No unique player match for “${cleaned || question}”.`, { hits });
    }
    return null;
  }
  const log = await getPlayerGameLog(league, playerId);
  const position = searched.find((player) => player.id === playerId)?.position ?? (await getPlayerPosition(league, playerId).catch(() => null));
  const games = withDerivedStats(log.games).filter((game) => (homeOnly ? game.home : awayOnly ? !game.home : true));
  const role = resolveRole(league, position, games);
  const stat = intent.stat
    ? { stat: intent.stat, label: intent.statLabel ?? intent.stat, marketKey: intent.market ?? undefined }
    : choosePlayerStat(league, role, question, games);
  const teams = await getTeams(league).catch(() => [] as TeamRef[]);
  const resolvedStat = stat.stat;
  const table = logRows(games, resolvedStat, shortStatLabel(stat.label), teams, limit);
  const avg = table.values.length ? table.values.reduce((acc, value) => acc + value, 0) / table.values.length : null;
  const lastFive = summarizeLastFive(valuesFor(games, resolvedStat));
  const playerName = /^\d+$/.test(log.player.name) ? searched[0]?.name || (playerHit?.type === "player" ? playerHit.title : "") || cleaned || log.player.name : log.player.name;
  const team = teams.find((item) => item.abbr === log.player.team);
  const props = slate
    ? { rows: slate }
    : stat.marketKey
      ? await getProps(league, stat.marketKey).catch(() => ({ rows: [] as PropRow[] }))
      : { rows: [] as PropRow[] };
  const bookId = parseBookParam(intent.book);
  const identified = props.rows.map((row) => ({ ...row, espnPlayerId: row.espnPlayerId || (normalizeName(row.playerName) === normalizeName(playerName) ? playerId : row.espnPlayerId) }));
  const index = buildQuoteIndex(identified);
  const indexed = attachIndexQuotes(identified, index);
  const liveRaw = indexed.find((row) => normalizeName(row.playerName) === normalizeName(playerName) && (!stat.marketKey || row.marketKey === stat.marketKey));
  const live = liveRaw ? filterPropForBook(liveRaw, bookId) ?? liveRaw : null;
  const askedSide = intent.isProp || /\bunder\b/i.test(question) ? intent.side : "over";
  const askedLine = intent.threshold;
  const liveSide = live ? (askedSide === "under" ? live.under : live.over) : null;
  const liveLine = liveSide?.line ?? null;
  const line = askedLine ?? liveLine;
  const hypothetical = askedLine != null && (liveLine == null || Math.abs(askedLine - liveLine) > 0.001 || !liveSide?.odds || !liveSide.book);
  const opponentAbbr = resolveTeamToken(intent.opponent, teams) ?? "";
  const opponentGames = opponentAbbr ? games.filter((game) => normalizeTeamAbbr(game.opponentAbbr) === opponentAbbr) : games;
  const h2hAmbiguous = Boolean(opponentAbbr && opponentGames.length === 0 && games.some((game) => !game.opponentAbbr));
  const scoped = games;
  const rates = line == null ? null : computeHitRates(scoped, resolvedStat, line, askedSide, opponentAbbr || undefined);
  let modelHit: number | null = null;
  let usedBook = liveSide?.book ?? null;
  const mergedInjuries = await loadMergedLeagueInjuries(league).catch(() => []);
  const injuryFlag = injuryForPlayer({ name: playerName, playerId, teamAbbr: log.player.team }, mergedInjuries);
  const unavailable = injuryBlocksPick(injuryFlag);
  if (!unavailable && !hypothetical && live && liveLine != null) {
    const [board, statyx] = await Promise.all([
      getBoardWithLines(league).catch(() => null),
      getModelRatingsSlate(league),
    ]);
    const matchedGame = findGameFromMatchup(board?.games ?? [], live.matchup);
    const stubGame = matchedGame ?? {
      id: live.eventId || live.id,
      league,
      name: live.matchup ?? playerName,
      shortName: live.matchup ?? playerName,
      startUtc: new Date().toISOString(),
      status: "",
      statusState: "pre" as const,
      statusDetail: "",
      completed: false,
      home: { id: "", abbr: "", name: "", shortName: "" },
      away: { id: "", abbr: "", name: "", shortName: "" },
      provenance: { kind: "MODEL" as const, source: "HoneyHive" },
    };
    const sides = evaluateRowSides(
      { ...live, espnPlayerId: playerId, eventId: live.eventId || matchedGame?.id },
      {
        league,
        games,
        stat: resolvedStat,
        marketKey: live.marketKey,
        playerName,
        game: stubGame,
        injuries: mergedInjuries,
        opponentAllowed: opponentAbbr ? statyxOpponentAllowed(statyx, opponentAbbr, position ?? log.player.position, live.marketKey) : null,
        leagueAvgAllowed: statyxLeagueAllowed(statyx, live.marketKey, position ?? log.player.position) ?? fallbackAllowed(league),
        opponentAbbr: opponentAbbr || undefined,
        teamHint: log.player.team,
        usageFactor: statyxUsageFactor(statyx, playerName, live.marketKey, mergedInjuries, log.player.team, league),
        snapshotId: index.snapshotId,
        modelVersion: PROP_MODEL_VERSION,
      },
      index,
      board?.games,
    );
    const offer = offerFromRow({ ...live, espnPlayerId: playerId, eventId: live.eventId || matchedGame?.id }, askedSide, board?.games);
    modelHit = offer ? sides[askedSide]?.model?.hitProbability ?? null : null;
    usedBook = offer?.book ?? usedBook;
  } else if (!unavailable && hypothetical && line != null) {
    const research = evaluateResearchLine(
      {
        league,
        games,
        stat: resolvedStat,
        marketKey: stat.marketKey ?? resolvedStat,
        playerName,
        game: {
          id: playerId,
          league,
          name: playerName,
          shortName: playerName,
          startUtc: new Date().toISOString(),
          status: "",
          statusState: "pre",
          statusDetail: "",
          completed: false,
          home: { id: "", abbr: "", name: "", shortName: "" },
          away: { id: "", abbr: "", name: "", shortName: "" },
          provenance: { kind: "MODEL", source: "HoneyHive" },
        },
        injuries: mergedInjuries,
        opponentAllowed: null,
        leagueAvgAllowed: fallbackAllowed(league),
        opponentAbbr: opponentAbbr || undefined,
        teamHint: log.player.team,
        memoKey: `prop:${league}:${playerId}:${resolvedStat}`,
      },
      askedSide,
      line,
    );
    modelHit = research.model?.hitProbability ?? null;
    usedBook = null;
  }
  const windowLabel = limit === 99 ? "this season" : `the last ${Math.min(limit, table.values.length || limit)} games`;
  const splitLabel = homeOnly ? " at home" : awayOnly ? " on the road" : "";
  const seasonValues = games.map((game) => game.stats[resolvedStat]).filter((value): value is number => typeof value === "number");
  const seasonTotal = seasonValues.reduce((acc, value) => acc + value, 0);
  const seasonText = seasonValues.length && limit !== 99 ? ` ${playerName} has ${fmt(seasonTotal)} ${stat.label} across ${seasonValues.length} games this season.` : "";
  const sampleLabel = rates?.l10.label ?? `${rates?.l10.available ?? 0} available`;
  const h2hText = opponentAbbr
    ? h2hAmbiguous || !opponentGames.length
      ? ` Head-to-head vs ${opponentAbbr} is unavailable.`
      : opponentGames.length && !(rates?.h2h.total)
        ? ` Head-to-head vs ${opponentAbbr}: ${rates?.h2h.hits ?? 0}/${rates?.h2h.total ?? 0} decided from ${opponentGames.length} game${opponentGames.length === 1 ? "" : "s"}.`
        : ` Head-to-head vs ${opponentAbbr}: ${rates?.h2h.hits ?? 0}/${rates?.h2h.total ?? 0} decided.`
    : "";
  const lastFiveText = lastFive.n ? ` Last 5 total ${fmt(lastFive.total)} and average ${fmt(lastFive.average ?? 0)}.` : "";
  const availabilityText = unavailable ? ` ${availabilityNote(injuryFlag)}` : "";
  const lineText =
    unavailable
      ? `${availabilityNote(injuryFlag)} Recent game logs are still shown for research.`
      : line == null
      ? "No live prop line is posted right now."
        : hypothetical
        ? `Research only. ${HYPOTHETICAL_THRESHOLD}: ${askedSide} ${line} ${stat.label} is not a live posted price, so there is no live price or priced edge. ${playerName} hit that side in ${rates?.l10.hits ?? 0} of ${rates?.l10.total ?? 0} decided games (${sampleLabel}).${modelHit == null ? "" : ` The research hit chance is ${fmt(modelHit)}%.`}${h2hText}`
        : `The live line is ${askedSide} ${line} ${stat.label}${usedBook ? ` at ${usedBook}` : ""}. ${playerName} hit the ${askedSide} in ${rates?.l10.hits ?? 0} of ${rates?.l10.total ?? 0} decided games (${sampleLabel})${modelHit == null ? "" : `, and the model hit chance is ${fmt(modelHit)}%`}.${h2hText}`;
  return nowAnswer(
    league,
    question,
    "ESPN game log",
    avg == null
      ? `${playerName} does not have a recent ${stat.label} game log yet.`
              : `${playerName} has ${fmt(table.values.reduce((acc, value) => acc + value, 0))} ${stat.label} and averaged ${fmt(avg)} ${stat.label}${splitLabel} over ${windowLabel}.${lastFiveText}${seasonText} ${lineText}${unavailable ? "" : availabilityText}`,
    {
      emblem: {
        name: playerName,
        logo: log.player.headshot || resolveHeadshot(league, { playerId }),
        color: team?.color,
        image: log.player.headshot || resolveHeadshot(league, { playerId }),
      },
      callout: rates?.l10.pct != null ? `${askedSide === "under" ? "Under" : "Over"} hit rate ${fmt(rates.l10.pct)}% in the last 10` : undefined,
      hits,
      columns: table.columns,
      rows: table.rows.map((row) => ({
        ...row,
        kind: "player" as const,
        playerId,
        headshot: log.player.headshot,
        href: `/props/${league}/${playerId}?stat=${encodeURIComponent(stat.stat)}&name=${encodeURIComponent(playerName)}`,
      })),
      average: table.average,
      total: table.total,
    },
  );
}

async function answerTeam(league: LeagueId, question: string, hits: AskAnswer["hits"]): Promise<AskAnswer | null> {
  const teams = await getTeams(league).catch(() => [] as TeamRef[]);
  const text = normalizeName(question);
  const team =
    teams.find((item) => teamMatches(item, text)) ??
    teams.find((item) => text.split(" ").some((part) => part.length > 2 && teamMatches(item, part))) ??
    teams.find((item) => hits.some((hit) => hit.type === "team" && hit.id === item.id));
  if (!team) return null;
  const results = await getTeamSeasonResults(league, team.id);
  const homeOnly = /\bhome\b/.test(text);
  const awayOnly = /\baway\b|\broad\b/.test(text);
  const scoped = results.filter((game) => (homeOnly ? game.home : awayOnly ? !game.home : true)).slice(0, 12);
  const wins = scoped.filter((game) => game.teamScore > game.oppScore).length;
  const losses = scoped.filter((game) => game.teamScore < game.oppScore).length;
  const board = await boardFor(league);
  const slate = board.games.filter((game) => game.home.id === team.id || game.away.id === team.id || game.home.abbr === team.abbr || game.away.abbr === team.abbr);
  let atsWins = 0;
  let atsLosses = 0;
  let atsPush = 0;
  let overs = 0;
  let unders = 0;
  for (const game of slate) {
    if (game.statusState !== "post" && !game.completed) continue;
    const homeScore = Number(game.home.score);
    const awayScore = Number(game.away.score);
    if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore)) continue;
    const isHome = game.home.id === team.id || game.home.abbr === team.abbr;
    const spread = isHome ? game.odds?.spreadHome?.line : game.odds?.spreadAway?.line;
    if (spread != null) {
      const margin = (isHome ? homeScore - awayScore : awayScore - homeScore) + spread;
      if (margin > 0) atsWins += 1;
      else if (margin < 0) atsLosses += 1;
      else atsPush += 1;
    }
    if (game.odds?.total != null) {
      const combined = homeScore + awayScore;
      if (combined > game.odds.total) overs += 1;
      else if (combined < game.odds.total) unders += 1;
    }
  }
  const wantsAts = /\bats\b|against the spread|cover/.test(text);
  const wantsOu = /\bo\/u\b|over under|totals?|over\/under/.test(text);
  const place = homeOnly ? " at home" : awayOnly ? " on the road" : "";
  const record = `${wins}-${losses}`;
  let answer = `${team.name} are ${record}${place} in the ${scoped.length} most recent completed games on the ESPN schedule.`;
  if (wantsAts) {
    answer =
      atsWins + atsLosses + atsPush
        ? `${team.name} are ${atsWins}-${atsLosses}${atsPush ? `-${atsPush}` : ""} against the spread on completed games from this week.`
        : `${team.name} do not have a completed against-the-spread result from this week yet. Their recent straight-up record is ${record}${place}.`;
  } else if (wantsOu) {
    answer =
      overs + unders
        ? `${team.name} games from this week's completed slate went Over ${overs} and Under ${unders}.`
        : `${team.name} do not have a completed Over/Under result from this week yet.`;
  }
  return nowAnswer(league, question, "ESPN schedule", answer, {
    emblem: { name: team.name, logo: team.logo, color: team.color },
    hits,
    columns: [
      { key: "date", label: "Date" },
      { key: "score", label: "Score" },
      { key: "site", label: "Site" },
    ],
    rows: scoped.map((game) => ({
      id: game.eventId,
      label: game.date.slice(0, 10),
      sublabel: game.oppAbbr,
      cells: {
        date: game.date.slice(0, 10),
        score: `${game.teamScore}–${game.oppScore}`,
        site: game.home ? "Home" : "Away",
      },
      href: `/games/${league}/${game.eventId}`,
      kind: "game" as const,
    })),
  });
}

async function answerMatchup(league: LeagueId, question: string, hits: AskAnswer["hits"]): Promise<AskAnswer | null> {
  const parts = question.split(/\bvs\.?\b|\bversus\b|@|\bat\b/i).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const teams = await getTeams(league).catch(() => [] as TeamRef[]);
  const left = teams.find((team) => teamMatches(team, parts[0]));
  const right = teams.find((team) => teamMatches(team, parts[1]));
  if (!left || !right) return null;
  const board = await boardFor(league);
  const game =
    board.games.find(
      (item) =>
        (item.away.id === left.id || item.away.abbr === left.abbr) && (item.home.id === right.id || item.home.abbr === right.abbr),
    ) ??
    board.games.find(
      (item) =>
        (item.away.id === right.id || item.away.abbr === right.abbr) && (item.home.id === left.id || item.home.abbr === left.abbr),
    ) ??
    null;
  const [leftResults, rightResults] = await Promise.all([
    getTeamSeasonResults(league, left.id).catch(() => []),
    getTeamSeasonResults(league, right.id).catch(() => []),
  ]);
  const projection = game ? projectGame(game, game.away.id === left.id ? leftResults : rightResults, game.home.id === right.id ? rightResults : leftResults) : null;
  const markets = LEAGUE_MAP[league].propMarkets.slice(0, 2);
  const propGroups = await Promise.all(markets.map((market) => getProps(league, market.key).catch(() => ({ rows: [] as PropRow[] }))));
  const keyPlayers = propGroups
    .flatMap((group) => group.rows)
    .filter((row) => game && findGameFromMatchup([game], row.matchup))
    .slice(0, 4);
  const odds = game?.odds;
  const status =
    !game
      ? `${left.shortName || left.name} and ${right.shortName || right.name} do not have a game on the current board.`
      : game.statusState === "pre"
        ? `${game.away.abbr} at ${game.home.abbr} has not started.`
        : game.statusState === "in"
          ? `${game.away.abbr} ${game.away.score ?? "—"}, ${game.home.abbr} ${game.home.score ?? "—"} and the game is live.`
          : `${game.away.abbr} ${game.away.score ?? "—"}, ${game.home.abbr} ${game.home.score ?? "—"} is final.`;
  const lineText = odds
    ? ` ${game?.statusState === "in" ? "Live" : "Posted"} spread ${odds.details ?? "—"}, total ${odds.total ?? "—"}.`
    : "";
  const modelText =
    projection?.awayMean != null && projection.homeMean != null
      ? ` The model projects ${game?.away.abbr} ${fmt(projection.awayMean)} and ${game?.home.abbr} ${fmt(projection.homeMean)}${projection.totalMean != null ? `, total ${fmt(projection.totalMean)}` : ""}.`
      : "";
  return nowAnswer(league, question, "ESPN scoreboard", `${status}${lineText}${modelText}`.trim(), {
    emblem: { name: `${left.abbr} vs ${right.abbr}`, logo: left.logo, color: right.color },
    hits,
    columns: [
      { key: "team", label: "Team" },
      { key: "record", label: "Recent wins" },
      { key: "score", label: "Score" },
    ],
    rows: [
      {
        id: left.id,
        label: left.abbr,
        sublabel: left.shortName,
        logo: left.logo,
        kind: "team",
        href: game ? `/games/${league}/${game.id}` : undefined,
        cells: {
          team: left.abbr,
          record: String(leftResults.filter((row) => row.teamScore > row.oppScore).length),
          score: game ? (game.away.abbr === left.abbr ? game.away.score ?? "—" : game.home.score ?? "—") : "—",
        },
      },
      {
        id: right.id,
        label: right.abbr,
        sublabel: right.shortName,
        logo: right.logo,
        kind: "team",
        href: game ? `/games/${league}/${game.id}` : undefined,
        cells: {
          team: right.abbr,
          record: String(rightResults.filter((row) => row.teamScore > row.oppScore).length),
          score: game ? (game.away.abbr === right.abbr ? game.away.score ?? "—" : game.home.score ?? "—") : "—",
        },
      },
      ...keyPlayers.map((row) => ({
        id: row.id,
        label: row.playerName,
        sublabel: `${fullPropMarket(row.market, row.marketKey)} ${row.over.line ?? row.under.line ?? ""}`.trim(),
        kind: "player" as const,
        href: row.espnPlayerId ? `/props/${league}/${row.espnPlayerId}` : `/props?league=${league}&q=${encodeURIComponent(row.playerName)}`,
        cells: { team: row.market, record: row.over.line == null ? "—" : String(row.over.line), score: row.over.odds == null ? "—" : String(row.over.odds) },
      })),
    ],
  });
}

async function answerLeaders(league: LeagueId, question: string, hits: AskAnswer["hits"]): Promise<AskAnswer> {
  const research = await buildResearch(league);
  const text = normalizeName(question);
  const card =
    research.leaders.find((item) => text.includes(normalizeName(item.label)) || item.key.toLowerCase().includes(text.split(" ").find((part) => part.length > 4) ?? "___")) ??
    research.leaders[0];
  if (!card?.rows.length) {
    return nowAnswer(league, question, "ESPN leaders", `HoneyHive does not have ${league.toUpperCase()} leaders loaded right now.`, { hits });
  }
  return nowAnswer(league, question, "ESPN leaders", `${card.rows[0].name} leads ${league.toUpperCase()} in ${card.label.toLowerCase()} with ${card.rows[0].value}.`, {
    emblem: { name: card.rows[0].name, logo: card.rows[0].headshot, color: card.rows[0].color, image: card.rows[0].headshot },
    hits,
    columns: [
      { key: "team", label: "Team" },
      { key: "value", label: card.label },
    ],
    rows: card.rows.map((row) => ({
      id: row.id || row.name,
      label: row.name,
      sublabel: row.team,
      logo: row.logo,
      headshot: row.headshot,
      playerId: row.id,
      kind: "player" as const,
      href: row.href,
      cells: { team: row.team, value: row.value },
    })),
  });
}

async function answerStreaks(league: LeagueId, question: string, hits: AskAnswer["hits"]): Promise<AskAnswer> {
  const research = await buildResearch(league);
  const rows = research.spotlights.filter((card) => /straight|cleared/i.test(card.callout));
  const source = rows.length ? rows : research.spotlights;
  if (!source.length) {
    return nowAnswer(league, question, "ESPN game logs", `No hot streaks are showing for ${league.toUpperCase()} right now.`, { hits });
  }
  return nowAnswer(league, question, "ESPN game logs", `${source[0].name}: ${source[0].callout}.`, {
    emblem: { name: source[0].name, image: source[0].headshot, logo: source[0].headshot, color: source[0].color },
    hits,
    columns: [
      { key: "team", label: "Team" },
      { key: "note", label: "Streak" },
    ],
    rows: source.map((card) => ({
      id: card.id,
      label: card.name,
      sublabel: card.team,
      headshot: card.headshot,
      playerId: card.id,
      kind: "player" as const,
      href: card.href,
      cells: { team: card.team, note: card.callout },
    })),
  });
}

async function answerProps(league: LeagueId, question: string, hits: AskAnswer["hits"]): Promise<AskAnswer> {
  const text = normalizeName(question);
  if (/big money|sharp|splits/.test(text)) {
    const splits = await getSplits(league).catch(() => ({ games: [] }));
    const rows = splits.games
      .flatMap((game) =>
        game.markets.flatMap((market) =>
          market.sides
            .filter((side) => side.moneyPct != null && side.betsPct != null && side.moneyPct - side.betsPct >= 8)
            .map((side) => ({
              id: `${game.sourceGameId}-${market.market}-${side.side}`,
              label: `${game.awayAbbr ?? game.away} @ ${game.homeAbbr ?? game.home}`,
              sublabel: `${side.label} ${marketLabel(market.market)}`,
              href: `/splits?league=${league}`,
              cells: {
                bets: side.betsPct == null ? "—" : `${Math.round(side.betsPct)}%`,
                money: side.moneyPct == null ? "—" : `${Math.round(side.moneyPct)}%`,
              },
            })),
        ),
      )
      .slice(0, 8);
    return nowAnswer(
      league,
      question,
      "Public betting splits",
      rows.length
        ? `${rows[0].label} has bigger money on ${rows[0].sublabel} than the share of bets.`
        : `No big-money split stands out in ${league.toUpperCase()} right now.`,
      {
        hits,
        columns: [
          { key: "bets", label: "% of bets" },
          { key: "money", label: "% of money" },
        ],
        rows,
      },
    );
  }

  const requested = requestedStat(question);
  const market = requested?.marketKey
    ? { stat: requested.stat, label: requested.label, marketKey: requested.marketKey }
    : detectStat(league, question);
  const props = await getProps(league, market.marketKey).catch(() => ({ rows: [] as PropRow[] }));
  const identifiedBoard = await Promise.all(
    props.rows.map(async (row) => ({ ...row, espnPlayerId: row.espnPlayerId || (await findPlayerId(league, row.playerName).catch(() => null)) || undefined })),
  );
  const index = buildQuoteIndex(identifiedBoard);
  const indexed = attachIndexQuotes(identifiedBoard, index);
  const [board, mergedInjuries, statyx] = await Promise.all([
    getBoardWithLines(league).catch(() => null),
    loadMergedLeagueInjuries(league).catch(() => []),
    getModelRatingsSlate(league),
  ]);
  const sample = filterAvailablePropRows(indexed, mergedInjuries).slice(0, 10);
  const scored = [];
  for (const row of sample) {
    const playerId = row.espnPlayerId ?? (await findPlayerId(league, row.playerName).catch(() => null));
    const sideKey = /\bunder\b/.test(text) ? "under" : "over";
    const line = sideKey === "under" ? row.under.line : row.over.line;
    if (!playerId || line == null) continue;
    const log = await getPlayerGameLog(league, playerId).catch(() => null);
    if (!log) continue;
    const matchedGame = findGameFromMatchup(board?.games ?? [], row.matchup);
    const stubGame = matchedGame ?? {
      id: row.eventId || row.id,
      league,
      name: row.matchup ?? row.playerName,
      shortName: row.matchup ?? row.playerName,
      startUtc: new Date().toISOString(),
      status: "",
      statusState: "pre" as const,
      statusDetail: "",
      completed: false,
      home: { id: "", abbr: "", name: "", shortName: "" },
      away: { id: "", abbr: "", name: "", shortName: "" },
      provenance: { kind: "MODEL" as const, source: "HoneyHive" },
    };
    const sides = evaluateRowSides(
      { ...row, espnPlayerId: playerId, eventId: row.eventId || matchedGame?.id },
      {
        league,
        games: log.games,
        stat: market.stat,
        marketKey: row.marketKey,
        playerName: row.playerName,
        game: stubGame,
        injuries: mergedInjuries,
        opponentAllowed: null,
        leagueAvgAllowed: statyxLeagueAllowed(statyx, row.marketKey, row.position) ?? fallbackAllowed(league),
        teamHint: row.teamHint ?? undefined,
        usageFactor: statyxUsageFactor(statyx, row.playerName, row.marketKey, mergedInjuries, row.teamHint, league),
        snapshotId: index.snapshotId,
        modelVersion: PROP_MODEL_VERSION,
      },
      index,
      board?.games,
    );
    const rates = sides[sideKey]?.hitRates ?? computeHitRates(log.games, market.stat, line, sideKey);
    const modelHit = sides[sideKey]?.model?.hitProbability ?? null;
    scored.push({ row, playerId, log, rates, modelHit, line });
  }
  const rankMetric = (value: number | null | undefined) => (typeof value === "number" && Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY);
  const compareRank = (left: number, right: number) => (left === right ? 0 : right > left ? 1 : -1);
  scored.sort(
    (a, b) =>
      compareRank(rankMetric(a.modelHit), rankMetric(b.modelHit)) ||
      compareRank(rankMetric(a.rates.l10.pct), rankMetric(b.rates.l10.pct)) ||
      b.rates.l10.total - a.rates.l10.total ||
      a.row.playerName.localeCompare(b.row.playerName),
  );
  const side = /under/.test(text) ? "Under" : "Over";
  return nowAnswer(
    league,
    question,
    "HoneyHive hit-chance model",
    scored.length
      ? `${scored[0].row.playerName} has the highest ${side.toLowerCase()} hit chance on the ${market.label} board at ${scored[0].modelHit == null ? "—" : `${fmt(scored[0].modelHit)}%`}.`
      : `No ${market.label} props with a hit chance are ready for ${league.toUpperCase()} right now.`,
    {
      hits,
      columns: [
        { key: "line", label: "Line" },
        { key: "hit", label: "Hit chance" },
        { key: "last10", label: "Last 10" },
      ],
      rows: scored.map((item) => ({
        id: item.row.id,
        label: item.row.playerName,
        sublabel: `${fullPropMarket(item.row.market, item.row.marketKey)} ${side} ${item.line}`,
        headshot: item.log.player.headshot || resolveHeadshot(league, { playerId: item.playerId }),
        playerId: item.playerId,
        kind: "player" as const,
        href: `/props/${league}/${item.playerId}?stat=${encodeURIComponent(market.stat)}&line=${item.line}&name=${encodeURIComponent(item.row.playerName)}`,
        cells: {
          line: String(item.line),
          hit: item.modelHit == null ? "—" : `${fmt(item.modelHit)}%`,
          last10: item.rates.l10.pct == null ? "—" : `${fmt(item.rates.l10.pct)}%`,
        },
      })),
    },
  );
}

export async function runHoneyHiveSearch(leagueInput: LeagueId, question: string): Promise<AskAnswer> {
  const league = inferLeague(question, leagueInput);
  const intent = routeAskIntent(question);
  return cached(askCacheKey({ league, question, book: intent.book, modelVersion: PROP_MODEL_VERSION }), 8 * 60_000, async () => {
    const hits = await searchAll(question, league).catch(() => []);
    const text = normalizeName(question);
    const slate = intent.market ? (await getProps(league, intent.market).catch(() => ({ rows: [] as PropRow[] }))).rows : undefined;
    if (intent.route === "leaders" || /lead|leader|most|rank/.test(text)) return answerLeaders(league, question, hits);
    if (intent.route === "streaks" || /streak|hot/.test(text)) return answerStreaks(league, question, hits);
    if (intent.route === "player-prop" || intent.route === "player") {
      const player = await answerPlayer(league, question, hits, slate);
      if (player) return player;
    }
    if (/hit chance|best over|best under|highest hit|big money|edge|props?/.test(text) && !hits.some((hit) => hit.type === "player") && intent.route !== "player-prop") {
      return answerProps(league, question, hits);
    }
    if ((intent.route === "matchup" || /\bvs\.?\b|\bversus\b|@/.test(question)) && intent.route !== "player-prop" && intent.route !== "player") {
      const matchup = await answerMatchup(league, question, hits);
      if (matchup) return matchup;
    }
    if (intent.route === "team" || /record|\bats\b|against the spread|home record|away record|over under|o\/u/.test(text)) {
      const team = await answerTeam(league, question, hits);
      if (team) return team;
    }
    const player = await answerPlayer(league, question, hits, slate);
    if (player) return player;
    const team = await answerTeam(league, question, hits);
    if (team) return team;
    const matchup = await answerMatchup(league, question, hits);
    if (matchup) return matchup;
    return nowAnswer(
      league,
      question,
      "HoneyHive search",
      hits.length
        ? `HoneyHive found ${hits.length} live matches for “${question}”. Open a player, team, or game for the full stat table.`
        : `No live HoneyHive match for “${question}”. Try a player, team, matchup, or leader question in ${league.toUpperCase()}.`,
      { hits },
    );
  });
}

function enrichStatMuseRows(statmuse: AskAnswer, honey: AskAnswer): AskAnswer {
  const byName = new Map(honey.rows.filter((row) => row.headshot || row.playerId).map((row) => [normalizeName(row.label), row]));
  return {
    ...statmuse,
    emblem: honey.emblem?.image ? honey.emblem : statmuse.emblem,
    callout: honey.callout ?? statmuse.callout,
    hits: honey.hits.length ? honey.hits : statmuse.hits,
    rows: statmuse.rows.map((row) => {
      const match = byName.get(normalizeName(row.label));
      if (!match) return row;
      return {
        ...row,
        headshot: match.headshot ?? row.headshot,
        playerId: match.playerId ?? row.playerId,
        href: match.href ?? row.href,
        kind: match.kind ?? row.kind,
        logo: row.logo ?? match.logo,
      };
    }),
  };
}

function usefulHoneyNote(honey: AskAnswer, statmuse: AskAnswer) {
  const text = honey.answer.trim();
  if (!text || text === statmuse.answer) return false;
  if (/does not have a recent|no live honeyhive match|do not have a completed|not available/i.test(text)) return false;
  const columns = statmuse.columns.map((column) => column.key.toUpperCase()).join(" ");
  if (/PASSING/.test(columns) === false && /passing yards|pass yds|passing touchdowns/i.test(text) && /RUSHING|RECEIVING/.test(columns)) {
    return false;
  }
  return honey.rows.some((row) => Object.values(row.cells).some((cell) => cell && cell !== "—")) || /averaged|live line|hit chance|cleared/i.test(text);
}

export function mergeAskAnswers(statmuse: AskAnswer | null, honey: AskAnswer): AskAnswer {
  if (!statmuse || !usableStatMuse(statmuse, honey.question)) return honey;
  const merged = enrichStatMuseRows(statmuse, honey);
  const honeyNote = usefulHoneyNote(honey, statmuse) ? ` HoneyHive adds: ${honey.answer}` : "";
  return {
    ...merged,
    answer: `${statmuse.answer}${honeyNote}`.trim(),
    columns: (statmuse.columns.length ? statmuse.columns : honey.columns).map((column) => ({
      ...column,
      label: shortStatLabel(column.label || column.key),
    })),
    rows: statmuse.rows.length ? merged.rows : honey.rows,
    average: statmuse.rows.length ? statmuse.average : honey.average,
    total: statmuse.rows.length ? statmuse.total : honey.total,
    provenance: { kind: "LIVE", source: "StatMuse + HoneyHive", fetchedAt: new Date().toISOString() },
  };
}

export async function answerAsk(league: LeagueId, question: string): Promise<AskAnswer> {
  const resolved = inferLeague(question, league);
  const { applyAskTuning, loadTuning } = await import("./tuning");
  const tuning = await loadTuning().catch(() => null);
  const tuned = tuning ? applyAskTuning(question, tuning) : question;
  const honey = await runHoneyHiveSearch(resolved, tuned);
  if (tuning?.ask.answerNote) {
    return { ...honey, answer: `${honey.answer} ${tuning.ask.answerNote}`.trim() };
  }
  return honey;
}

