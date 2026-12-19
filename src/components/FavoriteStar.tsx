"use client";

import { isFavoritePlayer, isFavoriteTeam, togglePlayer, toggleTeam } from "@/lib/favorites";
import type { FavoritePlayer, FavoriteTeam } from "@/lib/types";
import { useAuth } from "./AuthProvider";

export function FavoriteTeamStar({ team }: { team: FavoriteTeam }) {
  const { user, favorites, openAuth, refresh } = useAuth();
  const active = isFavoriteTeam(team.league, team.id, favorites);
  return (
    <button
      type="button"
      aria-label={active ? `Remove ${team.name} from favorites` : `Favorite ${team.name}`}
      className={`rounded-full px-2 py-1 text-sm ${active ? "bg-gold text-bg" : "bg-surface-2 text-gold"}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!user) {
          openAuth("signup");
          return;
        }
        toggleTeam(team);
        refresh();
      }}
    >
      {active ? "★" : "☆"} {team.abbr || team.name}
    </button>
  );
}

export function FavoritePlayerStar({ player }: { player: FavoritePlayer }) {
  const { user, favorites, openAuth, refresh } = useAuth();
  const active = isFavoritePlayer(player.league, player.id, player.name, favorites);
  return (
    <button
      type="button"
      aria-label={active ? `Remove ${player.name} from favorites` : `Favorite ${player.name}`}
      className={`rounded-full px-2 py-1 text-xs ${active ? "bg-gold text-bg" : "bg-surface-2 text-gold"}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!user) {
          openAuth("signup");
          return;
        }
        togglePlayer(player);
        refresh();
      }}
    >
      {active ? "★ Favorited" : "☆ Favorite"}
    </button>
  );
}
