export type ScorePair = {
  away: number | null | undefined;
  home: number | null | undefined;
};

export type ProjectionComparison = {
  marginA: number;
  marginB: number;
  disagreement: number;
  totalDiff: number;
  oppositeWinner: boolean;
  tie: boolean;
};

function finiteScore(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value);
}

export function compareProjections(insights: ScorePair | null | undefined, breakdowns: ScorePair | null | undefined): ProjectionComparison | null {
  if (!insights || !breakdowns) return null;
  if (!finiteScore(insights.away) || !finiteScore(insights.home) || !finiteScore(breakdowns.away) || !finiteScore(breakdowns.home)) return null;
  const marginA = Math.round((insights.away - insights.home) * 10) / 10;
  const marginB = Math.round((breakdowns.away - breakdowns.home) * 10) / 10;
  const totalA = Math.round((insights.away + insights.home) * 10) / 10;
  const totalB = Math.round((breakdowns.away + breakdowns.home) * 10) / 10;
  return {
    marginA,
    marginB,
    disagreement: Math.round(Math.abs(marginA - marginB) * 10) / 10,
    totalDiff: Math.round(Math.abs(totalA - totalB) * 10) / 10,
    oppositeWinner: marginA * marginB < 0,
    tie: marginA === 0 || marginB === 0,
  };
}
