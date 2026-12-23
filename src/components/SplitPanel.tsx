"use client";

import { useState } from "react";
import type { SplitGame, SplitMarket, SplitSignal } from "@/lib/types";
import { ProvenanceBadge, SignalBadgeTip } from "./Badges";
import { InfoTip, TermLabel } from "./InfoTip";
import { marketLabel } from "@/lib/glossary";
import { uniqueSignals } from "@/lib/signal-utils";
import { cls } from "@/lib/client";
import type { TermId } from "@/lib/glossary";

function Bar({
  left,
  right,
  leftLabel,
  rightLabel,
}: {
  left?: number | null;
  right?: number | null;
  leftLabel: string;
  rightLabel: string;
}) {
  const l = left ?? 0;
  const r = right ?? Math.max(0, 100 - l);
  return (
    <div>
      <div className="mb-1 flex justify-between gap-2 text-[11px] text-muted">
        <span className="min-w-0 truncate">
          {leftLabel} {left ?? "—"}%
        </span>
        <span className="min-w-0 truncate text-right">
          {rightLabel} {right ?? "—"}%
        </span>
      </div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2">
        <div className="bg-gold" style={{ width: `${l}%` }} />
        <div className="bg-[#5b616e]" style={{ width: `${r}%` }} />
      </div>
    </div>
  );
}

function MarketBlock({ market }: { market: SplitMarket }) {
  const ranked = [...market.sides].sort((a, b) => ((b.betsPct ?? 0) + (b.moneyPct ?? 0)) - ((a.betsPct ?? 0) + (a.moneyPct ?? 0)));
  const left = ranked.find((s) => s.side === "away" || s.side === "over") ?? ranked[0];
  const right = ranked.find((s) => s.side === "home" || s.side === "under") ?? ranked[1];
  const marketTerm: TermId = market.market === "total" ? "total" : market.market === "moneyline" ? "moneyline" : "spread";
  return (
    <div className="space-y-3 rounded-xl bg-surface-2 p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">
        <TermLabel term={marketTerm}>{marketLabel(market.market)}</TermLabel>
      </div>
      <div className="text-[11px] text-muted">
        <TermLabel term="betsPct">% of Bets</TermLabel>
      </div>
      <Bar left={left?.betsPct} right={right?.betsPct} leftLabel={`${left?.label ?? "Away"} Bets %`} rightLabel={`${right?.label ?? "Home"} Bets %`} />
      <div className="text-[11px] text-muted">
        <TermLabel term="moneyPct">% of Money</TermLabel>
      </div>
      <Bar left={left?.moneyPct} right={right?.moneyPct} leftLabel={`${left?.label ?? "Away"} Money %`} rightLabel={`${right?.label ?? "Home"} Money %`} />
      <div className="flex flex-wrap gap-2">
        {[left, right].map((side) => {
          if (!side || side.moneyPct == null || side.betsPct == null) return null;
          const div = side.moneyPct - side.betsPct;
          if (Math.abs(div) < 8) return null;
          return (
            <span key={side.side} className="rounded-full bg-gold/10 px-2 py-0.5 text-[11px] text-honey">
              {side.label}: {div > 0 ? "+" : ""}
              {div} Money % vs Bets %
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function SplitPanel({
  split,
  signals,
  compact = false,
}: {
  split?: SplitGame | null;
  signals?: SplitSignal[];
  compact?: boolean;
}) {
  const [tab, setTab] = useState<"spread" | "total" | "moneyline">("spread");
  if (!split) {
    return (
      <div className="rounded-xl border border-white/5 bg-surface p-3 text-sm text-muted">
        Public betting numbers are unavailable for this game.
      </div>
    );
  }
  const market = split.markets.find((m) => m.market === tab) ?? split.markets[0];
  return (
    <div className={cls("rounded-2xl border border-white/5 bg-surface p-4", compact && "p-3")}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">
            <TermLabel term="splits">Who the public is backing</TermLabel>
          </div>
          <div className="text-[11px] text-muted">
            Bets % = how many people picked this side. Money % = share of total dollars placed on this side.
          </div>
        </div>
        <ProvenanceBadge provenance={{ kind: "LIVE", source: split.source, fetchedAt: split.fetchedAt }} />
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        {(
          [
            ["spread", "Spread", "spread"],
            ["total", "Total", "total"],
            ["moneyline", "Moneyline", "moneyline"],
          ] as const
        ).map(([id, label, term]) => (
          <span key={id} className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTab(id)}
              className={cls(
                "rounded-full px-3 py-1 text-xs font-semibold",
                tab === id ? "bg-gold text-bg" : "bg-surface-2 text-muted",
              )}
            >
              {label}
            </button>
            <InfoTip term={term} />
          </span>
        ))}
      </div>
      {market ? <MarketBlock market={market} /> : <div className="text-sm text-muted">No public numbers for this market.</div>}
      {!!signals?.length && (
        <div className="mt-3 flex flex-wrap gap-2">
          {uniqueSignals(signals).map((s) => (
            <SignalBadgeTip key={`${s.type}-${s.market}`} signal={s} />
          ))}
        </div>
      )}
      <div className="mt-3 text-[11px] text-muted">
        Source: {split.source}
        {split.numBets ? ` · ${split.numBets.toLocaleString()} bets` : ""}
        {split.fetchedAt ? ` · updated ${new Date(split.fetchedAt).toLocaleTimeString()}` : ""}
        . These splits are context, not predictions.
      </div>
    </div>
  );
}
