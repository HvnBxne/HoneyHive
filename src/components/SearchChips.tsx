"use client";

import Link from "next/link";
import { searchChips } from "@/lib/search-chips";

export function SearchChips({
  league,
  onPick,
}: {
  league: string;
  onPick?: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {searchChips(league).map((chip) => (
        <Link
          key={chip.q}
          href={`/ask?league=${encodeURIComponent(league)}&q=${encodeURIComponent(chip.q)}`}
          onClick={onPick}
          className="rounded-full border border-white/10 bg-surface px-3 py-1.5 text-xs font-semibold text-honey"
        >
          {chip.label}
        </Link>
      ))}
    </div>
  );
}
