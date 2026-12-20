"use client";

import { PREFERRED_BOOKS, savePreferredBook, type PreferredBookId } from "@/lib/sportsbooks";
import { usePreferredBook } from "@/lib/use-preferred-book";

export function SportsbookFilter({ compact = false }: { compact?: boolean }) {
  const book = usePreferredBook();
  return (
    <label className={`inline-flex min-w-0 items-center gap-2 ${compact ? "text-xs" : "text-sm"}`}>
      <span className="shrink-0 font-semibold text-muted">Sportsbook</span>
      <select
        value={book}
        onChange={(event) => savePreferredBook(event.target.value as PreferredBookId)}
        className="max-w-full rounded-full border border-white/10 bg-surface px-3 py-1.5 text-sm text-text outline-none"
        aria-label="Preferred sportsbook"
      >
        {PREFERRED_BOOKS.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function MissingBookNote({
  bookName,
  noun,
  onShowAll,
}: {
  bookName: string;
  noun: string;
  onShowAll: () => void;
}) {
  return (
    <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
      <p>
        No {noun} in the current public feed have a real {bookName} line. HoneyHive does not invent odds for a sportsbook that is not listing the market.
      </p>
      <button type="button" onClick={onShowAll} className="mt-3 rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-bg">
        Show All Sportsbooks
      </button>
    </div>
  );
}
