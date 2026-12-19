"use client";

import { useMemo, useState } from "react";
import { ProvenanceBadge } from "@/components/Badges";
import { TermLabel } from "@/components/InfoTip";
import { americanToImplied, formatOdds, impliedToAmerican } from "@/lib/http";
import { expectedValue, kellyFraction, noVigPair, parlayImplied, type DevigMethod } from "@/lib/odds";

export default function CalculatorsPage() {
  const [convertOdds, setConvertOdds] = useState("-110");
  const [odds, setOdds] = useState("-110");
  const [oddsB, setOddsB] = useState("-110");
  const [evOdds, setEvOdds] = useState("-110");
  const [method, setMethod] = useState<DevigMethod>("multiplicative");
  const [fair, setFair] = useState("52");
  const [parlay, setParlay] = useState("-110, -110, +120");

  const american = Number(convertOdds);
  const implied = americanToImplied(american);
  const decimal = american > 0 ? 1 + american / 100 : 1 + 100 / Math.abs(american || 1);
  const fairOdds = useMemo(() => noVigPair(Number(odds) || -110, Number(oddsB) || -110, method), [odds, oddsB, method]);
  const fairProb = Number(fair) / 100;
  const evAmerican = Number(evOdds);
  const ev = expectedValue(fairProb, evAmerican);
  const suggested = kellyFraction(fairProb, evAmerican);
  const parlayProb = parlayImplied(
    parlay
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n !== 0),
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Research Calculators</h1>
        <p className="mt-1 text-sm text-muted">
          Simple math for odds, True Fair Odds, Value Edge, Suggested Pick Size, and combined picks. Informational only.
        </p>
        <div className="mt-2">
          <ProvenanceBadge provenance={{ kind: "MODEL", source: "HoneyHive" }} />
        </div>
      </div>
      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">
          <TermLabel term="implied">Odds converter</TermLabel>
        </h2>
        <p className="mt-1 text-xs text-muted">Turn American odds into the win chance they imply, and into decimal odds.</p>
        <input value={convertOdds} onChange={(e) => setConvertOdds(e.target.value)} className="mt-2 w-full rounded-xl bg-surface-2 px-3 py-2" />
        <div className="mt-2 text-sm text-muted">
          Implied chance {(implied * 100).toFixed(2)}% · Decimal {decimal.toFixed(3)} · Back to American {impliedToAmerican(implied)}
        </div>
      </section>
      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">
          <TermLabel term="trueFairOdds">True Fair Odds</TermLabel>
        </h2>
        <p className="mt-1 text-xs text-muted">Odds with the sportsbook&apos;s built-in fee removed. Enter both sides of a two-way market.</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <input value={odds} onChange={(e) => setOdds(e.target.value)} className="rounded-xl bg-surface-2 px-3 py-2" />
          <input value={oddsB} onChange={(e) => setOddsB(e.target.value)} className="rounded-xl bg-surface-2 px-3 py-2" />
          <select value={method} onChange={(e) => setMethod(e.target.value as DevigMethod)} className="rounded-xl bg-surface-2 px-3 py-2">
            <option value="multiplicative">Standard split</option>
            <option value="additive">Even fee split</option>
            <option value="power">Weighted split</option>
          </select>
        </div>
        <div className="mt-2 text-sm text-muted">
          True fair chance {(fairOdds.fairA * 100).toFixed(2)}% / {(fairOdds.fairB * 100).toFixed(2)}% · True Fair Odds {formatOdds(fairOdds.fairOddsA)} / {formatOdds(fairOdds.fairOddsB)} ·{" "}
          <TermLabel term="sportsbookFee">Sportsbook fee</TermLabel> {(fairOdds.vig * 100).toFixed(2)}%
        </div>
      </section>
      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">
          <TermLabel term="valueEdge">Value Edge</TermLabel>
          {" & "}
          <TermLabel term="suggestedPickSize">Suggested Pick Size</TermLabel>
        </h2>
        <p className="mt-1 text-xs text-muted">Value Edge is how much better this price is than the true fair odds. Suggested Pick Size is a math guide only.</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input value={fair} onChange={(e) => setFair(e.target.value)} className="rounded-xl bg-surface-2 px-3 py-2" placeholder="True fair %" />
          <input value={evOdds} onChange={(e) => setEvOdds(e.target.value)} className="rounded-xl bg-surface-2 px-3 py-2" />
        </div>
        <div className="mt-2 text-sm text-muted">
          Value Edge {(ev * 100).toFixed(2)}% per unit · Suggested Pick Size {(suggested * 100).toFixed(2)}% of bankroll (informational)
        </div>
      </section>
      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">Combined pick chance</h2>
        <p className="mt-1 text-xs text-muted">Enter several American odds, separated by commas, to see the combined implied chance if each result is independent.</p>
        <input value={parlay} onChange={(e) => setParlay(e.target.value)} className="mt-2 w-full rounded-xl bg-surface-2 px-3 py-2" />
        <div className="mt-2 text-sm text-muted">Combined implied chance {(parlayProb * 100).toFixed(2)}%.</div>
      </section>
    </div>
  );
}
