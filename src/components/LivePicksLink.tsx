"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";

export function LivePicksLink({ league = "all" }: { league?: string }) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      api<{ liveCount: number }>(`/api/live-picks?league=${league}&count=1`)
        .then((data) => {
          if (!cancelled) setCount(data.liveCount ?? 0);
        })
        .catch(() => {
          if (!cancelled) setCount(0);
        });
    };
    load();
    const timer = window.setInterval(load, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [league]);

  return (
    <Link
      href={league === "all" ? "/live?league=nfl" : `/live?league=${league}`}
      className="inline-flex items-center gap-2 rounded-full border border-miss/40 bg-miss/10 px-3 py-1.5 text-xs font-bold text-miss"
    >
      <span className="live-pulse">●</span>
      Live Picks ({count ?? "…"})
    </Link>
  );
}
