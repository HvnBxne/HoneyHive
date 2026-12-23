"use client";

import { useMemo, useRef, useState } from "react";

import { BetSlipHint } from "@/components/BetSlipHint";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { useParlay } from "@/components/ParlayProvider";
import { formatMoney, formatSignedMoney, parseStakeTotal, splitArbStake } from "@/lib/arb-stake";
import { api } from "@/lib/client";
import { formatOdds } from "@/lib/http";
import { MARKET_STAT } from "@/lib/leagues";
import type { ParlayLeg } from "@/lib/parlay";
import { PREFERRED_BOOKS, type PreferredBookId } from "@/lib/sportsbooks";
import type { ArbMarketFilter, ArbOpportunity, ArbitragePayload } from "@/lib/arbitrage";
import type { LeagueId } from "@/lib/types";
import { useLoad } from "@/lib/use-load";

const MARKET_OPTIONS = [
  { id: "all", label: "All" },
  { id: "game", label: "Game Lines" },
  { id: "props", label: "Player Props" },
];

function formatEtTime(iso?: string) {
  if (!iso) return "just now";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).format(date)} ET`;
}

function TeamLogo({ src, label }: { src?: string; label?: string }) {
  if (!src) return null;
  return (
    // ESPN logo URLs come from the cached scoreboard.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={label ?? ""} className="h-5 w-5 object-contain" />
  );
}

function sideKey(item: ArbOpportunity, side: ArbOpportunity["side1"], index: 1 | 2) {
  if (item.kind === "prop" || item.kind === "total") return /^under\b/i.test(side.label) ? "under" : "over";
  if (index === 1) return item.awayAbbr || "away";
  return item.homeAbbr || "home";
}

function arbLeg(item: ArbOpportunity, side: ArbOpportunity["side1"], index: 1 | 2): ParlayLeg {
  const key = sideKey(item, side, index);
  return {
    id: `arb:${item.id}:${key}:${side.bookId}`,
    league: item.league,
    kind: item.kind,
    title: item.kind === "prop" ? `${item.playerName ?? item.title} ${item.marketLabel}` : item.matchup,
    matchup: item.matchup,
    selection: side.label,
    line: side.line,
    odds: side.odds,
    book: side.book,
    playerName: item.playerName,
    playerId: item.playerId,
    headshot: item.headshot,
    href: item.eventId ? `/games/${item.league}/${item.eventId}` : undefined,
    side: key,
    statType: item.marketKey ? MARKET_STAT[item.marketKey] ?? item.marketKey : undefined,
    eventId: item.eventId,
    homeAbbr: item.homeAbbr,
    awayAbbr: item.awayAbbr,
    live: item.live,
  };
}

function booksNeeded(item: ArbOpportunity) {
  const books = [...new Set([item.side1.book, item.side2.book].filter(Boolean))];
  if (books.length === 1) return `Sportsbook needed: ${books[0]}`;
  return `Sportsbooks needed: ${books.join(" + ")}`;
}

function SideTile({ item, side, index }: { item: ArbOpportunity; side: ArbOpportunity["side1"]; index: 1 | 2 }) {
  const { has, toggle } = useParlay();
  const leg = arbLeg(item, side, index);
  const active = has(leg.id);
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={`${active ? "Remove" : "Add"} ${side.label} ${formatOdds(side.odds)} ${side.book}`}
      onClick={() => toggle(leg)}
      className={`rounded-2xl border px-3 py-2 text-left ${active ? "border-gold bg-gold text-bg" : "border-gold/35 bg-surface-2 text-text"}`}
    >
      <div className="text-sm font-semibold tracking-tight">
        <span className="font-bold">{active ? "✓" : "+"}</span> {side.label}
      </div>
      <div className={`mt-1 text-base font-bold tabular-nums ${active ? "text-bg" : "text-honey"}`}>{formatOdds(side.odds)}</div>
      <div className={`mt-0.5 text-xs ${active ? "text-bg/80" : "text-muted"}`}>{side.book}</div>
      <div className={`mt-1 text-xs font-semibold tabular-nums ${active ? "text-bg" : "text-text"}`}>{side.splitPct.toFixed(1)}% split</div>
    </button>
  );
}

function StakeSplitPanel({
  value,
  onChange,
  propsOnly,
}: {
  value: string;
  onChange: (value: string) => void;
  propsOnly: boolean;
}) {
  const total = parseStakeTotal(value);
  return (
    <section className="rounded-2xl border border-white/5 bg-surface p-3">
      <h2 className="font-[family-name:var(--font-space)] text-lg font-semibold">{propsOnly ? "Arb Props stake split" : "Stake split"}</h2>
      <p className="mt-1 text-sm text-muted">
        Enter the total to bet across both books. Each card shows the exact amount for each sportsbook.
      </p>
      <label className="mt-3 block text-xs font-semibold text-muted" htmlFor="arb-stake-total">
        Total amount
      </label>
      <div className="mt-1 flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2">
        <span className="text-sm font-semibold text-honey">$</span>
        <input
          id="arb-stake-total"
          type="text"
          inputMode="decimal"
          enterKeyHint="done"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(event) => onChange(event.target.value.replace(/[^\d.]/g, ""))}
          placeholder="100"
          className="min-w-0 flex-1 bg-transparent text-base font-semibold tabular-nums text-text outline-none"
        />
      </div>
      {total == null ? <p className="mt-2 text-xs text-miss">Enter a total greater than $0.</p> : null}
    </section>
  );
}

function CardStakeSplit({ item, total }: { item: ArbOpportunity; total: number | null }) {
  const split = total == null ? null : splitArbStake(total, item.side1.odds, item.side2.odds);
  if (!split) {
    return <p className="mt-3 text-xs text-muted">Enter a total above to see the exact stake for each book.</p>;
  }
  const profitTone = split.profit > 0 ? "text-hit" : split.profit < 0 ? "text-miss" : "text-text";
  return (
    <div className="mt-3 rounded-xl bg-surface-2 p-2.5">
      <div className="text-xs font-semibold text-muted">Stake split for {formatMoney(split.total)}</div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="min-w-0">
          <div className="truncate text-[11px] text-muted">
            {item.side1.label} · {item.side1.book}
          </div>
          <div className="text-sm font-bold tabular-nums text-honey">{formatMoney(split.stakeA)}</div>
        </div>
        <div className="min-w-0">
          <div className="truncate text-[11px] text-muted">
            {item.side2.label} · {item.side2.book}
          </div>
          <div className="text-sm font-bold tabular-nums text-honey">{formatMoney(split.stakeB)}</div>
        </div>
      </div>
      <p className={`mt-2 text-xs font-semibold tabular-nums ${profitTone}`}>
        Expected payout {formatMoney(split.payout)} · Profit {formatSignedMoney(split.profit)} ({split.profitPct > 0 ? "+" : ""}
        {split.profitPct.toFixed(2)}%)
      </p>
    </div>
  );
}

function ArbCard({ item, near, total }: { item: ArbOpportunity; near?: boolean; total: number | null }) {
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
        <SideTile item={item} side={item.side1} index={1} />
        <SideTile item={item} side={item.side2} index={2} />
      </div>
      <CardStakeSplit item={item} total={total} />
      <p className="mt-2 text-xs leading-5 text-text">{booksNeeded(item)}</p>
      <p className="mt-1 text-[11px] text-muted">Lines updated {formatEtTime(item.fetchedAt)}</p>
    </article>
  );
}

export default function ArbitragePage() {
  const [league, setLeague] = useState<LeagueId | "all">("all");
  const [market, setMarket] = useState<ArbMarketFilter>("all");
  const [book, setBook] = useState<PreferredBookId>("all");
  const [stakeTotal, setStakeTotal] = useState("100");
  const freshRef = useRef<boolean | null>(null);
  const { data, error, loading } = useLoad(`arb:${league}:${market}:${book}`, () => {
    if (freshRef.current == null) {
      const fromQuery = new URLSearchParams(window.location.search).get("fresh") === "1";
      let fromRefresh = false;
      try {
        fromRefresh = window.sessionStorage.getItem("honeyhive-arb-fresh") === "1";
        if (fromRefresh) window.sessionStorage.removeItem("honeyhive-arb-fresh");
      } catch {
        fromRefresh = false;
      }
      freshRef.current = fromQuery || fromRefresh;
    }
    const fresh = freshRef.current;
    freshRef.current = false;
    return api<ArbitragePayload>(`/api/arbitrage?league=${league}&market=${market}&book=${book}${fresh ? "&fresh=1" : ""}`);
  });

  const summary = useMemo(() => {
    const sport = league === "all" ? "All Sports" : league.toUpperCase();
    const marketLabel = MARKET_OPTIONS.find((item) => item.id === market)?.label ?? "All";
    const bookLabel = PREFERRED_BOOKS.find((item) => item.id === book)?.name ?? "All Sportsbooks";
    return `Filters · ${sport} · ${marketLabel} · ${bookLabel}`;
  }, [league, market, book]);

  const activeCount = Number(league !== "all") + Number(market !== "all") + Number(book !== "all");
  const arbs = data?.arbs ?? [];
  const nearArbs = data?.nearArbs ?? [];
  const parsedTotal = parseStakeTotal(stakeTotal);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Arbitrage</h1>
        <p className="mt-1 text-sm text-muted">
          Arbitrage happens when two sportsbooks disagree enough on opposite sides of the same line that backing both locks in a small profit no matter what happens.
        </p>
        {data ? <p className="mt-2 text-sm font-semibold text-text">Updated {formatEtTime(data.updatedAt)}</p> : null}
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
      <BetSlipHint />

      {data ? (
        <div className="space-y-1 text-xs text-muted">
          <p>
            Scanned {data.scanned.books} sportsbooks across {data.scanned.games} games & {data.scanned.props} player props.
          </p>
          {data.scanned.bookNames?.length ? <p>Sportsbooks checked: {data.scanned.bookNames.join(", ")}.</p> : null}
          <p>Sources: {(data.scanned.sources ?? []).join(", ")}. Updated {formatEtTime(data.updatedAt)}.</p>
        </div>
      ) : null}
      {loading && <div className="text-sm text-muted">Scanning live sportsbook lines…</div>}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Live lines unavailable. {error}</div>}

      {!loading && !error && arbs.length > 0 ? (
        <div className="space-y-3">
          <StakeSplitPanel value={stakeTotal} onChange={setStakeTotal} propsOnly={market === "props"} />
          <p className="text-sm text-muted">
            Showing {arbs.length} live arbitrage {arbs.length === 1 ? "line" : "lines"}, highest guaranteed return first.
          </p>
          {arbs.map((item) => (
            <ArbCard key={item.id} item={item} total={parsedTotal} />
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
              <StakeSplitPanel value={stakeTotal} onChange={setStakeTotal} propsOnly={market === "props"} />
              {nearArbs.map((item) => (
                <ArbCard key={item.id} item={item} near total={parsedTotal} />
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
