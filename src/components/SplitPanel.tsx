"use client";

import { useState } from "react";
import type { SplitGame, SplitMarket, SplitSignal } from "@/lib/types";
import { ProvenanceBadge, SignalBadge } from "./Badges";
import { uniqueSignals } from "@/lib/signal-utils";
import { cls } from "@/lib/client";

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
      <div className="mb-1 flex justify-between text-[11px] text-muted">
        <span className="truncate pr-2">
          {leftLabel} {left ?? "—"}%
        </span>
        <span className="truncate pl-2 text-right">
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
  const left = market.sides.find((s) => s.side === "away" || s.side === "over") ?? market.sides[0];
  const right = market.sides.find((s) => s.side === "home" || s.side === "under") ?? market.sides[1];
  return (
    <div className="space-y-3 rounded-xl bg-surface-2 p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">{market.market}</div>
      <Bar left={left?.betsPct} right={right?.betsPct} leftLabel={`${left?.label ?? "Away"} tickets`} rightLabel={`${right?.label ?? "Home"} tickets`} />
      <Bar left={left?.moneyPct} right={right?.moneyPct} leftLabel={`${left?.label ?? "Away"} money`} rightLabel={`${right?.label ?? "Home"} money`} />
      <div className="flex flex-wrap gap-2">
        {[left, right].map((side) => {
          if (!side || side.moneyPct == null || side.betsPct == null) return null;
          const div = side.moneyPct - side.betsPct;
          if (Math.abs(div) < 8) return null;
          return (
            <span key={side.side} className="rounded-full bg-gold/10 px-2 py-0.5 text-[11px] text-honey">
              {side.label}: {div > 0 ? "+" : ""}
              {div} money vs bets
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
        Live splits unavailable for this game.
      </div>
    );
  }
  const market = split.markets.find((m) => m.market === tab) ?? split.markets[0];
  return (
    <div className={cls("rounded-2xl border border-white/5 bg-surface p-4", compact && "p-3")}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">Public money / splits</div>
          <div className="text-[11px] text-muted">
            Tickets = number of picks. Money = dollars. A gap can flag larger bettors.
          </div>
        </div>
        <ProvenanceBadge provenance={{ kind: "LIVE", source: split.source, fetchedAt: split.fetchedAt }} />
      </div>
      <div className="mb-3 flex gap-2">
          {(["spread", "total", "moneyline"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setTab(m)}
              className={cls(
                "rounded-full px-3 py-1 text-xs font-semibold capitalize",
                tab === m ? "bg-gold text-bg" : "bg-surface-2 text-muted",
              )}
            >
              {m}
            </button>
          ))}
      </div>
      {market ? <MarketBlock market={market} /> : <div className="text-sm text-muted">No market splits.</div>}
      {!!signals?.length && (
        <div className="mt-3 flex flex-wrap gap-2">
          {uniqueSignals(signals).map((s) => (
            <span key={`${s.type}-${s.market}`} title={s.detail}>
              <SignalBadge label={s.label} />
            </span>
          ))}
        </div>
      )}
      <div className="mt-3 text-[11px] text-muted">
        Source: {split.source}
        {split.numBets ? ` · ${split.numBets.toLocaleString()} bets` : ""}
        {split.fetchedAt ? ` · updated ${new Date(split.fetchedAt).toLocaleTimeString()}` : ""}
        . Splits are context, not predictions.
      </div>
    </div>
  );
}
