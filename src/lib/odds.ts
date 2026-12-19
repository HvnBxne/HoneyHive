import { americanToImplied, impliedToAmerican } from "./http";

export type DevigMethod = "multiplicative" | "additive" | "power";

export function noVigPair(
  oddsA: number,
  oddsB: number,
  method: DevigMethod = "multiplicative",
): { fairA: number; fairB: number; fairOddsA: number; fairOddsB: number; vig: number } {
  const pA = americanToImplied(oddsA);
  const pB = americanToImplied(oddsB);
  const overround = pA + pB;
  const vig = overround - 1;
  let fairA = 0.5;
  let fairB = 0.5;
  if (method === "additive") {
    const adj = vig / 2;
    fairA = Math.max(0.01, pA - adj);
    fairB = Math.max(0.01, pB - adj);
    const sum = fairA + fairB;
    fairA /= sum;
    fairB /= sum;
  } else if (method === "power") {
    let lo = 0.01;
    let hi = 2;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const sum = Math.pow(pA, mid) + Math.pow(pB, mid);
      if (sum > 1) lo = mid;
      else hi = mid;
    }
    const k = (lo + hi) / 2;
    fairA = Math.pow(pA, k);
    fairB = Math.pow(pB, k);
    const sum = fairA + fairB;
    fairA /= sum;
    fairB /= sum;
  } else {
    fairA = pA / overround;
    fairB = pB / overround;
  }
  return {
    fairA,
    fairB,
    fairOddsA: impliedToAmerican(fairA),
    fairOddsB: impliedToAmerican(fairB),
    vig,
  };
}

export function expectedValue(fairProb: number, odds: number) {
  const decimal = odds > 0 ? 1 + odds / 100 : 1 + 100 / Math.abs(odds);
  return fairProb * (decimal - 1) - (1 - fairProb);
}

export function kellyFraction(fairProb: number, odds: number) {
  const b = odds > 0 ? odds / 100 : 100 / Math.abs(odds);
  const q = 1 - fairProb;
  const k = (b * fairProb - q) / b;
  return Math.max(0, k);
}

export function parlayImplied(oddsList: number[]) {
  return oddsList.reduce((acc, odds) => acc * americanToImplied(odds), 1);
}

export function hitRateTone(pct: number | null) {
  if (pct === null) return "neutral";
  if (pct >= 80) return "hot";
  if (pct >= 66) return "hit";
  if (pct >= 51) return "lean-hit";
  if (pct === 50) return "neutral";
  if (pct >= 30) return "lean-miss";
  if (pct >= 15) return "miss";
  return "cold";
}
