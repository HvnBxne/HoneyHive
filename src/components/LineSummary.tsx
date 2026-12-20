import { formatOdds } from "@/lib/http";
import { signedLine } from "@/lib/pick-label";
import type { Game } from "@/lib/types";

function fmtLine(value: number | null | undefined, signed = false) {
  if (value == null) return "—";
  return signed ? signedLine(value) || String(value) : String(value);
}

function Move({ open, current }: { open: string; current: string }) {
  return (
    <div className="mt-1 text-[10px] leading-4 text-muted sm:text-[11px]">
      <div className="whitespace-nowrap">Open {open}</div>
      <div className="whitespace-nowrap">→ {current}</div>
    </div>
  );
}

export function LineSummary({ game, compact = false }: { game: Game; compact?: boolean }) {
  const odds = game.odds;
  const spreadFlipped =
    odds?.spreadAway?.openLine != null &&
    odds.spreadAway.line != null &&
    Math.sign(odds.spreadAway.openLine) !== Math.sign(odds.spreadAway.line) &&
    Math.sign(odds.spreadAway.line) !== 0;
  const spreadOpen = fmtLine(odds?.spreadAway?.openLine, true);
  const spreadNow = fmtLine(odds?.spreadAway?.line, true);
  const totalOpen = fmtLine(odds?.over?.openLine);
  const totalNow = fmtLine(odds?.total);
  const mlOpen = `${formatOdds(odds?.mlAway?.openOdds)} / ${formatOdds(odds?.mlHome?.openOdds)}`;
  const mlNow = `${formatOdds(odds?.mlAway?.odds)} / ${formatOdds(odds?.mlHome?.odds)}`;
  const hasMlOpen = odds?.mlAway?.openOdds != null || odds?.mlHome?.openOdds != null;
  const live = game.statusState === "in";
  const spreadLabel = live ? "Live Spread" : "Spread";
  const totalLabel = live ? "Live Total" : "Total";
  const mlLabel = live ? (compact ? "Live ML" : "Live Moneyline") : "Moneyline";

  return (
    <div className="mt-3 grid grid-cols-3 gap-1.5 sm:gap-2">
      <div className="min-w-0 rounded-xl bg-surface-2 px-2 py-2">
        <div className="text-[11px] font-medium uppercase tracking-wider text-muted">{spreadLabel}</div>
        <div className="mt-1 whitespace-nowrap text-sm font-semibold tabular-nums leading-5">{odds?.details ?? "—"}</div>
        {compact ? null : <Move open={spreadOpen} current={spreadNow} />}
        {!compact && spreadFlipped ? <div className="text-[11px] leading-4 text-muted">Flipped</div> : null}
      </div>
      <div className="min-w-0 rounded-xl bg-surface-2 px-2 py-2">
        <div className="text-[11px] font-medium uppercase tracking-wider text-muted">{totalLabel}</div>
        <div className="mt-1 whitespace-nowrap text-sm font-semibold tabular-nums leading-5">{odds?.total ?? "—"}</div>
        {compact ? null : <Move open={totalOpen} current={totalNow} />}
      </div>
      <div className="min-w-0 rounded-xl bg-surface-2 px-2 py-2">
        <div className="text-[11px] font-medium uppercase tracking-wider text-muted">{mlLabel}</div>
        <div className="mt-1 whitespace-nowrap text-[13px] font-semibold tabular-nums leading-5 sm:text-sm">{mlNow}</div>
        {compact ? (
          <div className="mt-1 text-[11px] leading-4 text-muted">{game.away.abbr} / {game.home.abbr}</div>
        ) : hasMlOpen ? (
          <Move open={mlOpen} current={mlNow} />
        ) : (
          <div className="mt-1 text-[11px] leading-4 text-muted">{game.away.abbr} / {game.home.abbr}</div>
        )}
      </div>
    </div>
  );
}
