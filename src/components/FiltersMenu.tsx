"use client";

import { useEffect, useId, useRef, useState } from "react";

export type FilterOption = { id: string; label: string };

export type FilterSection = {
  id: string;
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (id: string) => void;
};

export const LEAGUE_OPTIONS: FilterOption[] = [
  { id: "ncaaf", label: "NCAAF" },
  { id: "nba", label: "NBA" },
  { id: "mlb", label: "MLB" },
  { id: "nfl", label: "NFL" },
];

export function FiltersMenu({
  summary,
  activeCount,
  sections,
  search,
  onReset,
}: {
  summary: string;
  activeCount: number;
  sections: FilterSection[];
  search?: { value: string; onChange: (value: string) => void; placeholder: string };
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointer = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current && !rootRef.current.contains(target)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("touchstart", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("touchstart", onPointer);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2 rounded-2xl border border-white/10 bg-surface px-3 py-2.5 text-left"
      >
        <span className="min-w-0 flex-1 break-words text-xs font-semibold leading-4 text-text">{summary}</span>
        {activeCount > 0 ? (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1.5 text-[11px] font-bold text-bg">
            {activeCount}
          </span>
        ) : null}
        <span aria-hidden className={`text-gold transition ${open ? "rotate-180" : ""}`}>
          ▾
        </span>
      </button>
      {open ? (
        <div
          id={panelId}
          className="mt-2 max-h-[70vh] space-y-2 overflow-y-auto rounded-2xl border border-gold/30 bg-surface p-3 shadow-lg"
        >
          {sections.map((section) => (
            <div key={section.id}>
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{section.label}</div>
              {section.id === "sportsbook" ? (
                <select
                  value={section.value}
                  onChange={(event) => section.onChange(event.target.value)}
                  className="w-full rounded-full border border-white/10 bg-surface-2 px-3 py-2 text-sm text-text outline-none"
                  aria-label="Preferred sportsbook"
                >
                  {section.options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {section.options.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => section.onChange(option.id)}
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        section.value === option.id ? "bg-gold text-bg" : "bg-surface-2 text-muted"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {search ? (
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Search</div>
              <input
                value={search.value}
                onChange={(event) => search.onChange(event.target.value)}
                placeholder={search.placeholder}
                className="w-full rounded-full border border-white/10 bg-surface-2 px-4 py-2 text-sm outline-none"
              />
            </div>
          ) : null}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onReset();
              }}
              className="rounded-full bg-surface-2 px-4 py-2 text-xs font-semibold text-muted"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-full bg-gold px-4 py-2 text-xs font-bold text-bg"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
