"use client";

import { useMemo, useState } from "react";
import { formatOdds } from "@/lib/http";
import { formatParlaySlip, parlayPickPayload, saveSlipToPicks, sportsbookLinks } from "@/lib/parlay";
import { createLocalPick } from "@/lib/user-store";
import { useParlay } from "./ParlayProvider";

export function ParlayDrawer() {
  const { legs, open, setOpen, remove, clear, combined } = useParlay();
  const [stake, setStake] = useState(10);
  const [toast, setToast] = useState("");
  const books = useMemo(() => sportsbookLinks(legs), [legs]);
  const estimatedReturn = combined.decimal != null ? stake * combined.decimal : null;

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2800);
  }

  async function copySlip(showCopiedToast = true) {
    const text = formatParlaySlip(legs, stake);
    try {
      await navigator.clipboard.writeText(text);
      if (showCopiedToast) showToast("Copied!");
    } catch {
      if (showCopiedToast) showToast("Could not copy the slip.");
    }
    return text;
  }

  async function openBook(name: string, href: string) {
    if (!legs.length) return;
    saveSlipToPicks(legs, name, stake);
    await copySlip(false);
    showToast(`Saved to My Picks & copied — opening ${name}...`);
    window.open(href, "_blank", "noopener,noreferrer");
  }

  function savePick() {
    if (!legs.length) return;
    createLocalPick(parlayPickPayload(legs, stake));
    showToast("Parlay saved to My Picks");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-24 right-3 z-40 rounded-full bg-gold px-3 py-2 text-xs font-bold text-bg shadow-lg md:bottom-6 md:right-6"
      >
        {legs.length
          ? `Parlay · ${legs.length} leg${legs.length === 1 ? "" : "s"}${combined.american != null ? ` (${formatOdds(combined.american)})` : ""}`
          : "Parlay"}
      </button>
      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-3 md:items-center">
          <div className="max-h-[88vh] w-full max-w-lg overflow-auto rounded-3xl border border-white/10 bg-surface p-4 shadow-2xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">Parlay Builder</h2>
                <p className="mt-1 text-xs text-muted">Research slip only. HoneyHive does not place wagers.</p>
              </div>
              <button type="button" className="text-sm text-muted" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
            {!legs.length && <p className="rounded-2xl bg-surface-2 p-3 text-sm text-muted">Tap + Parlay on a game, prop, or edge to start a slip.</p>}
            <div className="space-y-2">
              {legs.map((leg) => (
                <div key={leg.id} className="flex items-start justify-between gap-2 rounded-2xl bg-surface-2 p-3">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gold">{leg.league}</div>
                    <div className="text-sm font-semibold">{leg.selection}</div>
                    <div className="text-xs text-muted">
                      {leg.title} · {leg.matchup} · {formatOdds(leg.odds)}
                    </div>
                  </div>
                  <button type="button" className="text-sm text-muted" onClick={() => remove(leg.id)} aria-label={`Remove ${leg.selection}`}>
                    ×
                  </button>
                </div>
              ))}
            </div>
            {!!legs.length && (
              <button type="button" onClick={clear} className="mt-2 text-xs font-semibold text-gold">
                Clear All
              </button>
            )}
            <div className="mt-4 grid gap-2 rounded-2xl bg-surface-2 p-3 text-sm">
              <div>Combined Parlay Odds: {combined.american != null ? `${formatOdds(combined.american)} · ${combined.decimal?.toFixed(2)} decimal` : "Add priced legs"}</div>
              <div>Implied Win Chance: {combined.implied != null ? `${(combined.implied * 100).toFixed(1)}%` : "—"}</div>
              <label className="text-xs text-muted">
                Sample Amount
                <input
                  type="number"
                  min={1}
                  value={stake}
                  onChange={(e) => setStake(Math.max(1, Number(e.target.value) || 10))}
                  className="mt-1 w-full rounded-xl bg-surface px-3 py-2 text-sm text-text"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                {[10, 25, 50, 100].map((amount) => (
                  <button
                    key={amount}
                    type="button"
                    onClick={() => setStake(amount)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${stake === amount ? "bg-gold text-bg" : "bg-surface text-text"}`}
                  >
                    ${amount}
                  </button>
                ))}
              </div>
              <div>Estimated Return: {estimatedReturn != null ? `$${estimatedReturn.toFixed(2)}` : "—"}</div>
              <div>Estimated Profit: {estimatedReturn != null ? `$${(estimatedReturn - stake).toFixed(2)}` : "—"}</div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={savePick} disabled={!legs.length} className="rounded-full bg-gold px-3 py-2 text-xs font-bold text-bg disabled:opacity-50">
                Save Parlay to My Picks
              </button>
              <button type="button" onClick={() => copySlip()} disabled={!legs.length} className="rounded-full bg-surface-2 px-3 py-2 text-xs font-semibold disabled:opacity-50">
                Copy Parlay Slip
              </button>
            </div>
            <div className="mt-4">
              <h3 className="text-sm font-semibold">Open in Sportsbook</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {books.map((book) => (
                  <button
                    key={book.id}
                    type="button"
                    disabled={!legs.length}
                    onClick={() => openBook(book.name, book.href)}
                    className="rounded-full border border-gold/30 bg-gold/10 px-3 py-1.5 text-xs font-semibold text-honey disabled:opacity-50"
                  >
                    {book.name}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] leading-4 text-muted">
                Your picks are copied automatically when you tap a sportsbook (sportsbooks only allow private partners to auto-fill betslips).
              </p>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div className="fixed bottom-40 left-1/2 z-[90] -translate-x-1/2 rounded-full bg-gold px-4 py-2 text-xs font-bold text-bg md:bottom-20">
          {toast}
        </div>
      )}
    </>
  );
}
