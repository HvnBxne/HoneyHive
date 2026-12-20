"use client";

import { useMemo, useRef, useState } from "react";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { api, formatWhen } from "@/lib/client";
import { formatOdds } from "@/lib/http";
import { PREFERRED_BOOKS, bookDisplayName, type PreferredBookId } from "@/lib/sportsbooks";
import type { ArbMarketFilter, ArbOpportunity, ArbitragePayload } from "@/lib/arbitrage";
import type { LeagueId } from "@/lib/types";
import { useLoad } from "@/lib/use-load";

const MARKET_OPTIONS = [
  { id: "all", label: "All" },
  { id: "game", label: "Game Lines" },
  { id: "props", label: "Player Props" },
];

function TeamLogo({ src, label }: { src?: string; label?: string }) {
  if (!src) return null;
  return (
    // ESPN logo URLs come from the cached scoreboard.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={label ?? ""} className="h-5 w-5 object-contain" />
  );
}

function SideTile({ side }: { side: ArbOpportunity["side1"] }) {
  return (
    <div className="rounded-2xl border border-white/5 bg-surface-2 px-3 py-2">
      <div className="text-sm font-semibold tracking-tight">{side.label}</div>
      <div className="mt-1 text-base font-bold tabular-nums text-honey">{formatOdds(side.odds)}</div>
      <div className="mt-0.5 text-xs text-muted">{side.book}</div>
      <div className="mt-1 text-xs font-semibold tabular-nums text-text">{side.splitPct.toFixed(1)}% split</div>
    </div>
  );
}

function ArbCard({ item, near }: { item: ArbOpportunity; near?: boolean }) {
  const holdPct = Math.max(0, (item.implied - 1) * 100);
  return (
    <article className="rounded-2xl border border-white/5 bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-gold">{item.league}</span>
            {item.live ? <span className="text-[10px] font-bold uppercase text-miss">Live</span> : null}
            <span className="text-xs text-muted">{item.marketLabel}</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            {item.playerName ? (
              <PlayerHeadshot name={item.playerName} league={item.league} playerId={item.playerId} headshot={item.headshot} />
            ) : null}
            <span className="flex items-center gap-1">
              <TeamLogo src={item.awayLogo} label={item.awayAbbr} />
              <TeamLogo src={item.homeLogo} label={item.homeAbbr} />
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{item.title}</div>
              <div className="text-xs text-muted">{item.matchup}</div>
            </div>
          </div>
        </div>
        {near ? (
          <span className="shrink-0 rounded-full bg-surface-2 px-2 py-1 text-[11px] font-bold tabular-nums text-muted">
            {holdPct.toFixed(2)}% hold
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-hit/15 px-2 py-1 text-[11px] font-bold tabular-nums text-hit">
            +{item.returnPct.toFixed(2)}% Return
          </span>
        )}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <SideTile side={item.side1} />
        <SideTile side={item.side2} />
      </div>
      <p className="mt-2 text-[11px] text-muted">Lines updated {formatWhen(item.fetchedAt)}</p>
    </article>
  );
}

export default function ArbitragePage() {
  const [league, setLeague] = useState<LeagueId | "all">("all");
  const [market, setMarket] = useState<ArbMarketFilter>("all");
  const [book, setBook] = useState<PreferredBookId>("all");
  const [refreshKey, setRefreshKey] = useState(0);
  const refreshRef = useRef(false);
  const { data, error, loading } = useLoad(`arb:${league}:${market}:${book}:${refreshKey}`, () => {
    const refresh = refreshRef.current;
    refreshRef.current = false;
    return api<ArbitragePayload>(`/api/arbitrage?league=${league}&market=${market}&book=${book}${refresh ? "&refresh=1" : ""}`);
  });

  const summary = useMemo(() => {
    const sport = league === "all" ? "All Sports" : league.toUpperCase();
    const marketLabel = MARKET_OPTIONS.find((item) => item.id === market)?.label ?? "All";
    const bookLabel = book === "all" ? "All Sportsbooks" : bookDisplayName(book);
    return `Filters · ${sport} · ${marketLabel} · ${bookLabel}`;
  }, [league, market, book]);

  const activeCount = Number(league !== "all") + Number(market !== "all") + Number(book !== "all");
  const arbs = data?.arbs ?? [];
  const nearArbs = data?.nearArbs ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Arbitrage</h1>
          <p className="mt-1 text-sm text-muted">
            Arbitrage happens when two sportsbooks disagree enough on opposite sides of the same line that backing both locks in a small profit no matter what happens.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            refreshRef.current = true;
            setRefreshKey((value) => value + 1);
          }}
          className="shrink-0 rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-bg"
        >
          Refresh
        </button>
      </div>

      <FiltersMenu
        summary={summary}
        activeCount={activeCount}
        sections={[
          {
            id: "sport",
            label: "Sport",
            value: league,
            options: [{ id: "all", label: "All" }, ...LEAGUE_OPTIONS],
            onChange: (id) => setLeague(id as LeagueId | "all"),
          },
          {
            id: "market",
            label: "Market",
            value: market,
            options: MARKET_OPTIONS,
            onChange: (id) => setMarket(id as ArbMarketFilter),
          },
          {
            id: "book",
            label: "Sportsbook",
            value: book,
            options: PREFERRED_BOOKS.map((item) => ({ id: item.id, label: item.name })),
            onChange: (id) => setBook(id as PreferredBookId),
          },
        ]}
        onReset={() => {
          setLeague("all");
          setMarket("all");
          setBook("all");
        }}
      />

      {data ? (
        <p className="text-xs text-muted">
          Scanned {data.scanned.games} open games and {data.scanned.props} player props. Updated {formatWhen(data.updatedAt)}.
        </p>
      ) : null}
      {loading && <div className="text-sm text-muted">Scanning live sportsbook lines…</div>}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Live lines unavailable. {error}</div>}

      {!loading && !error && arbs.length > 0 ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Showing {arbs.length} live arbitrage {arbs.length === 1 ? "line" : "lines"}, highest guaranteed return first.
          </p>
          {arbs.map((item) => (
            <ArbCard key={item.id} item={item} />
          ))}
        </div>
      ) : null}

      {!loading && !error && data && arbs.length === 0 ? (
        <div className="space-y-3">
          <div className="rounded-2xl border border-white/5 bg-surface p-4 text-sm text-muted">
            No guaranteed arbitrage lines are open right now. The sportsbooks are tightly aligned, so backing both sides of the same line would not lock in a profit.
          </div>
          {nearArbs.length ? (
            <section className="space-y-3 border-t border-white/10 pt-4">
              <div>
                <h2 className="font-[family-name:var(--font-space)] text-lg font-semibold">Closest Near-Arb Lines (Lowest House Edge)</h2>
                <p className="mt-1 text-sm text-muted">
                  These are the tightest two-way markets right now. They are near-arb only and are not guaranteed profit.
                </p>
              </div>
              {nearArbs.map((item) => (
                <ArbCard key={item.id} item={item} near />
              ))}
            </section>
          ) : (
            <p className="text-sm text-muted">No matching two-way lines are posted for this filter.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
