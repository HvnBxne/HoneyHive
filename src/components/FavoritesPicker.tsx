"use client";

import { useMemo, useState } from "react";
import { api } from "@/lib/client";
import { useLoad } from "@/lib/use-load";
import type { FavoritePlayer, FavoriteTeam, LeagueId, TeamRef } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { PlayerHeadshot } from "./PlayerHeadshot";

const SPORTS: { id: LeagueId; label: string }[] = [
  { id: "ncaaf", label: "NCAAF" },
  { id: "nba", label: "NBA" },
  { id: "mlb", label: "MLB" },
  { id: "nfl", label: "NFL" },
];

type TeamRow = TeamRef & { league: LeagueId };

export function FavoritesPicker() {
  const { favorites, setFavorites } = useAuth();
  const [teamQuery, setTeamQuery] = useState("");
  const [playerQuery, setPlayerQuery] = useState("");
  const teamsLoad = useLoad("all-teams", () => api<{ teams: TeamRow[] }>("/api/teams"));
  const playersLoad = useLoad(`fav-players:${playerQuery}`, async () => {
    if (playerQuery.trim().length < 2) return { hits: [] as FavoritePlayer[] };
    const result = await api<{ hits: { type: string; id: string; title: string; league: LeagueId }[] }>(
      `/api/search?q=${encodeURIComponent(playerQuery.trim())}`,
    );
    return {
      hits: result.hits
        .filter((hit) => hit.type === "player")
        .map((hit) => ({ id: hit.id, name: hit.title, league: hit.league })),
    };
  });

  const filteredTeams = useMemo(() => {
    const teams = teamsLoad.data?.teams ?? [];
    const needle = teamQuery.trim().toLowerCase();
    const list = needle
      ? teams.filter((team) => `${team.name} ${team.abbr} ${team.shortName} ${team.league}`.toLowerCase().includes(needle))
      : teams;
    return list.slice(0, 40);
  }, [teamsLoad.data, teamQuery]);

  function toggleSport(league: LeagueId) {
    const sports = favorites.sports.includes(league)
      ? favorites.sports.filter((item) => item !== league)
      : [...favorites.sports, league];
    setFavorites({ ...favorites, sports });
  }

  function toggleTeam(team: FavoriteTeam) {
    const next: FavoriteTeam = { league: team.league, id: team.id, name: team.name, abbr: team.abbr };
    const exists = favorites.teams.some((item) => item.league === team.league && item.id === team.id);
    setFavorites({
      ...favorites,
      teams: exists ? favorites.teams.filter((item) => !(item.league === team.league && item.id === team.id)) : [next, ...favorites.teams],
    });
  }

  function togglePlayer(player: FavoritePlayer) {
    const exists = favorites.players.some((item) => item.league === player.league && (item.id === player.id || item.name === player.name));
    setFavorites({
      ...favorites,
      players: exists
        ? favorites.players.filter((item) => !(item.league === player.league && (item.id === player.id || item.name === player.name)))
        : [player, ...favorites.players],
    });
  }

  function addCustomPlayer() {
    const name = playerQuery.trim();
    if (name.length < 2) return;
    const league = favorites.sports[0] ?? "nfl";
    togglePlayer({ id: `name:${name.toLowerCase()}`, name, league });
    setPlayerQuery("");
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">Favorite sports</h2>
        <p className="mt-1 text-xs text-muted">Pick the leagues you want HoneyHive to watch for you.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {SPORTS.map((sport) => (
            <button
              key={sport.id}
              type="button"
              onClick={() => toggleSport(sport.id)}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${favorites.sports.includes(sport.id) ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}
            >
              {sport.label}
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">Favorite teams</h2>
        <p className="mt-1 text-xs text-muted">Search teams across NCAAF, NBA, MLB, and NFL.</p>
        {!!favorites.teams.length && (
          <div className="mt-2 flex flex-wrap gap-2">
            {favorites.teams.map((team) => (
              <button
                key={`${team.league}-${team.id}`}
                type="button"
                onClick={() => toggleTeam(team)}
                className="rounded-full bg-gold px-3 py-1 text-xs font-semibold text-bg"
              >
                ★ {team.abbr || team.name}
              </button>
            ))}
          </div>
        )}
        <input
          value={teamQuery}
          onChange={(e) => setTeamQuery(e.target.value)}
          placeholder="Search teams, like Eagles or Lakers"
          className="mt-3 w-full rounded-full border border-white/10 bg-surface-2 px-4 py-2 text-sm outline-none"
        />
        {teamsLoad.loading && <p className="mt-2 text-sm text-muted">Loading teams…</p>}
        <div className="mt-3 grid max-h-64 gap-2 overflow-auto sm:grid-cols-2">
          {filteredTeams.map((team) => {
            const active = favorites.teams.some((item) => item.league === team.league && item.id === team.id);
            return (
              <button
                key={`${team.league}-${team.id}`}
                type="button"
                onClick={() => toggleTeam(team)}
                className={`rounded-xl px-3 py-2 text-left text-sm ${active ? "bg-gold text-bg" : "bg-surface-2 text-text"}`}
              >
                {active ? "★ " : "☆ "}
                {team.name}
                <span className="ml-2 text-xs opacity-70">{team.league.toUpperCase()}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">Favorite players</h2>
        <p className="mt-1 text-xs text-muted">Search live or recent players, or add a custom name.</p>
        {!!favorites.players.length && (
          <div className="mt-2 flex flex-wrap gap-2">
            {favorites.players.map((player) => (
              <button
                key={`${player.league}-${player.id}-${player.name}`}
                type="button"
                onClick={() => togglePlayer(player)}
                className="inline-flex items-center gap-1.5 rounded-full bg-gold px-3 py-1 text-xs font-semibold text-bg"
              >
                <PlayerHeadshot name={player.name} league={player.league} playerId={player.id} />
                ★ {player.name}
              </button>
            ))}
          </div>
        )}
        <div className="mt-3 flex gap-2">
          <input
            value={playerQuery}
            onChange={(e) => setPlayerQuery(e.target.value)}
            placeholder="Search players"
            className="min-w-0 flex-1 rounded-full border border-white/10 bg-surface-2 px-4 py-2 text-sm outline-none"
          />
          <button type="button" onClick={addCustomPlayer} className="rounded-full bg-surface-2 px-3 py-2 text-xs font-semibold text-gold">
            Add name
          </button>
        </div>
        <div className="mt-3 space-y-2">
          {(playersLoad.data?.hits ?? []).map((player) => {
            const active = favorites.players.some((item) => item.league === player.league && item.id === player.id);
            return (
              <button
                key={`${player.league}-${player.id}`}
                type="button"
                onClick={() => togglePlayer(player)}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm ${active ? "bg-gold text-bg" : "bg-surface-2"}`}
              >
                <PlayerHeadshot name={player.name} league={player.league} playerId={player.id} />
                {active ? "★ " : "☆ "}
                {player.name}
                <span className="ml-2 text-xs opacity-70">{player.league.toUpperCase()}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
