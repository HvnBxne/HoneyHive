export type ArbStakeSplit = {
  total: number;
  stakeA: number;
  stakeB: number;
  payout: number;
  profit: number;
  profitPct: number;
};

export function americanDecimal(odds: number): number | null {
  if (!Number.isFinite(odds) || odds === 0) return null;
  const decimal = odds > 0 ? 1 + odds / 100 : 1 + 100 / Math.abs(odds);
  return decimal > 1 ? decimal : null;
}

export function parseStakeTotal(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (!cleaned || cleaned === "." || cleaned === "-" || cleaned === "-.") return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;
  const cents = Math.round(value * 100);
  return cents > 0 ? cents / 100 : null;
}

function fromCents(cents: number) {
  return cents / 100;
}

export function splitArbStake(totalInput: number, oddsA: number, oddsB: number): ArbStakeSplit | null {
  if (!Number.isFinite(totalInput) || totalInput <= 0) return null;
  const totalCents = Math.round(totalInput * 100);
  if (totalCents <= 0) return null;
  const decimalA = americanDecimal(oddsA);
  const decimalB = americanDecimal(oddsB);
  if (decimalA == null || decimalB == null) return null;

  const invA = 1 / decimalA;
  const invB = 1 / decimalB;
  const denom = invA + invB;
  if (!(denom > 0) || !Number.isFinite(denom)) return null;

  let stakeACents = Math.round(totalCents * (invA / denom));
  if (stakeACents < 0) stakeACents = 0;
  if (stakeACents > totalCents) stakeACents = totalCents;
  let stakeBCents = totalCents - stakeACents;

  if (totalCents >= 2) {
    if (stakeACents === 0) {
      stakeACents = 1;
      stakeBCents = totalCents - 1;
    } else if (stakeBCents === 0) {
      stakeBCents = 1;
      stakeACents = totalCents - 1;
    }
  }

  const stakeA = fromCents(stakeACents);
  const stakeB = fromCents(stakeBCents);
  const total = fromCents(totalCents);
  const payout = fromCents(Math.round(Math.min(stakeA * decimalA, stakeB * decimalB) * 100));
  const profit = fromCents(Math.round((payout - total) * 100));
  const profitPct = total > 0 ? (profit / total) * 100 : 0;

  return { total, stakeA, stakeB, payout, profit, profitPct };
}

export function formatMoney(amount: number) {
  if (!Number.isFinite(amount)) return "—";
  const sign = amount < 0 ? "-" : "";
  return `${sign}$${Math.abs(amount).toFixed(2)}`;
}

export function formatSignedMoney(amount: number) {
  if (!Number.isFinite(amount)) return "—";
  if (amount > 0) return `+${formatMoney(amount)}`;
  return formatMoney(amount);
}
