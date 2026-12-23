"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ProvenanceBadge } from "@/components/Badges";
import { FiltersMenu } from "@/components/FiltersMenu";
import { noteSport } from "@/lib/traffic-client";
import { SportPageTitle } from "@/components/SportPageTitle";
import { SplitPanel } from "@/components/SplitPanel";
import { api } from "@/lib/client";
import { parseLeague } from "@/lib/leagues";
import { useLoad } from "@/lib/use-load";
import type { Game, SplitGame, SplitSignal } from "@/lib/types";

type Row = { split: SplitGame; game: Game | null; signals: SplitSignal[] };

function SplitsInner() {
  const params = useSearchParams();
  const league = parseLeague(params.get("league"));
  const [source, setSource] = useState("auto");
  useEffect(() => {
    noteSport(league);
  }, [league]);
  const { data, error, loading } = useLoad(`splits:${league}:${source}`, () =>
    api<{ rows: Row[]; source: string | null; error: string | null; offseason: boolean }>(
      `/api/splits?league=${league}&source=${source}`,
    ),
  );
  const rows = data?.rows ?? [];
  const meta = {
    source: data?.source ?? null,
    error: error || data?.error || null,
    offseason: data?.offseason ?? false,
  };

  return (
    <div className="space-y-4">
      <SportPageTitle
        league={league}
        title="Where's The Money?"
        subtitle="How the public is split on the spread, total, and moneyline. Bets % is people; Money % is dollars. HoneyHive never averages different sources together."
      />
      <FiltersMenu
        summary={["Filters", source === "auto" ? null : source === "ActionNetwork" ? "Action Network" : source === "DraftKingsNetwork" ? "DraftKings Network" : "ScoresAndOdds"]
          .filter(Boolean)
          .join(" · ")}
        activeCount={Number(source !== "auto")}
        sections={[
          {
            id: "source",
            label: "Source",
            value: source,
            options: [
              { id: "auto", label: "Auto" },
              { id: "ActionNetwork", label: "Action Network" },
              { id: "DraftKingsNetwork", label: "DraftKings Network" },
              { id: "ScoresAndOdds", label: "ScoresAndOdds" },
            ],
            onChange: setSource,
          },
        ]}
        onReset={() => {
          setSource("auto");
        }}
      />
      {meta.offseason && league === "mlb" && (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          MLB is in the offseason. Live public splits are not posted. Use Game Breakdowns and Props to research last season.
        </div>
      )}
      {meta.source && (
        <ProvenanceBadge provenance={{ kind: "LIVE", source: meta.source }} />
      )}
      {loading && <div className="text-sm text-muted">Loading public splits…</div>}
      {meta.error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{meta.error}</div>}
      <div className="grid gap-3">
        {rows.map((row) => (
          <div key={row.split.sourceGameId} className="rounded-2xl border border-white/5 bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold">
                  {row.game ? `${row.game.away.abbr} @ ${row.game.home.abbr}` : `${row.split.away} @ ${row.split.home}`}
                </div>
                <div className="text-xs text-muted">{row.split.away} at {row.split.home}</div>
              </div>
              {row.game && (
                <Link href={`/games/${row.game.league}/${row.game.id}`} className="text-sm text-gold">
                  Game detail
                </Link>
              )}
            </div>
            <SplitPanel split={row.split} signals={row.signals} />
          </div>
        ))}
      </div>
      {!loading && !rows.length && !meta.error && (
        <div className="rounded-2xl bg-surface p-6 text-sm text-muted">No public splits are posted for this league right now.</div>
      )}
    </div>
  );
}

export default function SplitsPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading public splits…</div>}>
      <SplitsInner />
    </Suspense>
  );
}
