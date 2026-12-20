import { hitRateTone } from "@/lib/odds";
import { cls } from "@/lib/client";
import type { HitWindow } from "@/lib/types";

const TONE: Record<string, string> = {
  hot: "bg-hit text-bg",
  hit: "bg-hit/80 text-bg",
  "lean-hit": "bg-hit/40 text-hit",
  neutral: "bg-surface-2 text-muted",
  "lean-miss": "bg-miss/30 text-miss",
  miss: "bg-miss/70 text-white",
  cold: "bg-miss text-white",
};

const WINDOW_NAMES: Record<string, string> = {
  L5: "Last 5",
  L10: "Last 10",
  L20: "Last 20",
  "Last 5": "Last 5",
  "Last 10": "Last 10",
  "Last 20": "Last 20",
  Season: "Season",
  H2H: "H2H",
  "Head-to-Head": "H2H",
  Home: "Home",
  Away: "Away",
};

function pillHeader(label: string, window?: HitWindow | null) {
  const name = WINDOW_NAMES[label] ?? label;
  if (!name) return window?.label ?? "";
  if (!window) return name;
  const available = window.available ?? 0;
  const requested = name === "Last 5" ? 5 : name === "Last 10" ? 10 : name === "Last 20" ? 20 : null;
  if (requested == null || available < requested) return `${name} (${available})`;
  return name;
}

export function HitPill({ label, window }: { label: string; window?: HitWindow | null }) {
  const pct = window?.pct ?? null;
  const tone = hitRateTone(pct);
  return (
    <div className="min-w-[64px] text-center">
      <div className="text-[10px] tracking-wide text-muted">{pillHeader(label, window)}</div>
      <div className={cls("mt-1 rounded-md px-1.5 py-1 text-xs font-semibold", TONE[tone])}>
        {pct == null ? "—" : `${Math.round(pct)}%`}
      </div>
      <div className="mt-0.5 text-[10px] text-muted">
        {window && window.total > 0 ? `${window.hits}/${window.total}${window.pushes ? ` · ${window.pushes} push` : ""}` : window ? (window.available === 0 ? "0 available" : "n/a") : ""}
      </div>
    </div>
  );
}
