"use client";

import { isPregameLocked } from "@/lib/game-lock";
import { InfoTip } from "./InfoTip";

export { isPregameLocked };

export function PregameLock({
  statusState,
  completed,
  compact = false,
}: {
  statusState?: string;
  completed?: boolean;
  compact?: boolean;
}) {
  const final = statusState === "post" || Boolean(completed);
  return (
    <span className="inline-flex max-w-full items-center gap-0.5 rounded-full border border-white/15 bg-surface-2 px-2 py-1 text-[11px] font-semibold text-muted">
      {final ? "Final" : compact ? "Locked" : "🔒 Pre-Game Locked"}
      {!final && <InfoTip term="pregameLocked" compact />}
    </span>
  );
}
