"use client";

import { useMemo, useState } from "react";
import { ProvenanceBadge } from "@/components/Badges";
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
  const devig = useMemo(() => noVigPair(Number(odds) || -110, Number(oddsB) || -110, method), [odds, oddsB, method]);
  const fairProb = Number(fair) / 100;
  const evAmerican = Number(evOdds);
  const ev = expectedValue(fairProb, evAmerican);
  const kelly = kellyFraction(fairProb, evAmerican);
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
        <p className="mt-1 text-sm text-muted">Educational math for odds, no-vig fair value, EV, Kelly, and parlays. Informational only.</p>
        <div className="mt-2">
          <ProvenanceBadge provenance={{ kind: "MODEL", source: "HoneyHive" }} />
        </div>
      </div>
      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">Odds converter</h2>
        <input value={convertOdds} onChange={(e) => setConvertOdds(e.target.value)} className="mt-2 w-full rounded-xl bg-surface-2 px-3 py-2" />
        <div className="mt-2 text-sm text-muted">
          Implied {(implied * 100).toFixed(2)}% · Decimal {decimal.toFixed(3)} · Back to American {impliedToAmerican(implied)}
        </div>
      </section>
      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">No-vig / fair odds</h2>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <input value={odds} onChange={(e) => setOdds(e.target.value)} className="rounded-xl bg-surface-2 px-3 py-2" />
          <input value={oddsB} onChange={(e) => setOddsB(e.target.value)} className="rounded-xl bg-surface-2 px-3 py-2" />
          <select value={method} onChange={(e) => setMethod(e.target.value as DevigMethod)} className="rounded-xl bg-surface-2 px-3 py-2">
            <option value="multiplicative">Multiplicative</option>
            <option value="additive">Additive</option>
            <option value="power">Power</option>
          </select>
        </div>
        <div className="mt-2 text-sm text-muted">
          Fair {(devig.fairA * 100).toFixed(2)}% / {(devig.fairB * 100).toFixed(2)}% · Fair odds {formatOdds(devig.fairOddsA)} / {formatOdds(devig.fairOddsB)} · Vig {(devig.vig * 100).toFixed(2)}%
        </div>
      </section>
      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">Expected value & Kelly</h2>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input value={fair} onChange={(e) => setFair(e.target.value)} className="rounded-xl bg-surface-2 px-3 py-2" placeholder="Fair %" />
          <input value={evOdds} onChange={(e) => setEvOdds(e.target.value)} className="rounded-xl bg-surface-2 px-3 py-2" />
        </div>
        <div className="mt-2 text-sm text-muted">
          EV {(ev * 100).toFixed(2)}% per unit · Kelly {(kelly * 100).toFixed(2)}% of bankroll (informational)
        </div>
      </section>
      <section className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">Parlay probability</h2>
        <input value={parlay} onChange={(e) => setParlay(e.target.value)} className="mt-2 w-full rounded-xl bg-surface-2 px-3 py-2" />
        <div className="mt-2 text-sm text-muted">Combined implied probability {(parlayProb * 100).toFixed(2)}% (assumes independence).</div>
      </section>
    </div>
  );
}
