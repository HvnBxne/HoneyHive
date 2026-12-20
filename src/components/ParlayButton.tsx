"use client";

import { formatOdds } from "@/lib/http";
import { canAddToParlay, type ParlayLeg } from "@/lib/parlay";
import { signedLine } from "@/lib/pick-label";
import { formatBookName } from "@/lib/sportsbooks";
import { useParlay } from "./ParlayProvider";

function livePrefix(leg: ParlayLeg) {
  return leg.live && !/^live\b/i.test(leg.selection) ? "Live " : "";
}

export function parlayTilePick(leg: ParlayLeg) {
  const live = livePrefix(leg);
  if (leg.kind === "prop") {
    if (leg.statType === "anytimeTouchdowns" || leg.statType === "touchdowns" || /anytime td/i.test(leg.selection)) return `${live}Anytime TD`;
    const under = leg.side === "under" || /\bunder\b/i.test(leg.selection);
    return `${live}${under ? "U" : "O"} ${leg.line ?? ""}`.trim();
  }
  if (leg.kind === "total") {
    const under = leg.side === "under" || /\bunder\b/i.test(leg.selection);
    return `${live}${under ? "U" : "O"} ${leg.line ?? ""}`.trim();
  }
  if (leg.kind === "spread") {
    const team = (leg.side || leg.selection.replace(/^live\s+/i, "").split(/\s+/)[0] || "").toUpperCase();
    return `${live}${team} ${signedLine(leg.line)}`.trim();
  }
  if (leg.kind === "moneyline") {
    const team = (leg.side || leg.selection.replace(/^live\s+/i, "").replace(/\s+ML$/i, "")).toUpperCase();
    return `${live}${team} ML`.trim();
  }
  return leg.selection;
}

export function parlayButtonLabel(leg: ParlayLeg, active: boolean) {
  const pick = parlayTilePick(leg);
  const odds = leg.odds != null && Number.isFinite(leg.odds) && leg.odds !== 0 ? ` (${formatOdds(leg.odds)})` : "";
  const book = formatBookName(leg.book);
  const bookText = book ? ` · ${book}` : "";
  if (active) return `✓ ${pick}${odds}${bookText}`;
  return `+ ${pick}${odds}${bookText}`;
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
  const pick = label ?? parlayTilePick(leg);
  const odds = formatOdds(leg.odds);
  const book = formatBookName(leg.book);
  return (
    <button
      type="button"
      aria-label={parlayButtonLabel(leg, active)}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        toggle(leg);
      }}
      className={`inline-flex min-w-[5.75rem] max-w-full flex-col items-start rounded-xl border text-left leading-tight ${
        compact ? "px-2.5 py-1.5" : "px-3 py-2"
      } ${active ? "border-gold bg-gold text-bg" : "border-gold/35 bg-surface-2 text-text"}`}
    >
      <span className={`font-bold tabular-nums tracking-tight ${compact ? "text-[12px]" : "text-[13px]"}`}>
        {active ? "✓" : "+"} {pick}
      </span>
      <span className={`mt-0.5 font-semibold tabular-nums ${compact ? "text-[11px]" : "text-xs"} ${active ? "text-bg/80" : "text-honey"}`}>
        {odds}
        {book ? ` · ${book}` : ""}
      </span>
    </button>
  );
}
