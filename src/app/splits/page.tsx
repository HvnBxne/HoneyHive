"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ProvenanceBadge } from "@/components/Badges";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { noteSport } from "@/lib/traffic-client";
import { TermLabel } from "@/components/InfoTip";
import { SplitPanel } from "@/components/SplitPanel";
import { api } from "@/lib/client";
import { useLoad } from "@/lib/use-load";
import type { Game, SplitGame, SplitSignal } from "@/lib/types";

type Row = { split: SplitGame; game: Game | null; signals: SplitSignal[] };

export default function SplitsPage() {
  const [league, setLeague] = useState("nfl");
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
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">
          <TermLabel term="splits">Public Betting Splits</TermLabel>
        </h1>
        <p className="mt-1 text-sm text-muted">
          % of Bets versus % of Money on the spread, total, and moneyline. Bets % = how many people picked this side. Money % = share of total dollars placed on this side. Sources measure different groups of bets, so HoneyHive never averages them.
        </p>
      </div>
      <FiltersMenu
        summary={["Filters", league.toUpperCase(), source === "auto" ? null : source === "ActionNetwork" ? "Action Network" : source === "DraftKingsNetwork" ? "DraftKings Network" : "ScoresAndOdds"]
          .filter(Boolean)
          .join(" · ")}
        activeCount={Number(league !== "nfl") + Number(source !== "auto")}
        sections={[
          {
            id: "league",
            label: "League",
            value: league,
            options: LEAGUE_OPTIONS,
            onChange: (id) => {
              setLeague(id);
              noteSport(id);
            },
          },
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
          setLeague("nfl");
          setSource("auto");
          noteSport("nfl");
        }}
      />
      {meta.offseason && league === "mlb" && (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          MLB is in the offseason. Live public splits are not posted. Use Games and Props to research last season.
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
