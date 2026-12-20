"use client";

import { useEffect, useMemo, useState } from "react";
import { FiltersMenu } from "@/components/FiltersMenu";
import { MissingBookNote } from "@/components/SportsbookFilter";
import { PropBoardList } from "@/components/PropBoardList";
import { loadGameProps } from "@/lib/game-props-cache";
import {
  filterLivePropRowForBook,
  groupLivePropRows,
  livePropAnchor,
  mergeLivePropEnrichment,
} from "@/lib/live-prop-board";
import { positionMatchesFilter } from "@/lib/player-stats";
import {
  marketMatchesFilter,
  PROP_MARKETS,
  PROP_POSITIONS,
  PROP_SORTS,
  sortPropRows,
  type PropBoardRow,
  type PropSort,
} from "@/lib/prop-board";
import { bookDisplayName, PREFERRED_BOOKS, type PreferredBookId } from "@/lib/sportsbooks";
import { usePreferredBook } from "@/lib/use-preferred-book";
import type { Game, LivePick } from "@/lib/types";

export function LivePlayerProps({
  picks,
  game,
  highlightPlayer,
}: {
  picks: LivePick[];
  game?: Game | null;
  highlightPlayer?: string | null;
}) {
  const league = game?.league ?? picks[0]?.league ?? "nfl";
  const eventId = game?.id ?? picks[0]?.eventId ?? "";
  const preferredBook = usePreferredBook();
  const liveRows = useMemo(() => groupLivePropRows(picks, game), [picks, game]);
  const highlighted = Boolean(
    highlightPlayer && liveRows.some((row) => row.playerName.toLowerCase() === highlightPlayer.toLowerCase()),
  );
  const [manualOpen, setManualOpen] = useState(false);
  const [highlightClosed, setHighlightClosed] = useState(false);
  const open = highlighted ? !highlightClosed : manualOpen;
  const [market, setMarket] = useState("all");
  const [position, setPosition] = useState("All");
  const [sort, setSort] = useState<PropSort>("default");
  const [bookOverride, setBookOverride] = useState<PreferredBookId | null>(null);
  const book = bookOverride ?? preferredBook;
  const [q, setQ] = useState("");
  const [analyticsSides, setAnalyticsSides] = useState<Record<string, "over" | "under">>({});
  const [enriched, setEnriched] = useState<PropBoardRow[] | null>(null);
  const [enrichError, setEnrichError] = useState("");

  useEffect(() => {
    if (!open || !eventId) return;
    let cancelled = false;
    loadGameProps(league, eventId, "all")
      .then((payload) => {
        if (!cancelled) {
          setEnriched(payload.rows ?? []);
          setEnrichError("");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setEnriched([]);
          setEnrichError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, league, eventId]);

  useEffect(() => {
    if (!open || !highlightPlayer) return;
    const id = livePropAnchor(highlightPlayer);
    const nodes = [...document.querySelectorAll<HTMLElement>(`[data-live-prop="${id}"], #${CSS.escape(id)}`)];
    const target = nodes.find((node) => node.offsetParent !== null) ?? nodes[0];
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [open, highlightPlayer, enriched]);

  const rows = useMemo(
    () => (enriched ? mergeLivePropEnrichment(liveRows, enriched) : liveRows),
    [liveRows, enriched],
  );
  const activeMarket = PROP_MARKETS[league].some((entry) => entry.key === market) ? market : "all";
  const activePosition = PROP_POSITIONS[league].includes(position) ? position : "All";
  const positionsReady = rows.some((row) => Boolean(row.position));
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.flatMap((row) => {
      const booked = filterLivePropRowForBook(row, book);
      if (!booked) return [];
      if (!marketMatchesFilter(booked, activeMarket)) return [];
      if (positionsReady && !positionMatchesFilter(league, booked.position, activePosition)) return [];
      if (!needle) return [booked];
      const haystack = `${booked.playerName} ${booked.matchup ?? ""} ${booked.market}`.toLowerCase();
      return haystack.includes(needle) ? [booked] : [];
    });
  }, [rows, book, activeMarket, activePosition, league, positionsReady, q]);
  const sortedRows = useMemo(() => sortPropRows(filtered, sort, analyticsSides), [filtered, sort, analyticsSides]);
  const games = useMemo(() => (game ? [game] : []), [game]);

  if (!liveRows.length) return null;

  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (highlighted) setHighlightClosed((value) => !value);
          else setManualOpen((value) => !value);
        }}
        className="flex w-full items-center gap-2 rounded-2xl border border-white/10 bg-surface-2 px-3 py-2 text-left"
      >
        <span className="min-w-0 flex-1 text-[11px] font-medium uppercase tracking-wider text-muted">
          Live Player Props ({liveRows.length})
        </span>
        <span aria-hidden className={`text-gold transition ${open ? "rotate-180" : ""}`}>
          ▾
        </span>
      </button>
      {open ? (
        <div className="mt-2 space-y-3">
          <FiltersMenu
            summary={[
              "Filters",
              PROP_MARKETS[league].find((entry) => entry.key === activeMarket)?.label,
              activePosition !== "All" ? activePosition : null,
              sort !== "default" ? PROP_SORTS.find((entry) => entry.key === sort)?.label : null,
              book !== "all" ? bookDisplayName(book) : null,
              q.trim() ? q.trim() : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            activeCount={
              Number(activeMarket !== "all") +
              Number(activePosition !== "All") +
              Number(sort !== "default") +
              Number(book !== "all") +
              Number(Boolean(q.trim()))
            }
            sections={[
              {
                id: "stat",
                label: "Stat",
                value: activeMarket,
                options: PROP_MARKETS[league].map((entry) => ({ id: entry.key, label: entry.label })),
                onChange: setMarket,
              },
              {
                id: "position",
                label: "Position",
                value: activePosition,
                options: PROP_POSITIONS[league].map((entry) => ({ id: entry, label: entry })),
                onChange: setPosition,
              },
              {
                id: "sort",
                label: "Sort",
                value: sort,
                options: PROP_SORTS.map((entry) => ({ id: entry.key, label: entry.label })),
                onChange: (id) => setSort(id as PropSort),
              },
              {
                id: "sportsbook",
                label: "Sportsbook",
                value: book,
                options: PREFERRED_BOOKS.map((entry) => ({ id: entry.id, label: entry.name })),
                onChange: (id) => setBookOverride(id as PreferredBookId),
              },
            ]}
            search={{ value: q, onChange: setQ, placeholder: "Filter players" }}
            onReset={() => {
              setMarket("all");
              setPosition("All");
              setSort("default");
              setBookOverride("all");
              setQ("");
            }}
          />
          {enriched == null ? <div className="text-xs text-muted">Loading hit rates and sportsbooks…</div> : null}
          {enrichError ? <div className="text-xs text-muted">Hit rates unavailable. Showing posted live lines.</div> : null}
          <p className="text-xs text-muted">
            Showing {sortedRows.length} live prop{sortedRows.length === 1 ? "" : "s"}
            {book !== "all" ? ` with a posted ${bookDisplayName(book)} line` : ""}.
          </p>
          {book !== "all" && !sortedRows.length ? (
            <MissingBookNote bookName={bookDisplayName(book)} noun="live player props" onShowAll={() => setBookOverride("all")} />
          ) : null}
          <PropBoardList
            rows={sortedRows}
            games={games}
            analyticsSides={analyticsSides}
            onAnalyticsSide={(id, side) => setAnalyticsSides((prev) => ({ ...prev, [id]: side }))}
            live
            highlightPlayer={highlightPlayer}
          />
        </div>
      ) : null}
    </div>
  );
}
