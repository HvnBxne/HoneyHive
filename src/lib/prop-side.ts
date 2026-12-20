import { marketReferenceLabel } from "./prop-quotes";
import type { Evaluation, HitRates, PropModelView, PropRow, Side } from "./types";

export type PropSideName = Side;

export type PropSideSlice = {
  line: number | null;
  odds: number | null;
  book: string | null;
  model?: PropModelView | null;
  hitRates?: HitRates | null;
  sampleUsed?: "l10" | "season" | null;
  marketReference?: Evaluation["marketReference"];
};

export type SidedPropRow = PropRow & {
  hitRates?: HitRates | null;
  model?: PropModelView | null;
  sides?: {
    over?: (PropSideSlice & Partial<Evaluation>) | null;
    under?: (PropSideSlice & Partial<Evaluation>) | null;
  };
};

function posted(side: { line: number | null; odds: number | null } | null | undefined) {
  return side != null && (side.line != null || side.odds != null);
}

export function propRowSide(row: Pick<PropRow, "over" | "under">): PropSideName {
  if (!posted(row.over) && posted(row.under)) return "under";
  return "over";
}

export function propSideView(row: SidedPropRow, side: PropSideName = propRowSide(row)) {
  const slice = row.sides?.[side] ?? null;
  const offer = side === "under" ? row.under : row.over;
  const model = slice?.model ?? (side === "over" && propRowSide(row) === "over" ? row.model ?? null : side === "under" && propRowSide(row) === "under" ? row.model ?? null : null);
  const hitRates = slice?.hitRates ?? (propRowSide(row) === side ? row.hitRates ?? null : null);
  const marketReference = slice?.marketReference ?? model?.marketReference ?? "none";
  return {
    side,
    line: offer.line,
    odds: offer.odds,
    book: offer.book,
    model: model ?? null,
    hitRates: hitRates ?? null,
    sampleUsed: slice?.sampleUsed ?? null,
    marketReference,
    marketReferenceLabel: marketReferenceLabel(marketReference),
  };
}
