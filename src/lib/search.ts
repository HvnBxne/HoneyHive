import { gameSearchBlob, getMlbResearchSlate, getScoreboard, getTeams, searchPlayers } from "./espn";
import { LEAGUES } from "./leagues";
import { normalizeName } from "./http";
import { fullPropMarket } from "./pick-label";
import { getProps, uniquePropRows } from "./props";
import type { LeagueId, SearchHit } from "./types";

export async function searchAll(query: string, league?: LeagueId): Promise<SearchHit[]> {
  const stop = new Set(["vs", "at", "v", "the"]);
  const q = normalizeName(query)
    .split(" ")
    .filter((part) => part && !stop.has(part))
    .join(" ");
  if (!q) return [];
  const hits: SearchHit[] = [];
  const leagues = league ? LEAGUES.filter((l) => l.id === league) : LEAGUES;

  for (const meta of leagues) {
    if (normalizeName(meta.label).includes(q) || meta.id.includes(q)) {
      hits.push({
        type: "league",
        league: meta.id,
        id: meta.id,
        title: meta.label,
        subtitle: "League",
        href: `/games?league=${meta.id}`,
      });
    }
  }

  const boards = await Promise.all(
    leagues.map(async (meta) => {
      if (meta.id === "mlb") {
        const current = await getScoreboard("mlb");
        if (current.offseason) return getMlbResearchSlate();
        return current;
      }
      return getScoreboard(meta.id);
    }),
  );

  for (const board of boards) {
    for (const game of board.games) {
      if (gameSearchBlob(game).includes(q) || q.split(" ").every((part) => gameSearchBlob(game).includes(part))) {
        hits.push({
          type: "game",
          league: game.league,
          id: game.id,
          title: `${game.away.abbr} @ ${game.home.abbr}`,
          subtitle: `${game.league.toUpperCase()} · ${game.statusDetail}${game.odds?.details ? ` · ${game.odds.details}` : ""}`,
          href: `/games/${game.league}/${game.id}`,
        });
      }
    }
  }

  const teamLists = await Promise.all(leagues.map((meta) => getTeams(meta.id).then((teams) => ({ league: meta.id, teams }))));
  for (const list of teamLists) {
    for (const team of list.teams) {
      const blob = normalizeName([team.name, team.abbr, team.shortName, team.location, team.nickname].filter(Boolean).join(" "));
      if (blob.includes(q)) {
        hits.push({
          type: "team",
          league: list.league,
          id: team.id,
          title: team.name,
          subtitle: `${list.league.toUpperCase()} · ${team.abbr}`,
          href: `/games?league=${list.league}&q=${encodeURIComponent(team.abbr || team.name)}`,
        });
      }
    }
  }

  const players = await searchPlayers(query, league);
  for (const player of players.slice(0, 8)) {
    hits.push({
      type: "player",
      league: player.league,
      id: player.id,
      title: player.name,
      subtitle: `${player.league.toUpperCase()} player`,
      href: `/props/${player.league}/${player.id}?name=${encodeURIComponent(player.name)}`,
      headshot: player.headshot,
    });
  }

  if (q.length >= 3) {
    for (const meta of leagues) {
      try {
        const groups = await Promise.all(meta.propMarkets.map((market) => getProps(meta.id, market.key).catch(() => ({ rows: [] }))));
        for (const prop of uniquePropRows(groups.flatMap((group) => group.rows))) {
          if (normalizeName(prop.playerName).includes(q) || normalizeName(prop.matchup ?? "").includes(q)) {
            const matched = players.find(
              (player) => player.league === meta.id && normalizeName(player.name) === normalizeName(prop.playerName),
            );
            hits.push({
              type: "prop",
              league: meta.id,
              id: prop.id,
              title: `${prop.playerName} ${fullPropMarket(prop.market, prop.marketKey)}`,
              subtitle: `${prop.matchup ?? meta.label} · Over ${prop.over.line ?? "—"} / Under ${prop.under.line ?? "—"}`,
              href: `/props?league=${meta.id}&q=${encodeURIComponent(prop.playerName)}`,
              headshot: matched?.headshot ?? prop.headshot,
            });
          }
        }
      } catch {
        // ignore
      }
    }
  }

  const seen = new Set<string>();
  return hits.filter((h) => {
    const key = `${h.type}:${h.href}:${h.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 30);
}
