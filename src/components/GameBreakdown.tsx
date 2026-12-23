"use client";

import { useEffect, useState } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { GamePropsPanel } from "@/components/GamePropsPanel";
import { ParlayButton } from "@/components/ParlayButton";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { api } from "@/lib/client";
import { MARKET_STAT } from "@/lib/leagues";
import { fullPropMarket } from "@/lib/pick-label";
import { formatBookName } from "@/lib/sportsbooks";
import type { AskAnswer } from "@/lib/ask-types";
import type { GameBreakdown, BreakdownProp } from "@/lib/breakdown-types";
import type { ParlayLeg } from "@/lib/parlay";

function TeamLogo({ src, label }: { src?: string; label: string }) {
  if (!src) return <span className="text-xs font-semibold text-muted">{label}</span>;
  return (
    // ESPN logo URLs come from the cached scoreboard.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={label} className="h-6 w-6 object-contain" />
  );
}

function signed(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function score(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return (Math.round(value * 10) / 10).toFixed(1);
}

function fallbackLabel(value?: string | null) {
  if (value === "seasonal_unavailable") return "Season scoring unavailable";
  if (value === "market_unavailable") return "Market line unavailable";
  if (value === "unavailable") return "Not enough scoring context";
  return value ? value.replaceAll("_", " ") : "";
}

function comparisonCopy(item: GameBreakdown) {
  if (!item.comparison || !item.insights) return null;
  const winner = item.comparison.tie
    ? "Insights has this as a tie."
    : item.comparison.oppositeWinner
      ? "The two projections pick different winners."
      : "Both projections pick the same winner.";
  return `Insights projects ${item.away.abbr} ${score(item.insights.awayScore)} · ${item.home.abbr} ${score(item.insights.homeScore)}. Spread gap ${item.comparison.disagreement.toFixed(1)} · total gap ${item.comparison.totalDiff.toFixed(1)}. ${winner}`;
}

function propLeg(item: GameBreakdown, prop: BreakdownProp, side: "over" | "under"): ParlayLeg {
  const odds = side === "over" ? prop.overOdds : prop.underOdds;
  const label = side === "over" ? "Over" : "Under";
  return {
    id: `${prop.id}:${side}`,
    league: item.league,
    kind: "prop",
    title: `${prop.playerName} ${fullPropMarket(prop.market, prop.marketKey)}`,
    matchup: item.matchup,
    selection: prop.marketKey === "touchdowns" ? "Anytime TD" : `${label} ${prop.line ?? ""} ${fullPropMarket(prop.market, prop.marketKey)}`.trim(),
    line: prop.line,
    odds,
    book: prop.book,
    playerName: prop.playerName,
    playerId: prop.playerId,
    headshot: prop.headshot,
    href: `/games/${item.league}/${item.id}`,
    side,
    statType: MARKET_STAT[prop.marketKey] ?? prop.marketKey,
    eventId: item.id,
    homeAbbr: item.home.abbr,
    awayAbbr: item.away.abbr,
    live: item.statusState === "in",
  };
}

function PropRow({ item, prop }: { item: GameBreakdown; prop: BreakdownProp }) {
  return (
    <div className="rounded-xl border border-white/10 bg-surface-2 px-3 py-2">
      <div className="flex items-start gap-2">
        <PlayerHeadshot name={prop.playerName} league={item.league} playerId={prop.playerId} headshot={prop.headshot} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {prop.teamLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={prop.teamLogo} alt={prop.teamAbbr ?? ""} className="h-4 w-4 object-contain" />
            ) : null}
            <div className="truncate text-sm font-semibold">{prop.playerName}</div>
            {prop.position ? <span className="text-[10px] font-semibold uppercase text-muted">{prop.position}</span> : null}
          </div>
          <div className="text-xs text-muted">{fullPropMarket(prop.market, prop.marketKey)}</div>
          <div className="mt-1 text-xs text-text">
            {prop.marketKey === "touchdowns"
              ? `Odds ${prop.overOdds != null ? (prop.overOdds > 0 ? `+${prop.overOdds}` : prop.overOdds) : "—"}`
              : `Line ${prop.line ?? "—"}`}
            {prop.book ? ` · ${formatBookName(prop.book) || prop.book}` : ""}
          </div>
          <div className="text-xs text-honey">
            {prop.marketKey === "touchdowns"
              ? `~${prop.projection ?? "—"} expected TDs`
              : `HoneyHive projection ${prop.projection ?? "—"}`}
            {prop.hitChance != null ? ` · ${prop.hitChance}% hit chance` : ""}
            {prop.lean ? ` · leans ${prop.lean}` : ""}
          </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {prop.overOdds != null ? <ParlayButton compact leg={propLeg(item, prop, "over")} /> : null}
        {prop.underOdds != null ? <ParlayButton compact leg={propLeg(item, prop, "under")} /> : null}
      </div>
    </div>
  );
}

const usageCache = new Map<string, string>();

function usageSummary(answer: string) {
  const text = answer.replace(/\s+/g, " ").trim();
  if (!text) return "No active season stats are recorded for this player, so the feeds do not show a current usage role.";
  if (/no (?:active )?season stats|no live honeyhive match|did not play|0 games|has not recorded/i.test(text)) {
    return "No active season stats are recorded for this player, so the feeds do not show a current usage role.";
  }
  return text.length > 220 ? `${text.slice(0, 217).trim()}…` : text;
}

function InjuryUsage({ league, query }: { league: string; query: string }) {
  const cacheKey = `${league}:${query.toLowerCase()}`;
  const [answer, setAnswer] = useState(() => usageCache.get(cacheKey) ?? "");
  const [loading, setLoading] = useState(() => !usageCache.has(cacheKey));
  useEffect(() => {
    if (usageCache.has(cacheKey)) return;
    let cancelled = false;
    api<AskAnswer>(`/api/statmuse/ask?league=${encodeURIComponent(league)}&q=${encodeURIComponent(query)}`)
      .then((payload) => {
        const summary = usageSummary(payload.answer || "");
        usageCache.set(cacheKey, summary);
        if (!cancelled) setAnswer(summary);
      })
      .catch(() => {
        const summary = "Usage could not be checked right now. The injury note above still uses the live injury report.";
        if (!cancelled) setAnswer(summary);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, league, query]);
  const href = `/ask?league=${encodeURIComponent(league)}&q=${encodeURIComponent(query)}`;
  return (
    <div className="mt-1">
      {loading ? <p className="text-xs text-muted">Checking usage...</p> : <p className="text-xs leading-5 text-text">{answer}</p>}
      <a href={href} className="mt-1 inline-block text-[11px] font-semibold text-honey">
        Full answer ↗
      </a>
    </div>
  );
}

function SchemeContext({ item }: { item: GameBreakdown }) {
  const [notes, setNotes] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      item.schemeQueries.map((entry) =>
        api<AskAnswer>(`/api/statmuse/ask?league=${encodeURIComponent(item.league)}&q=${encodeURIComponent(entry.query)}`)
          .then((payload) => `${entry.label}: ${payload.answer}`)
          .catch(() => ""),
      ),
    ).then((rows) => {
      if (!cancelled) setNotes(rows.filter(Boolean));
    });
    return () => {
      cancelled = true;
    };
  }, [item]);
  if (!notes.length) return <p className="text-xs text-muted">Checking sack and pass-defense context…</p>;
  return (
    <div className="space-y-1">
      {notes.map((note) => (
        <p key={note} className="text-xs leading-5 text-muted">{note}</p>
      ))}
    </div>
  );
}

export function GameBreakdownCard({
  item,
  defaultExpanded = false,
}: {
  item: GameBreakdown;
  defaultExpanded?: boolean;
}) {
  const [open, setOpen] = useState(defaultExpanded);
  const [propsOpen, setPropsOpen] = useState(false);
  const projectedSpread = item.projection.spreadHome;
  return (
    <article className="rounded-2xl border border-white/5 bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-gold">{item.league}</span>
            {item.divisionLabel ? (
              <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gold">{item.divisionLabel}</span>
            ) : null}
            {item.stakesLabel ? (
              <span className="rounded-full bg-hit/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-hit">{item.stakesLabel}</span>
            ) : null}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <TeamLogo src={item.away.logo} label={item.away.abbr} />
            <TeamLogo src={item.home.logo} label={item.home.abbr} />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{item.matchup}</div>
              <div className="text-xs text-muted">
                {item.away.record ?? "—"} · {item.home.record ?? "—"}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
        <div className="rounded-xl bg-surface-2 px-3 py-2">
          <div className="font-semibold text-muted">Market line</div>
          <div className="mt-1 text-text">
            {item.home.abbr} {signed(item.market.spreadHome)} · Total {item.market.total ?? "—"}
          </div>
        </div>
        <div className="rounded-xl bg-surface-2 px-3 py-2">
          <div className="font-semibold text-gold">HoneyHive projection</div>
          <div className="mt-1 text-text">
            {item.away.abbr} {score(item.projection.awayScore)} · {item.home.abbr} {score(item.projection.homeScore)}
          </div>
          <div className="text-muted">
            Spread {signed(projectedSpread)} · Total {score(item.projection.total)}
          </div>
          {item.projection.winProbHome != null ? (
            <div className="text-muted">
              Win chance {item.away.abbr} {item.projection.winProbAway}% · {item.home.abbr} {item.projection.winProbHome}%
            </div>
          ) : null}
          {item.context?.book ? <div className="text-muted">{item.context.book}</div> : null}
          {item.projection.marketWeight != null ? (
            <div className="text-muted">
              Blend: {Math.round((item.projection.marketWeight ?? 0) * 100)}% market · {Math.round((item.projection.seasonalWeight ?? 0) * 100)}% season
              {item.projection.fallback ? ` · ${fallbackLabel(item.projection.fallback)}` : ""}
            </div>
          ) : item.projection.fallback ? (
            <div className="text-muted">{fallbackLabel(item.projection.fallback)}</div>
          ) : null}
        </div>
      </div>
      {comparisonCopy(item) ? (
        <div className="mt-2 rounded-xl bg-surface-2 px-3 py-2 text-xs leading-5 text-muted">{comparisonCopy(item)}</div>
      ) : null}

      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="mt-3 flex w-full items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-left text-sm font-semibold text-text"
      >
        <span>{open ? "Hide breakdown" : "Full Breakdown"}</span>
        <span aria-hidden className="text-gold">{open ? "▴" : "▾"}</span>
      </button>

      <button
        type="button"
        aria-expanded={propsOpen}
        onClick={() => setPropsOpen((value) => !value)}
        className="mt-2 flex w-full items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-left text-sm font-semibold text-text"
      >
        <span>{propsOpen ? "Hide props" : "Props"}</span>
        <span aria-hidden className="text-gold">{propsOpen ? "▴" : "▾"}</span>
      </button>

      {propsOpen ? <GamePropsPanel item={item} /> : null}

      {open ? (
        <div className="mt-3 space-y-3">
          <section>
            <h3 className="text-sm font-semibold">Game narrative</h3>
            <p className="mt-1 text-sm leading-5 text-muted">{item.narrative}</p>
            <p className="mt-2 text-sm leading-5 text-text">{item.howItCouldGo}</p>
          </section>
          <section>
            <h3 className="text-sm font-semibold">Coaching style and the projection</h3>
            <p className="mt-1 text-sm leading-5 text-muted">{item.projection.explanation}</p>
            <div className="mt-2 grid gap-2">
              {[item.coaching.away, item.coaching.home].map((side) => (
                <div key={side.teamAbbr} className="rounded-xl bg-surface-2 px-3 py-2">
                  <div className="text-xs font-semibold text-gold">{side.staff}</div>
                  <p className="mt-1 text-xs leading-5 text-text">Offense: {side.offense}</p>
                  <p className="mt-1 text-xs leading-5 text-text">Defense: {side.defense}</p>
                  {side.notes.map((note) => (
                    <p key={note} className="mt-1 text-xs leading-5 text-muted">{note}</p>
                  ))}
                </div>
              ))}
            </div>
          </section>
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Injury and scheme context</h3>
            <p className="text-sm leading-5 text-muted">{item.injurySummary}</p>
            <SchemeContext item={item} />
            {item.injuries.length ? (
              item.injuries.map((injury) => (
                <div key={`${injury.teamAbbr}-${injury.playerName}`} className="rounded-xl bg-surface-2 px-3 py-2">
                  <div className="text-xs font-semibold text-text">
                    {injury.teamAbbr} · {injury.playerName} · {injury.position || "Player"} · {injury.status}
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted">{injury.note}</p>
                  <InjuryUsage league={item.league} query={injury.askQuery} />
                </div>
              ))
            ) : (
              <p className="text-sm text-muted">No key injuries are listed for this matchup.</p>
            )}
          </section>
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Projected player props</h3>
            <BetSlipHint />
            {item.props.length ? (
              item.props.map((prop) => <PropRow key={prop.id} item={item} prop={prop} />)
            ) : (
              <p className="text-sm text-muted">No live player props are posted for this matchup yet.</p>
            )}
          </section>
        </div>
      ) : null}
    </article>
  );
}
