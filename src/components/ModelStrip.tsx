import { TermLabel } from "./InfoTip";
import type { GameProjection, PickProjection } from "@/lib/types";

export function ModelStrip({
  projection,
  kind,
  compositeScore,
  unit,
}: {
  projection: PickProjection | null | undefined;
  kind?: "spread" | "total" | "moneyline" | "prop";
  compositeScore?: number | null;
  unit?: string;
}) {
  if (!projection && compositeScore == null) return null;
  const label =
    unit ?? (kind === "spread" || kind === "moneyline" ? "point margin" : kind === "total" ? "combined score" : "projected result");
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
      {compositeScore != null && (
        <span className="rounded-full bg-gold/15 px-2 py-0.5 font-bold text-honey">
          <TermLabel term="compositeScore" compact>Score {compositeScore}</TermLabel>
        </span>
      )}
      {projection && (
        <>
          <span>
            <TermLabel term="modelMean" compact>Mean {projection.mean}</TermLabel> {label}
          </span>
          <span>Median {projection.median}</span>
          <span>
            <TermLabel term="modelRange" compact>
              Middle 80% {projection.p10}–{projection.p90}
            </TermLabel>
          </span>
          <span>
            <TermLabel term="modelHitChance" compact>Model hit {projection.hitProbability}%</TermLabel>
          </span>
        </>
      )}
    </div>
  );
}

export function GameProjectionStrip({
  projection,
  awayAbbr,
  homeAbbr,
  liveOrFinal = false,
}: {
  projection: GameProjection | null;
  awayAbbr: string;
  homeAbbr: string;
  liveOrFinal?: boolean;
}) {
  if (!projection) return null;
  return (
    <p className="mt-2 text-xs text-muted">
      {liveOrFinal ? "Pregame projection from recent games: " : ""}
      Projected score {awayAbbr} {projection.displayAway ?? projection.awayMean ?? "—"}, {homeAbbr} {projection.displayHome ?? projection.homeMean ?? "—"}.
      {projection.totalMean != null
        ? ` Projected total ${projection.totalMean} (median ${projection.totalMedian ?? "—"}, middle 80% ${projection.totalP10 ?? "—"}–${projection.totalP90 ?? "—"}).`
        : ""}
      {projection.line != null && projection.hitProbability != null && projection.side
        ? ` Model hit chance for ${projection.side} ${projection.line} is ${projection.hitProbability}%.`
        : ""}
    </p>
  );
}
