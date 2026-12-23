"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { api } from "@/lib/client";
import { formatOdds } from "@/lib/http";
import { formatParlaySlip, parlayPickPayload, saveSlipToPicks, sportsbookLinks } from "@/lib/parlay";
import { parlayLinkMatchesBook } from "@/lib/sportsbooks";
import { usePreferredBook } from "@/lib/use-preferred-book";
import { createLocalPick } from "@/lib/user-store";
import { useAuth } from "./AuthProvider";
import { PlayerHeadshot } from "./PlayerHeadshot";
import { useParlay } from "./ParlayProvider";

export function ParlayDrawer() {
  const { legs, open, setOpen, remove, clear, combined } = useParlay();
  const { user, cloudEnabled, openAuth } = useAuth();
  const stake = 10;
  const [toast, setToast] = useState("");
  const [note, setNote] = useState("");
  const [sharing, setSharing] = useState(false);
  const [sharedHref, setSharedHref] = useState("");
  const preferredBook = usePreferredBook();
  const books = useMemo(() => {
    const list = sportsbookLinks(legs);
    if (preferredBook === "all") return list;
    return [...list].sort((a, b) => {
      const aHit = parlayLinkMatchesBook(a.id, a.name, preferredBook) ? 0 : 1;
      const bHit = parlayLinkMatchesBook(b.id, b.name, preferredBook) ? 0 : 1;
      return aHit - bHit;
    });
  }, [legs, preferredBook]);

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

  async function sharePick() {
    if (!legs.length) return;
    if (!user) {
      openAuth("login");
      return;
    }
    setSharing(true);
    setSharedHref("");
    try {
      await api("/api/peoples-picks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legs,
          note,
          combinedOdds: combined.american,
          ...(cloudEnabled ? {} : { displayName: user.displayName, username: user.username }),
        }),
      });
      setNote("");
      setSharedHref("/peoples-picks");
      showToast("Shared to People's Picks");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not share that parlay.");
    } finally {
      setSharing(false);
    }
  }

  return (
    <>
      {legs.length > 0 && !open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Open parlay slip, ${legs.length} ${legs.length === 1 ? "leg" : "legs"}, ${formatOdds(combined.american)}`}
          className="parlay-bubble fixed bottom-[calc(env(safe-area-inset-bottom)+16px)] right-4 z-50 flex items-center gap-2 rounded-full border border-gold/50 bg-surface/95 px-3 py-2 text-left shadow-[0_0_18px_rgba(245,179,1,0.28)] backdrop-blur md:bottom-6 md:right-6"
        >
          <span className="flex items-center gap-1.5">
            <span className="text-sm font-semibold tracking-tight text-text">Parlay</span>
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-gold px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-bg">
              {legs.length}
            </span>
          </span>
          <span className="text-xs font-semibold tabular-nums text-honey">{formatOdds(combined.american)}</span>
        </button>
      ) : null}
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
            {!legs.length && <p className="rounded-2xl bg-surface-2 p-3 text-sm text-muted">Tap a labeled pick button on a game, prop, edge, or Live Pick to start a slip.</p>}
            <div className="space-y-2">
              {legs.map((leg) => (
                <div key={leg.id} className="flex items-start justify-between gap-2 rounded-2xl bg-surface-2 p-3">
                  <div className="flex min-w-0 items-start gap-2">
                    {leg.playerName ? (
                      <PlayerHeadshot name={leg.playerName} league={leg.league} playerId={leg.playerId} headshot={leg.headshot} />
                    ) : null}
                    <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gold">
                      {leg.league}
                      {leg.live ? " · Live Pick" : ""}
                    </div>
                    <div className="text-sm font-semibold">{leg.selection}</div>
                    <div className="text-xs text-muted">
                      {leg.title} · {leg.matchup} · {formatOdds(leg.odds)}
                    </div>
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
              <div>Combined Parlay Odds: {combined.american != null ? `${formatOdds(combined.american)} · ${combined.decimal?.toFixed(2)} decimal` : "Add priced picks"}</div>
              <div>Implied Win Chance: {combined.implied != null ? `${(combined.implied * 100).toFixed(1)}%` : "—"}</div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={savePick} disabled={!legs.length} className="rounded-full bg-gold px-3 py-2 text-xs font-bold text-bg disabled:opacity-50">
                Save Parlay to My Picks
              </button>
              <button type="button" onClick={() => copySlip()} disabled={!legs.length} className="rounded-full bg-surface-2 px-3 py-2 text-xs font-semibold disabled:opacity-50">
                Copy Parlay Slip
              </button>
            </div>
            <div className="mt-3 rounded-2xl bg-surface-2 p-3">
              <label className="text-xs font-semibold text-muted" htmlFor="peoples-pick-note">
                Optional note
              </label>
              <input
                id="peoples-pick-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={180}
                placeholder="Add a short note"
                className="mt-1 w-full rounded-full border border-white/10 bg-surface px-3 py-2 text-sm outline-none ring-gold/40 placeholder:text-muted focus:ring-2"
              />
              <button
                type="button"
                onClick={sharePick}
                disabled={!legs.length || sharing}
                className="mt-2 w-full rounded-full bg-gold px-3 py-2 text-xs font-bold text-bg disabled:opacity-50"
              >
                {sharing ? "Sharing…" : "Share to People's Picks"}
              </button>
              {sharedHref ? (
                <Link href={sharedHref} onClick={() => setOpen(false)} className="mt-2 inline-block text-xs font-semibold text-gold">
                  View it on People&apos;s Picks
                </Link>
              ) : null}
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
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                      parlayLinkMatchesBook(book.id, book.name, preferredBook)
                        ? "border-gold bg-gold text-bg"
                        : "border-gold/30 bg-gold/10 text-honey"
                    }`}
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
        <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+72px)] left-1/2 z-[90] -translate-x-1/2 rounded-full bg-gold px-4 py-2 text-xs font-bold text-bg md:bottom-20">
          {toast}
        </div>
      )}
    </>
  );
}
