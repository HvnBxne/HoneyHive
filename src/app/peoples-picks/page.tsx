"use client";

import Link from "next/link";
import { useState } from "react";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { useParlay } from "@/components/ParlayProvider";
import { api, formatWhen } from "@/lib/client";
import { formatOdds } from "@/lib/http";
import type { PeoplesPickPost } from "@/lib/peoples-picks";
import { formatBookName } from "@/lib/sportsbooks";
import { useLoad } from "@/lib/use-load";

function relativeWhen(iso: string) {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return formatWhen(iso);
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return formatWhen(iso);
}

export default function PeoplesPicksPage() {
  const { legs, addLegs } = useParlay();
  const [tailed, setTailed] = useState<Record<string, boolean>>({});
  const feed = useLoad("peoples-picks", () => api<{ posts: PeoplesPickPost[] }>("/api/peoples-picks"));
  const posts = feed.data?.posts ?? [];

  function tail(post: PeoplesPickPost) {
    addLegs(post.legs);
    setTailed((prev) => ({ ...prev, [post.id]: true }));
    window.setTimeout(() => {
      setTailed((prev) => ({ ...prev, [post.id]: false }));
    }, 1800);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">People&apos;s Picks</h1>
        <p className="mt-1 text-sm text-muted">Shared parlays from HoneyHive accounts. Tail a slip to add its legs to your parlay.</p>
      </div>
      {feed.loading ? <div className="text-sm text-muted">Loading shared parlays…</div> : null}
      {feed.error ? <div className="rounded-xl bg-surface p-3 text-sm text-muted">{feed.error}</div> : null}
      {!feed.loading && !posts.length ? (
        <div className="rounded-2xl border border-white/5 bg-surface p-4 text-sm text-muted">
          No shared parlays yet. Build a slip and use Share to People&apos;s Picks.
        </div>
      ) : null}
      <div className="grid gap-3">
        {posts.map((post) => {
          const already = post.legs.every((leg) => legs.some((item) => item.id === leg.id));
          return (
            <article key={post.id} className="rounded-2xl border border-white/5 bg-surface p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-text">{post.displayName}</div>
                  <div className="text-xs text-muted">
                    {relativeWhen(post.createdAt)} · {formatWhen(post.createdAt)}
                  </div>
                </div>
                <span className="rounded-full bg-gold/15 px-2.5 py-1 text-xs font-bold tabular-nums text-gold">
                  {post.combinedOdds != null ? formatOdds(post.combinedOdds) : "Odds pending"}
                </span>
              </div>
              {post.note ? <p className="mt-2 text-sm leading-5 text-text">{post.note}</p> : null}
              <div className="mt-3 space-y-2">
                {post.legs.map((leg) => (
                  <div key={leg.id} className="flex items-start gap-2 rounded-xl bg-surface-2 p-2.5">
                    {leg.playerName ? <PlayerHeadshot name={leg.playerName} league={leg.league} playerId={leg.playerId} headshot={leg.headshot} /> : null}
                    <div className="min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-gold">{leg.league}</div>
                      <div className="text-sm font-semibold">{leg.playerName || leg.selection}</div>
                      <div className="text-xs text-muted">
                        {leg.selection}
                        {leg.line != null ? ` ${leg.line}` : ""} · {formatOdds(leg.odds)}
                        {leg.book ? ` · ${formatBookName(leg.book)}` : ""}
                      </div>
                      <div className="text-xs text-muted">{leg.matchup}</div>
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => tail(post)}
                className="mt-3 rounded-full bg-gold px-3 py-2 text-xs font-bold text-bg"
              >
                {tailed[post.id] ? "Tailed ✓" : already ? "Tail again" : "Tail"}
              </button>
            </article>
          );
        })}
      </div>
      <p className="text-xs text-muted">
        Research only. <Link href="/picks" className="text-gold">My Picks</Link> stays separate from this community feed.
      </p>
    </div>
  );
}
