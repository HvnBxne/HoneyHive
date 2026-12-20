"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { noteSport } from "@/lib/traffic-client";
import { LivePicksBoard } from "@/components/LivePicksPanel";
import { api } from "@/lib/client";
import type { LivePicksPayload } from "@/lib/types";

function LiveInner() {
  const params = useSearchParams();
  const focusEventId = params.get("eventId");
  const focusPlayer = params.get("player");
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

  useEffect(() => {
    if (!data || loading) return;
    const playerId = focusPlayer ? `live-prop-${focusPlayer.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : "";
    const playerNodes = playerId ? [...document.querySelectorAll<HTMLElement>(`[data-live-prop="${playerId}"], #${CSS.escape(playerId)}`)] : [];
    const target =
      playerNodes.find((node) => node.offsetParent !== null) ??
      playerNodes[0] ??
      (focusEventId ? document.getElementById(`live-game-${focusEventId}`) : null);
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [data, loading, focusEventId, focusPlayer]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Live Picks</h1>
        <p className="mt-1 text-sm text-muted">
          Best live research leans for games in progress. Scores, clocks, and pace update automatically. HoneyHive does not place wagers.
        </p>
      </div>
      <FiltersMenu
        summary={`Filters · ${league === "all" ? "All leagues" : league.toUpperCase()}`}
        activeCount={Number(league !== "all")}
        sections={[
          {
            id: "league",
            label: "League",
            value: league,
            options: [{ id: "all", label: "All" }, ...LEAGUE_OPTIONS],
            onChange: (id) => {
              setLeague(id);
              noteSport(id === "all" ? null : id);
              setLoading(true);
            },
          },
        ]}
        onReset={() => {
          setLeague("all");
          noteSport(null);
          setLoading(true);
        }}
      />
      <BetSlipHint />
      <LivePicksBoard
        data={data}
        loading={loading}
        error={error}
        onRefresh={() => void load(true)}
        refreshing={refreshing}
        highlightEventId={focusEventId}
        highlightPlayer={focusPlayer}
      />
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
