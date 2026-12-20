"use client";

import { formatOdds } from "@/lib/http";
import { canAddToParlay, type ParlayLeg } from "@/lib/parlay";
import { useParlay } from "./ParlayProvider";

export function parlayButtonLabel(leg: ParlayLeg, active: boolean) {
  const pick = leg.selection.trim();
  if (active) return `✓ ${pick}`;
  const live = leg.live && !/^live\b/i.test(pick) ? "Live " : "";
  const odds = leg.odds != null && Number.isFinite(leg.odds) && leg.odds !== 0 ? ` (${formatOdds(leg.odds)})` : "";
  return `+ ${live}${pick}${odds}`;
}

export function ParlayButton({
  leg,
  compact = false,
  label,
}: {
  leg: ParlayLeg;
  compact?: boolean;
  label?: string;
}) {
  const { has, toggle } = useParlay();
  const active = has(leg.id);
  if (!canAddToParlay(leg)) return null;
  const text = active ? parlayButtonLabel(leg, true) : label ?? parlayButtonLabel(leg, false);
  return (
    <button
      type="button"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        toggle(leg);
      }}
      className={`inline-flex max-w-full items-center rounded-full text-left font-bold leading-tight ${
        compact ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-xs"
      } ${active ? "bg-gold text-bg" : "border border-gold/40 bg-gold/10 text-honey"}`}
    >
      {text}
    </button>
  );
}
