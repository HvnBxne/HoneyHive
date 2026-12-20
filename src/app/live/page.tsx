"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { LeaguePills } from "@/components/Badges";
import { noteSport } from "@/lib/traffic-client";
import { LivePicksBoard } from "@/components/LivePicksPanel";
import { api } from "@/lib/client";
import type { LivePicksPayload } from "@/lib/types";

function LiveInner() {
  const params = useSearchParams();
  const [league, setLeague] = useState(params.get("league") || "all");
  const [data, setData] = useState<LivePicksPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const payload = await api<LivePicksPayload>(`/api/live-picks?league=${league}`);
      setData(payload);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [league]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await load();
    })();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [load]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Live Picks</h1>
        <p className="mt-1 text-sm text-muted">
          Best live research leans for games in progress. Scores, clocks, and pace update automatically. HoneyHive does not place wagers.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setLeague("all");
            noteSport(null);
            setLoading(true);
          }}
          className={`rounded-full px-3 py-1.5 text-sm font-semibold ${league === "all" ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}
        >
          All
        </button>
        <LeaguePills
          value={league}
          onChange={(next) => {
            setLeague(next);
            setLoading(true);
          }}
        />
      </div>
      <LivePicksBoard data={data} loading={loading} error={error} onRefresh={() => void load(true)} refreshing={refreshing} />
    </div>
  );
}

export default function LivePage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading live picks…</div>}>
      <LiveInner />
    </Suspense>
  );
}
