import { getMlbResearchSlate, getPlayerGameLog, getScoreboard, getTeams, searchPlayers } from "./espn";
import { cached, normalizeName } from "./http";
import { LEAGUE_MAP } from "./leagues";
import { buildResearch } from "./research";
import { searchAll } from "./search";
import { getRecentTeamResults } from "./team-results";
import type { GameLogEntry, LeagueId, TeamRef } from "./types";
import type { AskAnswer, AskColumn, AskRow } from "./ask-types";

function fmt(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function primaryStat(league: LeagueId) {
  return LEAGUE_MAP[league].propMarkets[0];
}

function streakCallout(games: GameLogEntry[], stat: string, label: string, line: number) {
  let streak = 0;
  for (const game of games) {
    if ((game.stats[stat] ?? 0) > line) streak += 1;
    else break;
  }
  const last = games.slice(0, 10);
  const hits = last.filter((game) => (game.stats[stat] ?? 0) > line).length;
  if (streak >= 3) return `Cleared ${line} ${label} in ${streak} straight games`;
  if (last.length) return `Cleared ${line} ${label} in ${hits} of last ${last.length}`;
  return undefined;
}

function logTable(games: GameLogEntry[], stat: string, label: string, teams: TeamRef[]) {
  const columns: AskColumn[] = [
    { key: "date", label: "Date" },
    { key: "opp", label: "Opp" },
    { key: "result", label: "Result" },
    { key: "stat", label: label },
  ];
  const rows: AskRow[] = games.slice(0, 10).map((game) => {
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
  const values = games.slice(0, 10).map((game) => game.stats[stat]).filter((value): value is number => typeof value === "number");
  const sum = values.reduce((acc, value) => acc + value, 0);
  return {
    columns,
    rows,
    average: { date: "", opp: "", result: "", stat: values.length ? fmt(sum / values.length) : "—" },
    total: { date: "", opp: "", result: "", stat: values.length ? fmt(sum) : "—" },
  };
}

async function boardFor(league: LeagueId) {
  if (league === "mlb") {
    const current = await getScoreboard("mlb");
    if (current.offseason) return getMlbResearchSlate();
    return current;
  }
  return getScoreboard(league);
}

export async function answerFromHoneyHive(league: LeagueId, question: string): Promise<AskAnswer> {
  return cached(`ask:fallback:${league}:${normalizeName(question)}`, 10 * 60_000, async () => {
    const stop = new Set(["who", "leads", "lead", "the", "in", "for", "last", "games", "game", "passing", "rushing", "receiving", "yards", "points", "rebounds", "assists", "touchdowns", "home", "runs", "nfl", "nba", "mlb", "ncaaf", "college", "football"]);
    const narrowed = normalizeName(question)
      .split(" ")
      .filter((part) => part && !stop.has(part) && !/^\d+$/.test(part))
      .join(" ");
    let hits = await searchAll(narrowed || question, league);
    if (!hits.length && narrowed !== normalizeName(question)) hits = await searchAll(question, league);
    if (/lead|leader|most|rank/i.test(question)) {
      const research = await buildResearch(league);
      const card = research.leaders[0];
      if (card?.rows.length) {
        return {
          league,
          question,
          source: "honeyhive" as const,
          provenance: { kind: "LIVE" as const, source: "ESPN leaders", fetchedAt: new Date().toISOString() },
          answer: `${card.rows[0].name} leads ${league.toUpperCase()} in ${card.label.toLowerCase()} with ${card.rows[0].value}.`,
          emblem: { name: card.rows[0].name, logo: card.rows[0].headshot, color: card.rows[0].color, image: card.rows[0].headshot },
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
            kind: "player",
            href: row.href,
            cells: { team: row.team, value: row.value },
          })),
          hits,
        };
      }
    }
    const teams = await getTeams(league).catch(() => [] as TeamRef[]);
    const searchedPlayers = narrowed ? await searchPlayers(narrowed, league).catch(() => []) : [];
    const playerHit =
      hits.find((hit) => hit.type === "player") ??
      (searchedPlayers[0]
        ? { type: "player" as const, league, id: searchedPlayers[0].id, title: searchedPlayers[0].name, subtitle: "", href: "" }
        : hits.find((hit) => hit.type === "prop"));
    const teamHit = hits.find((hit) => hit.type === "team");
    const gameHit = hits.find((hit) => hit.type === "game");
    const market = primaryStat(league);

    if (playerHit) {
      const playerId = playerHit.type === "player" ? playerHit.id : undefined;
      const name = playerHit.type === "player" ? playerHit.title : playerHit.title.replace(/\s+(Pass Yds|Rush Yds|Rec Yds|Points|Rebounds|Assists|Hits).*$/i, "");
      const resolvedId = playerId ?? hits.find((hit) => hit.type === "player")?.id;
      if (resolvedId) {
        const log = await getPlayerGameLog(league, resolvedId);
        const playerName = /^\d+$/.test(log.player.name) ? name : log.player.name || name;
        const team = teams.find((item) => item.abbr === log.player.team);
        const values = log.games.slice(0, 10).map((game) => game.stats[market.stat]).filter((value): value is number => typeof value === "number");
        const avg = values.length ? values.reduce((acc, value) => acc + value, 0) / values.length : null;
        const line = avg == null ? 0 : Math.round(avg * 2) / 2;
        const table = logTable(log.games, market.stat, market.label, teams);
        return {
          league,
          question,
          source: "honeyhive",
          provenance: { kind: "LIVE", source: "ESPN game log", fetchedAt: new Date().toISOString() },
          answer:
            avg == null
              ? `${playerName} does not have a recent ${market.label} game log yet.`
              : `${playerName} has averaged ${fmt(avg)} ${market.label} over the last ${values.length} games.`,
          emblem: { name: playerName, logo: log.player.headshot, color: team?.color, image: log.player.headshot },
          callout: streakCallout(log.games, market.stat, market.label, line),
          hits,
          ...table,
        };
      }
    }

    if (teamHit) {
      const team = teams.find((item) => item.id === teamHit.id) ?? teams.find((item) => normalizeName(item.name) === normalizeName(teamHit.title));
      if (team) {
        if (!team.logo) {
          const board = await boardFor(league);
          const side = board.games.flatMap((game) => [game.home, game.away]).find((item) => item.id === team.id || item.abbr === team.abbr);
          if (side?.logo) team.logo = side.logo;
          if (side?.color && !team.color) team.color = side.color;
        }
        const results = await getRecentTeamResults(league, team.id, 10);
        const wins = results.filter((game) => game.teamScore > game.oppScore).length;
        const ppg = results.length ? results.reduce((acc, game) => acc + game.teamScore, 0) / results.length : null;
        let winStreak = 0;
        for (const game of results) {
          if (game.teamScore > game.oppScore) winStreak += 1;
          else break;
        }
        const columns: AskColumn[] = [
          { key: "date", label: "Date" },
          { key: "score", label: "Score" },
          { key: "margin", label: "Margin" },
        ];
        const rows: AskRow[] = results.map((game) => ({
          id: game.eventId,
          label: game.date.slice(0, 10),
          cells: {
            date: game.date.slice(0, 10),
            score: `${game.teamScore}–${game.oppScore}`,
            margin: `${game.teamScore - game.oppScore > 0 ? "+" : ""}${game.teamScore - game.oppScore}`,
          },
        }));
        const margins = results.map((game) => game.teamScore - game.oppScore);
        const marginSum = margins.reduce((acc, value) => acc + value, 0);
        return {
          league,
          question,
          source: "honeyhive",
          provenance: { kind: "LIVE", source: "ESPN schedule", fetchedAt: new Date().toISOString() },
          answer:
            ppg == null
              ? `${team.name} does not have recent completed games on the ESPN schedule.`
              : `${team.name} are ${wins}-${results.length - wins} in their last ${results.length}, averaging ${fmt(ppg)} points.`,
          emblem: { name: team.name, logo: team.logo, color: team.color },
          callout: winStreak >= 3 ? `Won ${winStreak} straight games` : undefined,
          columns,
          rows,
          average: { date: "", score: "", margin: margins.length ? fmt(marginSum / margins.length) : "—" },
          total: { date: "", score: "", margin: margins.length ? fmt(marginSum) : "—" },
          hits,
        };
      }
    }

    if (gameHit) {
      const board = await boardFor(league);
      const game = board.games.find((item) => item.id === gameHit.id);
      if (game) {
        const score =
          game.statusState === "pre"
            ? `${game.away.abbr} at ${game.home.abbr} has not started.`
            : `${game.away.abbr} ${game.away.score ?? "—"}, ${game.home.abbr} ${game.home.score ?? "—"}.`;
        return {
          league,
          question,
          source: "honeyhive",
          provenance: { kind: "LIVE", source: "ESPN scoreboard", fetchedAt: new Date().toISOString() },
          answer: `${score} ${game.odds?.details ? `The posted spread is ${game.odds.details}.` : ""} ${game.odds?.total != null ? `The total is ${game.odds.total}.` : ""}`.trim(),
          emblem: { name: `${game.away.abbr} @ ${game.home.abbr}`, logo: game.away.logo, color: game.home.color },
          columns: [
            { key: "team", label: "Team" },
            { key: "record", label: "Record" },
            { key: "score", label: "Score" },
          ],
          rows: [game.away, game.home].map((team) => ({
            id: team.id,
            label: team.abbr,
            sublabel: team.shortName,
            logo: team.logo,
            cells: { team: team.abbr, record: team.record ?? "—", score: game.statusState === "pre" ? "—" : (team.score ?? "—") },
          })),
          hits,
        };
      }
    }

    return {
      league,
      question,
      source: "honeyhive",
      provenance: { kind: "LIVE", source: "HoneyHive search", fetchedAt: new Date().toISOString() },
      answer: hits.length
        ? `HoneyHive found ${hits.length} live matches for “${question}”. Open a player, team, or game for the full stat table.`
        : `No live HoneyHive match for “${question}”. Try a player, team, or matchup in ${league.toUpperCase()}.`,
      columns: [],
      rows: [],
      hits,
    };
  });
}
