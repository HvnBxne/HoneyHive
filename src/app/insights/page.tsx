"use client";

import Link from "next/link";
import { useState } from "react";
import { LeaguePills, ProvenanceBadge } from "@/components/Badges";
import { api } from "@/lib/client";
import { useLoad } from "@/lib/use-load";
import type { InsightCard } from "@/lib/types";

export default function InsightsPage() {
  const [league, setLeague] = useState("nfl");
  const { data, error, loading } = useLoad(`insights:${league}`, () =>
    api<{ cards: InsightCard[] }>(`/api/insights?league=${league}`),
  );
  const cards = data?.cards ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Picks & Insights</h1>
        <p className="mt-1 text-sm text-muted">
          Data-backed research cards from live lines, public splits, and player hit rates. No wagering.
        </p>
      </div>
      <LeaguePills value={league} onChange={setLeague} />
      {loading && <div className="text-sm text-muted">Loading live research…</div>}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</div>}
      <div className="grid gap-3 md:grid-cols-2">
        {cards.map((card) => (
          <Link key={card.id} href={card.href} className="rounded-2xl border border-white/5 bg-surface p-4 hover:border-gold/40">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-gold">{card.league}</span>
              <ProvenanceBadge provenance={card.provenance} />
            </div>
            <h2 className="text-base font-semibold">{card.title}</h2>
            <p className="mt-2 text-sm text-muted">{card.body}</p>
          </Link>
        ))}
      </div>
      {!loading && !cards.length && !error && (
        <div className="rounded-2xl bg-surface p-6 text-sm text-muted">No insight cards for this league right now.</div>
      )}
    </div>
  );
}
