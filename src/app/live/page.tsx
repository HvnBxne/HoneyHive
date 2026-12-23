"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { noteSport } from "@/lib/traffic-client";
import { LivePicksBoard } from "@/components/LivePicksPanel";
import { SportPageTitle } from "@/components/SportPageTitle";
import { api } from "@/lib/client";
import { parseLeague } from "@/lib/leagues";
import type { LivePicksPayload } from "@/lib/types";

function LiveInner() {
  const params = useSearchParams();
  const focusEventId = params.get("eventId");
  const focusPlayer = params.get("player");
  const league = parseLeague(params.get("league"));
  const [data, setData] = useState<LivePicksPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    else setLoading(true);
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
    noteSport(league);
  }, [league]);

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
      <SportPageTitle
        league={league}
        title="Live"
        subtitle="Live leans for games in progress. Scores, clocks, and pace update automatically."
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
