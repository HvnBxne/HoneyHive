"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { HeroAnswer } from "@/components/HeroAnswer";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { StatTable } from "@/components/StatTable";
import { api } from "@/lib/client";
import { useLoad } from "@/lib/use-load";
import type { AskAnswer } from "@/lib/ask-types";

const EXAMPLES: Record<string, string[]> = {
  nfl: ["Who leads the NFL in passing yards?", "Seahawks last 10 games", "Joe Burrow passing yards"],
  nba: ["Who leads the NBA in scoring?", "Thunder last 10 games", "Shai Gilgeous-Alexander points"],
  mlb: ["Who leads MLB in home runs?", "Dodgers last 10 games"],
  ncaaf: ["Who leads college football in passing yards?", "Texas last 10 games"],
};

function AskInner() {
  const params = useSearchParams();
  const league = params.get("league") || "nfl";
  const question = (params.get("q") || "").trim();
  const examples = EXAMPLES[league] ?? EXAMPLES.nfl;
  const { data, error, loading } = useLoad(question ? `ask:${league}:${question}` : "ask:idle", () =>
    question
      ? api<AskAnswer>(`/api/statmuse/ask?league=${encodeURIComponent(league)}&q=${encodeURIComponent(question)}`)
      : Promise.resolve(null),
  );
  const hits = useMemo(() => data?.hits ?? [], [data]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Ask</h1>
        <p className="mt-1 text-sm text-muted">Ask in plain English. HoneyHive answers from StatMuse when a key is configured, otherwise from live ESPN logs and schedules.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {examples.map((example) => (
          <Link
            key={example}
            href={`/ask?league=${league}&q=${encodeURIComponent(example)}`}
            className="rounded-full border border-white/10 bg-surface px-3 py-1.5 text-xs text-honey"
          >
            {example}
          </Link>
        ))}
      </div>
      {!question && <div className="rounded-2xl border border-white/10 bg-surface p-4 text-sm text-muted">Type a question in the ask bar, or tap an example.</div>}
      {loading && <div className="text-sm text-muted">Looking up the answer…</div>}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</div>}
      {data && (
        <>
          <HeroAnswer answer={data} />
          <StatTable columns={data.columns} rows={data.rows} average={data.average} total={data.total} league={data.league} />
          {!!hits.length && (
            <div className="rounded-2xl border border-white/10 bg-surface p-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">Related</div>
              <div className="mt-2 space-y-2">
                {hits.slice(0, 6).map((hit) => (
                  <Link key={`${hit.type}-${hit.href}`} href={hit.href} className="flex items-center gap-2 text-sm hover:text-gold">
                    {hit.type === "player" || hit.type === "prop" ? (
                      <PlayerHeadshot name={hit.title} league={hit.league} playerId={hit.type === "player" ? hit.id : undefined} headshot={hit.headshot} />
                    ) : null}
                    <span>
                      {hit.title}
                      <span className="ml-2 text-xs text-muted">{hit.subtitle}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function AskPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading ask…</div>}>
      <AskInner />
    </Suspense>
  );
}
