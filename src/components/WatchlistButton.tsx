"use client";

import { useState } from "react";
import { createLocalWatch, syncServerStore } from "@/lib/user-store";
import type { LeagueId, WatchItem } from "@/lib/types";

export function WatchlistButton({
  league,
  kind,
  title,
  href,
}: {
  league: LeagueId;
  kind: WatchItem["kind"];
  title: string;
  href: string;
}) {
  const [saved, setSaved] = useState(false);

  return (
    <button
      type="button"
      className="rounded-full bg-surface-2 px-3 py-1 text-xs text-gold"
      onClick={() => {
        const item = createLocalWatch({ league, kind, title, href });
        void syncServerStore("/api/watchlist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item),
        });
        setSaved(true);
      }}
    >
      {saved ? "Saved to watchlist" : "Save to watchlist"}
    </button>
  );
}
