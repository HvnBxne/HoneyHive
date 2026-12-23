"use client";

import Link from "next/link";
import { ProvenanceBadge } from "@/components/Badges";
import { DeepStatSearch } from "@/components/DeepStatSearch";
import { FavoritePlayerStar } from "@/components/FavoriteStar";
import { HitPill } from "@/components/HitPill";
import { TermLabel } from "@/components/InfoTip";
import { ParlayButton } from "@/components/ParlayButton";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { PregameLock } from "@/components/PregameLock";
import { gameForMatchup, lockedGameForMatchup } from "@/lib/game-lock";
import { livePropAnchor } from "@/lib/live-prop-board";
import { fullPropMarket, looksLikeAltPropLine } from "@/lib/pick-label";
import {
  historicalHitRate,
  propHitBadge,
  propHref,
  propLeg,
  selectedSide,
  touchdownHitNote,
  type PropBoardRow,
} from "@/lib/prop-board";
import { propSideView } from "@/lib/prop-side";
import type { Game } from "@/lib/types";

function PropSideTiles({
  row,
  href,
  matched,
  locked,
  live = false,
}: {
  row: PropBoardRow;
  href: string;
  matched: Game | null;
  locked: Game | null;
  live?: boolean;
}) {
  if (locked) {
    return (
      <PregameLock
        statusState={locked.statusState}
        completed={locked.completed}
        league={locked.league}
        eventId={locked.id}
        player={row.playerName}
      />
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {row.over.line != null && row.over.odds != null ? <ParlayButton compact leg={propLeg(row, "over", href, matched, live)} /> : null}
      {row.under.line != null && row.under.odds != null ? <ParlayButton compact leg={propLeg(row, "under", href, matched, live)} /> : null}
    </div>
  );
}

function SideAnalyticsToggle({
  row,
  side,
  onChange,
}: {
  row: PropBoardRow;
  side: "over" | "under";
  onChange: (side: "over" | "under") => void;
}) {
  if (row.over.line == null || row.under.line == null) return null;
  return (
    <div className="mt-1 flex gap-1">
      {(["over", "under"] as const).map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => onChange(item)}
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${side === item ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}
        >
          {item === "over" ? "Over" : "Under"}
        </button>
      ))}
    </div>
  );
}

export function PropBoardList({
  rows,
  games,
  analyticsSides,
  onAnalyticsSide,
  live = false,
  highlightPlayer,
}: {
  rows: PropBoardRow[];
  games: Game[];
  analyticsSides: Record<string, "over" | "under">;
  onAnalyticsSide: (id: string, side: "over" | "under") => void;
  live?: boolean;
  highlightPlayer?: string | null;
}) {
  const mobileAnchors = new Set<string>();
  const desktopAnchors = new Set<string>();
  return (
    <>
      <div className="grid gap-3 md:hidden">
        {rows.map((row) => {
          const side = selectedSide(row, analyticsSides[row.id]);
          const view = propSideView(row, side);
          const matched = gameForMatchup(games, row.matchup, row.eventId);
          const href = propHref(row, side, matched);
          const locked = live ? null : lockedGameForMatchup(games, row.matchup, row.eventId);
          const tdNote = touchdownHitNote(row, side);
          const playerKey = row.playerName.toLowerCase();
          const anchor = live && !mobileAnchors.has(playerKey) ? livePropAnchor(row.playerName) : undefined;
          if (anchor) mobileAnchors.add(playerKey);
          const highlighted = Boolean(highlightPlayer && playerKey === highlightPlayer.toLowerCase());
          return (
            <article
              key={row.id}
              id={anchor}
              data-live-prop={anchor}
              className={`rounded-2xl border border-white/5 bg-surface p-3 ${highlighted ? "ring-2 ring-gold" : ""}`}
            >
              <Link href={href} className="inline-flex items-center gap-2 font-semibold tracking-tight hover:text-gold">
                <PlayerHeadshot name={row.playerName} league={row.league} playerId={row.espnPlayerId} headshot={row.headshot} />
                {row.playerName}
              </Link>
              <div className="mt-1 text-xs text-muted">
                {row.teamHint || row.position ? `${[row.teamHint, row.position].filter(Boolean).join(" · ")} · ` : ""}
                {row.matchup} · {fullPropMarket(row.market, row.marketKey)}
              </div>
              {tdNote && <div className="mt-1 text-[11px] text-honey">{tdNote}</div>}
              <div className="mt-1 inline-flex rounded-full bg-gold/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-gold">
                {propHitBadge(row, side)}
              </div>
              <SideAnalyticsToggle row={row} side={side} onChange={(next) => onAnalyticsSide(row.id, next)} />
              {view.model && view.model.sample >= 5 && (
                <div className="mt-1 text-[11px] tabular-nums text-muted">
                  {view.side === "under" ? "Under" : "Over"} model hit {view.model.hitProbability}% · Score {view.model.compositeScore} · {view.marketReferenceLabel}
                  {view.sampleUsed ? ` · ${view.sampleUsed === "l10" ? "Last 10" : "Season"}` : ""}
                </div>
              )}
              {!view.model && view.hitRates && (
                <div className="mt-1 text-[11px] text-muted">
                  Historical {view.side === "under" ? "Under" : "Over"} hit rate {historicalHitRate(row, side) == null ? "—" : `${historicalHitRate(row, side)}%`}
                </div>
              )}
              <div className="mt-2">
                <PropSideTiles row={row} href={href} matched={matched} locked={locked} live={live} />
              </div>
              <div className="mt-2 grid grid-cols-5 gap-1">
                <HitPill label="Last 5" window={view.hitRates?.l5} />
                <HitPill label="Last 10" window={view.hitRates?.l10} />
                <HitPill label="Last 20" window={view.hitRates?.l20} />
                <HitPill label="Season" window={view.hitRates?.season} />
                <HitPill label="H2H" window={view.hitRates?.h2h} />
              </div>
            </article>
          );
        })}
      </div>
      <div className="hidden overflow-x-auto rounded-2xl border border-white/5 md:block">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-surface-2 text-xs tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Player</th>
              <th className="px-3 py-2">
                <TermLabel term="overUnder">Best Over / Under</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="last5">Last 5</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="last10">Last 10</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="last20">Last 20</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="season">Season</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="h2h">Head-to-Head</TermLabel>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const side = selectedSide(row, analyticsSides[row.id]);
              const view = propSideView(row, side);
              const matched = gameForMatchup(games, row.matchup, row.eventId);
              const href = propHref(row, side, matched);
              const locked = live ? null : lockedGameForMatchup(games, row.matchup, row.eventId);
              const tdNote = touchdownHitNote(row, side);
              const highlighted = Boolean(highlightPlayer && row.playerName.toLowerCase() === highlightPlayer.toLowerCase());
              const playerKey = row.playerName.toLowerCase();
              const anchor = live && !desktopAnchors.has(playerKey) ? livePropAnchor(row.playerName) : undefined;
              if (anchor) desktopAnchors.add(playerKey);
              return (
                <tr
                  key={row.id}
                  data-live-prop={anchor}
                  className={`border-t border-white/5 bg-surface ${highlighted ? "ring-2 ring-inset ring-gold" : ""}`}
                >
                  <td className="px-3 py-3">
                    <Link href={href} className="inline-flex items-center gap-2 font-medium hover:text-gold">
                      <PlayerHeadshot name={row.playerName} league={row.league} playerId={row.espnPlayerId} headshot={row.headshot} />
                      {row.playerName}
                    </Link>
                    <div className="text-xs text-muted">
                      {row.teamHint || row.position ? `${[row.teamHint, row.position].filter(Boolean).join(" · ")} · ` : ""}
                      {row.matchup} · {fullPropMarket(row.market, row.marketKey)}
                    </div>
                    {tdNote && <div className="mt-1 text-[11px] text-honey">{tdNote}</div>}
                    <div className="mt-1 inline-flex rounded-full bg-gold/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-gold">
                      {propHitBadge(row, side)}
                    </div>
                    <SideAnalyticsToggle row={row} side={side} onChange={(next) => onAnalyticsSide(row.id, next)} />
                    {looksLikeAltPropLine(row.over.line, row.under.line) && (
                      <div className="mt-1 text-[11px] text-muted">One side looks like an alternate line, so the model uses the main number only.</div>
                    )}
                    {view.model && view.model.sample >= 5 && (
                      <div className="mt-1 text-[11px] text-muted">
                        {view.side === "under" ? "Under" : "Over"} · Mean {view.model.mean} · Median {view.model.median} · Middle 80% {view.model.p10}–{view.model.p90} · Model hit {view.model.hitProbability}% · Score {view.model.compositeScore} · {view.marketReferenceLabel}
                        {view.sampleUsed ? ` · ${view.sampleUsed === "l10" ? "Last 10 window" : "Season window"}` : ""}
                        {!view.model.eligible ? " · Held out of ranked picks" : ""}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <ProvenanceBadge provenance={row.provenance} />
                      <FavoritePlayerStar
                        player={{
                          league: row.league,
                          id: row.espnPlayerId ?? `name:${row.playerName.toLowerCase()}`,
                          name: row.playerName,
                        }}
                      />
                      <DeepStatSearch league={row.league} query={`${row.playerName} last 5 games`} />
                    </div>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <PropSideTiles row={row} href={href} matched={matched} locked={locked} live={live} />
                  </td>
                  <td className="px-3 py-2"><HitPill label="Last 5" window={view.hitRates?.l5} /></td>
                  <td className="px-3 py-2"><HitPill label="Last 10" window={view.hitRates?.l10} /></td>
                  <td className="px-3 py-2"><HitPill label="Last 20" window={view.hitRates?.l20} /></td>
                  <td className="px-3 py-2"><HitPill label="Season" window={view.hitRates?.season} /></td>
                  <td className="px-3 py-2"><HitPill label="H2H" window={view.hitRates?.h2h} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
