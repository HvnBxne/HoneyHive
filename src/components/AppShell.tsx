"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { HoneyLogo } from "./Logo";
import { api, cls } from "@/lib/client";
import type { SearchHit } from "@/lib/types";

const NAV = [
  { href: "/insights", label: "Insights" },
  { href: "/games", label: "Games" },
  { href: "/props", label: "Props" },
  { href: "/splits", label: "Splits" },
  { href: "/edge", label: "Edge" },
  { href: "/picks", label: "My Picks" },
  { href: "/calculators", label: "Calc" },
];

const MOBILE_NAV = [
  { href: "/insights", label: "Insights" },
  { href: "/games", label: "Games" },
  { href: "/props", label: "Props" },
  { href: "/splits", label: "Splits" },
  { href: "/picks", label: "Picks" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => {
      api<{ hits: SearchHit[] }>(`/api/search?q=${encodeURIComponent(q.trim())}`)
        .then((data) => {
          setHits(data.hits);
          setOpen(true);
        })
        .catch(() => setHits([]));
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const visibleHits = q.trim().length < 2 ? [] : hits;

  const active = useMemo(() => pathname, [pathname]);

  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="sticky top-0 z-40 border-b border-white/5 bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-3 py-3 sm:px-6">
          <Link href="/insights" className="shrink-0">
            <HoneyLogo />
          </Link>
          <div className="relative min-w-0 flex-1">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onFocus={() => visibleHits.length && setOpen(true)}
              placeholder="Search games, teams, players, SEA vs PHI, Bowl…"
              className="w-full rounded-full border border-white/10 bg-surface px-4 py-2.5 text-sm outline-none ring-gold/40 placeholder:text-muted focus:ring-2"
            />
            {open && visibleHits.length > 0 && (
              <div className="absolute left-0 right-0 top-12 z-50 max-h-80 overflow-auto rounded-2xl border border-white/10 bg-surface shadow-xl">
                {visibleHits.map((hit) => (
                  <button
                    key={`${hit.type}-${hit.href}-${hit.title}`}
                    type="button"
                    className="flex w-full flex-col items-start px-4 py-2.5 text-left hover:bg-surface-2"
                    onClick={() => {
                      setOpen(false);
                      setQ("");
                      router.push(hit.href);
                    }}
                  >
                    <span className="text-sm font-medium">{hit.title}</span>
                    <span className="text-xs text-muted">
                      {hit.type} · {hit.subtitle}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="mx-auto flex max-w-7xl gap-2 px-3 pb-2 md:hidden">
          <Link href="/edge" className={cls("rounded-full px-3 py-1 text-xs font-semibold", active.startsWith("/edge") ? "bg-gold text-bg" : "bg-surface-2 text-muted")}>
            Edge
          </Link>
          <Link href="/calculators" className={cls("rounded-full px-3 py-1 text-xs font-semibold", active.startsWith("/calculators") ? "bg-gold text-bg" : "bg-surface-2 text-muted")}>
            Calc
          </Link>
        </div>
        <nav className="mx-auto hidden max-w-7xl gap-1 px-6 pb-3 md:flex">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cls(
                "rounded-full px-3 py-1.5 text-sm font-medium",
                active.startsWith(item.href) ? "bg-gold text-bg" : "text-muted hover:text-text",
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-7xl px-3 py-4 pb-24 sm:px-6 md:pb-10">{children}</main>
      <footer className="mx-auto max-w-7xl px-3 pb-24 text-xs text-muted sm:px-6 md:pb-8">
        For research and entertainment only. Not betting advice. 21+. HoneyHive does not offer wagering, deposits, or sportsbook checkout.
        Data tagged LIVE, MODEL, or USER. Hit rates and splits describe history and market behavior, not guarantees.
      </footer>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-surface/95 backdrop-blur md:hidden">
        <div className="grid grid-cols-5">
          {MOBILE_NAV.map((item) => {
            const isActive = active === item.href || active.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cls(
                  "border-t-2 px-1 py-3 text-center text-[11px] font-semibold",
                  isActive ? "border-gold" : "border-transparent",
                )}
                style={{ color: isActive ? "#F5B301" : "#A7A39A" }}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
