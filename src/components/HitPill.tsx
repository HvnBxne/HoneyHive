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

export function HitPill({ label, window }: { label: string; window?: HitWindow | null }) {
  const pct = window?.pct ?? null;
  const tone = hitRateTone(pct);
  return (
    <div className="min-w-[64px] text-center">
      <div className="text-[10px] tracking-wide text-muted">{window?.label ?? label}</div>
      <div className={cls("mt-1 rounded-md px-1.5 py-1 text-xs font-semibold", TONE[tone])}>
        {pct == null ? "—" : `${Math.round(pct)}%`}
      </div>
      <div className="mt-0.5 text-[10px] text-muted">
        {window && window.total > 0 ? `${window.hits}/${window.total}${window.pushes ? ` · ${window.pushes} push` : ""}` : window ? (window.available === 0 ? "0 available" : "n/a") : ""}
      </div>
    </div>
  );
}
