"use client";

import { useParlay } from "./ParlayProvider";
import type { ParlayLeg } from "@/lib/parlay";

export function ParlayButton({ leg, compact = false }: { leg: ParlayLeg; compact?: boolean }) {
  const { has, toggle } = useParlay();
  const active = has(leg.id);
  return (
    <button
      type="button"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        toggle(leg);
      }}
      className={`inline-flex items-center rounded-full px-2 py-1 text-[11px] font-bold ${
        active ? "bg-gold text-bg" : "border border-gold/40 bg-gold/10 text-honey"
      }`}
    >
      {active ? "✓ In Parlay" : compact ? "+ Parlay" : "+ Parlay"}
    </button>
  );
}
