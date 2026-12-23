"use client";

import Link from "next/link";
import { useLoad } from "@/lib/use-load";
import { api } from "@/lib/client";
import type { ResearchPayload } from "@/lib/research";
import { PlayerHeadshot } from "./PlayerHeadshot";

export function ResearchModules({ league, compact = false, hideHighlights = false }: { league: string; compact?: boolean; hideHighlights?: boolean }) {
  const { data, error, loading } = useLoad(`research:${league}`, () => api<ResearchPayload>(`/api/research?league=${league}`));
  if (loading) return <div className="text-sm text-muted">Loading league research…</div>;
  if (error) return <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</div>;
  if (!data) return null;

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      {!hideHighlights && !!data.spotlights.length && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Spotlight</h2>
          {data.spotlights.map((card) => (
            <Link
              key={card.id}
              href={card.href}
              className="block rounded-2xl border border-white/10 bg-surface p-3"
              style={{ boxShadow: card.color ? `inset 3px 0 0 #${card.color.replace("#", "")}` : undefined }}
            >
              <div className="flex items-center gap-2">
                <PlayerHeadshot name={card.name} league={data.league} playerId={card.id} headshot={card.headshot} size={32} />
                <div className="font-semibold">{card.name}</div>
                <div className="text-xs text-muted">{card.team}</div>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                {card.stats.map((stat) => (
                  <div key={stat.label}>
                    <div className="uppercase tracking-wider text-muted">{stat.label}</div>
                    <div className="tabular-nums font-semibold">{stat.value}</div>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-sm text-honey">{card.callout}</p>
            </Link>
          ))}
        </section>
      )}

      {!hideHighlights && !!data.trends.length && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Recent standouts</h2>
          {data.trends.map((card) => (
            <Link key={card.id} href={card.href} className="block rounded-2xl border border-white/10 bg-surface p-3">
              <div className="flex items-center gap-2 font-semibold">
                <PlayerHeadshot name={card.name} league={data.league} playerId={card.id} headshot={card.headshot} />
                {card.name}
              </div>
              <div className="mt-2 space-y-2">
                {card.games.map((game) => (
                  <div key={`${card.id}-${game.date}-${game.opponent}`} className="rounded-xl bg-surface-2 px-2 py-2 text-xs">
                    <div className="flex justify-between gap-2 text-muted">
                      <span>{game.opponent}</span>
                      <span>{game.date}</span>
                      <span>{game.result}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {game.chips.map((chip) => (
                        <span key={chip} className="rounded-full bg-bg px-2 py-0.5 tabular-nums text-honey">
                          {chip}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Link>
          ))}
        </section>
      )}

      {!!data.leaders.length && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">League leaders</h2>
          {data.leaders.map((card) => (
            <div key={card.key} className="rounded-2xl border border-white/10 bg-surface p-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">{card.label}</div>
              <ol className="mt-2 space-y-1">
                {card.rows.slice(0, compact ? 3 : 5).map((row, index) => (
                  <li key={row.id || row.name}>
                    <Link href={row.href} className="flex items-center gap-2 text-sm">
                      <span className="w-4 tabular-nums text-muted">{index + 1}</span>
                      <PlayerHeadshot name={row.name} league={data.league} playerId={row.id} headshot={row.headshot} />
                      <span className="min-w-0 flex-1 truncate">{row.name}</span>
                      <span className="tabular-nums font-semibold">{row.value}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </section>
      )}

      {(!!data.ats.length || !!data.totals.length) && (
        <section className="rounded-2xl border border-white/10 bg-surface p-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Betting trends</h2>
          <div className="mt-2 space-y-1 text-sm">
            {data.ats.map((row) => (
              <div key={row.team} className="flex items-center gap-2">
                {row.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={row.logo} alt="" className="h-4 w-4 object-contain" />
                ) : null}
                <span className="min-w-0 flex-1 truncate">{row.team} against the spread</span>
                <span className="tabular-nums font-semibold">{row.record}</span>
              </div>
            ))}
            {data.totals.map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-2">
                <span>{row.label}</span>
                <span className="tabular-nums font-semibold">{row.record}</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">Against the spread and totals use completed games from this week and the posted line.</p>
        </section>
      )}
    </div>
  );
}
