"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { HoneyLogo } from "./Logo";
import { AuthModal } from "./AuthModal";
import { AuthProvider, useAuth } from "./AuthProvider";
import { CollabBadge, HoneycombBackdrop } from "./HoneycombBackdrop";
import { ParlayDrawer } from "./ParlayDrawer";
import { PreviewGate } from "./PreviewGate";
import { ParlayProvider, useParlay } from "./ParlayProvider";
import { PlayerHeadshot } from "./PlayerHeadshot";
import { ResearchModules } from "./ResearchModules";
import { SearchChips } from "./SearchChips";
import { TrafficPing } from "./TrafficPing";
import { api, cls, formatWhen } from "@/lib/client";
import { noteSport } from "@/lib/traffic-client";
import type { SearchHit } from "@/lib/types";

const NAV = [
  { href: "/insights", label: "Insights" },
  { href: "/ask", label: "Ask" },
  { href: "/live", label: "Live" },
  { href: "/games", label: "Games" },
  { href: "/breakdowns", label: "Breakdowns" },
  { href: "/props", label: "Props" },
  { href: "/arbitrage", label: "Arbitrage" },
  { href: "/splits", label: "Splits" },
  { href: "/edge", label: "Edge" },
  { href: "/picks", label: "My Picks" },
  { href: "/calculators", label: "Calc" },
];

const MOBILE_NAV = [
  { href: "/insights", label: "Insights", icon: "insights" },
  { href: "/games", label: "Games", icon: "games" },
  { href: "/breakdowns", label: "Breaks", icon: "breakdowns" },
  { href: "/props", label: "Props", icon: "props" },
  { href: "/arbitrage", label: "Arb", icon: "arb" },
  { href: "/splits", label: "Splits", icon: "splits" },
  { href: "/picks", label: "Picks", icon: "picks" },
] as const;

function TabIcon({ name }: { name: (typeof MOBILE_NAV)[number]["icon"] }) {
  const common = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (name === "insights") {
    return (
      <svg {...common} aria-hidden="true">
        <path d="M4 19h16" />
        <path d="M7 16V9" />
        <path d="M12 16V5" />
        <path d="M17 16v-6" />
      </svg>
    );
  }
  if (name === "games") {
    return (
      <svg {...common} aria-hidden="true">
        <circle cx="12" cy="12" r="8" />
        <path d="M12 8v8" />
        <path d="M8 12h8" />
      </svg>
    );
  }
  if (name === "breakdowns") {
    return (
      <svg {...common} aria-hidden="true">
        <path d="M5 5h14" />
        <path d="M5 12h10" />
        <path d="M5 19h7" />
      </svg>
    );
  }
  if (name === "props") {
    return (
      <svg {...common} aria-hidden="true">
        <path d="M6 19V5" />
        <path d="M6 7h8a3 3 0 0 1 0 6H6" />
      </svg>
    );
  }
  if (name === "arb") {
    return (
      <svg {...common} aria-hidden="true">
        <path d="M7 7h7l3 5-3 5H7l-3-5 3-5z" />
        <path d="M10 12h4" />
      </svg>
    );
  }
  if (name === "splits") {
    return (
      <svg {...common} aria-hidden="true">
        <path d="M4 18V6" />
        <path d="M4 14h9" />
        <path d="M4 10h6" />
        <path d="M16 18V8" />
        <path d="M16 12h4" />
      </svg>
    );
  }
  return (
    <svg {...common} aria-hidden="true">
      <path d="M12 3l2.2 4.6L19 8.3l-3.5 3.4.8 4.8L12 14.2 7.7 16.5l.8-4.8L5 8.3l4.8-.7L12 3z" />
    </svg>
  );
}

function ShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, openAuth, logout } = useAuth();
  const { legs, setOpen: setParlayOpen } = useParlay();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [open, setOpen] = useState(false);
  const [askLeague, setAskLeague] = useState("nfl");
  const [updatedAt, setUpdatedAt] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ updatedAt: string; snapshotUpdatedAt: string | null }>("/api/freshness")
      .then((data) => setUpdatedAt(data.updatedAt || data.snapshotUpdatedAt || ""))
      .catch(() => setUpdatedAt(""));
  }, []);

  async function refreshLive() {
    setRefreshing(true);
    try {
      const data = await api<{ updatedAt: string; snapshotUpdatedAt: string | null }>("/api/freshness?refresh=1");
      setUpdatedAt(data.updatedAt || data.snapshotUpdatedAt || "");
      if (pathname.startsWith("/arbitrage")) {
        try {
          window.sessionStorage.setItem("honeyhive-arb-fresh", "1");
        } catch {
          // Reload still refreshes the page if session storage is blocked.
        }
      }
      window.location.reload();
    } catch {
      if (pathname.startsWith("/arbitrage")) {
        try {
          window.sessionStorage.setItem("honeyhive-arb-fresh", "1");
        } catch {
          // Reload still refreshes the page if session storage is blocked.
        }
      }
      window.location.reload();
    }
  }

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

  useEffect(() => {
    if (!searchOpen) return;
    searchRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    function onPointer(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [menuOpen]);

  function closeMenu() {
    setMenuOpen(false);
  }

  function openMobileSearch() {
    setMenuOpen(false);
    setSearchOpen(true);
  }

  function closeMobileSearch() {
    setSearchOpen(false);
    setOpen(false);
  }

  function goToAsk() {
    if (q.trim().length < 2) return;
    setOpen(false);
    setSearchOpen(false);
    router.push(`/ask?league=${askLeague}&q=${encodeURIComponent(q.trim())}`);
  }

  function chooseHit(href: string) {
    setOpen(false);
    setQ("");
    setSearchOpen(false);
    router.push(href);
  }

  return (
    <div className="relative min-h-screen text-text">
      <HoneycombBackdrop />
      <header className="sticky top-0 z-40 border-b border-white/5 bg-bg/90 backdrop-blur">
        <div className="md:hidden" ref={menuRef}>
          <div className="relative flex h-14 items-center justify-between px-3">
            <button
              type="button"
              aria-label="Open menu"
              aria-expanded={menuOpen}
              onClick={() => {
                setSearchOpen(false);
                setOpen(false);
                setMenuOpen((value) => !value);
              }}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-text"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M4 7h16" />
                <path d="M4 12h16" />
                <path d="M4 17h16" />
              </svg>
              {legs.length > 0 && (
                <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-bg">
                  {legs.length}
                </span>
              )}
            </button>
            <Link href="/insights" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
              <HoneyLogo compact />
            </Link>
            <button
              type="button"
              aria-label={searchOpen ? "Close search" : "Open search"}
              aria-expanded={searchOpen}
              onClick={() => (searchOpen ? closeMobileSearch() : openMobileSearch())}
              className={cls(
                "inline-flex h-10 w-10 items-center justify-center rounded-full",
                searchOpen ? "bg-gold text-bg" : "bg-surface-2 text-text",
              )}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" />
                <path d="M16 16l4 4" />
              </svg>
            </button>
          </div>
          {searchOpen && (
            <div className="relative px-3 pb-2.5">
              <div className="flex items-center gap-2">
                <input
                  ref={searchRef}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onFocus={() => visibleHits.length && setOpen(true)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    goToAsk();
                  }}
                  placeholder="Ask about a player, team, or stat…"
                  className="min-w-0 flex-1 rounded-full border border-white/10 bg-surface px-4 py-2.5 text-sm outline-none ring-gold/40 placeholder:text-muted focus:ring-2"
                />
                <button
                  type="button"
                  aria-label="Close search"
                  onClick={closeMobileSearch}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-lg leading-none text-text"
                >
                  ×
                </button>
              </div>
              <div className="mt-2">
                <SearchChips league={askLeague} onPick={closeMobileSearch} />
              </div>
              {open && visibleHits.length > 0 && (
                <div className="absolute left-3 right-3 top-full z-50 max-h-80 overflow-auto rounded-2xl border border-white/10 bg-surface shadow-xl">
                  {visibleHits.map((hit) => (
                    <button
                      key={`${hit.type}-${hit.href}-${hit.title}`}
                      type="button"
                      className="flex w-full flex-col items-start px-4 py-2.5 text-left hover:bg-surface-2"
                      onClick={() => chooseHit(hit.href)}
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {hit.type === "player" || hit.type === "prop" ? (
                          <PlayerHeadshot name={hit.title} league={hit.league} playerId={hit.type === "player" ? hit.id : undefined} headshot={hit.headshot} />
                        ) : null}
                        {hit.title}
                      </span>
                      <span className="text-xs text-muted">
                        {hit.type} · {hit.subtitle}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {menuOpen && (
            <div className="absolute inset-x-3 top-full z-50 mt-1 rounded-2xl border border-white/10 bg-surface p-3 shadow-xl">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-muted">Sports</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(["nfl", "nba", "mlb", "ncaaf"] as const).map((league) => (
                  <button
                    key={league}
                    type="button"
                    onClick={() => {
                      setAskLeague(league);
                      noteSport(league);
                      closeMenu();
                    }}
                    className={cls(
                      "rounded-full px-3 py-1.5 text-xs font-semibold uppercase",
                      askLeague === league ? "bg-gold text-bg" : "bg-surface-2 text-muted",
                    )}
                  >
                    {league}
                  </button>
                ))}
              </div>
              <div className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-muted">Sections</div>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {[
                  { href: "/ask", label: "Ask" },
                  { href: "/live", label: "Live" },
                  { href: "/breakdowns", label: "Breakdowns" },
                  { href: "/arbitrage", label: "Arbitrage" },
                  { href: "/edge", label: "Edge" },
                  { href: "/calculators", label: "Calc" },
                  { href: "/guide", label: "Guide" },
                ].map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={closeMenu}
                    className={cls(
                      "rounded-xl px-3 py-2 text-sm font-semibold",
                      active.startsWith(item.href) ? "bg-gold text-bg" : "bg-surface-2 text-text",
                    )}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-1.5">
                <Link
                  href="/account"
                  onClick={closeMenu}
                  className={cls(
                    "rounded-xl px-3 py-2 text-sm font-semibold",
                    active.startsWith("/account") ? "bg-gold text-bg" : "bg-surface-2 text-text",
                  )}
                >
                  Account
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    setParlayOpen(true);
                  }}
                  className="rounded-xl bg-gold px-3 py-2 text-left text-sm font-bold text-bg"
                >
                  Parlay{legs.length ? ` · ${legs.length}` : ""}
                </button>
              </div>
              {!user && (
                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    openAuth("login");
                  }}
                  className="mt-1.5 w-full rounded-xl bg-surface-2 px-3 py-2 text-sm font-semibold text-text"
                >
                  Sign In
                </button>
              )}
              <div className="mt-3">
                <CollabBadge />
              </div>
            </div>
          )}
        </div>
        <div className="hidden md:block">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-3 py-3 sm:flex-nowrap sm:gap-3 sm:px-6">
            <Link href="/insights" className="shrink-0">
              <HoneyLogo />
            </Link>
            <div className="relative order-3 w-full sm:order-none sm:min-w-0 sm:flex-1">
              <div className="mb-2 flex flex-wrap gap-1">
                {(["nfl", "nba", "mlb", "ncaaf"] as const).map((league) => (
                  <button
                    key={league}
                    type="button"
                    onClick={() => {
                      setAskLeague(league);
                      noteSport(league);
                    }}
                    className={cls("rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase", askLeague === league ? "bg-gold text-bg" : "bg-surface-2 text-muted")}
                  >
                    {league}
                  </button>
                ))}
              </div>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onFocus={() => visibleHits.length && setOpen(true)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || q.trim().length < 2) return;
                  setOpen(false);
                  router.push(`/ask?league=${askLeague}&q=${encodeURIComponent(q.trim())}`);
                }}
                placeholder="Ask about a player, team, or stat…"
                className="w-full rounded-full border border-white/10 bg-surface px-4 py-2.5 text-sm outline-none ring-gold/40 placeholder:text-muted focus:ring-2"
              />
              <div className="mt-2">
                <SearchChips league={askLeague} />
              </div>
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
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {hit.type === "player" || hit.type === "prop" ? (
                          <PlayerHeadshot name={hit.title} league={hit.league} playerId={hit.type === "player" ? hit.id : undefined} headshot={hit.headshot} />
                        ) : null}
                        {hit.title}
                      </span>
                      <span className="text-xs text-muted">
                        {hit.type} · {hit.subtitle}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {user ? (
              <div className="ml-auto flex shrink-0 items-center gap-1 sm:ml-0">
                <Link href="/account" className="rounded-full bg-gold px-3 py-2 text-xs font-bold text-bg">
                  {user.displayName.split(" ")[0]}
                </Link>
                <button type="button" onClick={logout} className="hidden rounded-full bg-surface-2 px-3 py-2 text-xs font-semibold text-text sm:inline">
                  Log Out
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => openAuth("login")} className="ml-auto shrink-0 rounded-full bg-gold px-3 py-2 text-xs font-bold text-bg sm:ml-0">
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>
      <div className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-3 py-2 sm:px-6">
        <p className="text-xs text-muted">
          Updated {updatedAt ? formatWhen(updatedAt) : "just now"}
        </p>
        <button
          type="button"
          onClick={refreshLive}
          disabled={refreshing}
          className="rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-bg disabled:opacity-60"
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <div className="relative z-10 mx-auto grid w-full max-w-[1440px] gap-5 px-3 py-4 pb-44 sm:px-6 md:grid-cols-[168px_minmax(0,1fr)_280px] md:pb-10">
        <aside className="hidden md:block">
          <nav className="sticky top-28 space-y-1">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cls("block rounded-xl px-3 py-2 text-sm", active.startsWith(item.href) ? "bg-gold text-bg" : "text-muted hover:bg-surface hover:text-text")}
              >
                {item.label}
              </Link>
            ))}
            <Link href="/guide" className={cls("block rounded-xl px-3 py-2 text-sm", active.startsWith("/guide") ? "bg-gold text-bg" : "text-muted hover:bg-surface hover:text-text")}>
              Terms Guide
            </Link>
            <div className="px-1 pt-2">
              <ParlayNavButton />
            </div>
            <div className="px-1 pt-2">
              <CollabBadge />
            </div>
          </nav>
        </aside>
        <main className="min-w-0 overflow-x-hidden">{children}</main>
        <aside className="hidden md:block">
          <div className="sticky top-28 max-h-[calc(100vh-8rem)] overflow-auto pr-1">
            <ResearchModules league={askLeague} compact />
          </div>
        </aside>
      </div>
      <footer className="relative z-10 mx-auto max-w-7xl px-3 pb-40 text-xs text-muted sm:px-6 md:pb-8">
        <div className="rounded-2xl border border-white/5 bg-bg/85 p-3 backdrop-blur">
          <div className="mb-2">
            <CollabBadge />
          </div>
          For research and entertainment only. Not betting advice. 21+. HoneyHive does not offer wagering, deposits, or sportsbook checkout.
          LIVE means a live public source. MODEL means HoneyHive math. USER means you entered it. Hit rates and public splits describe history and market behavior, not guarantees.{" "}
          <Link href="/guide" className="text-gold">
            Open the Terms Guide
          </Link>
          .
        </div>
      </footer>
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/15 bg-[#14161b]/98 backdrop-blur md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="grid grid-cols-7">
          {MOBILE_NAV.map((item) => {
            const isActive = active === item.href || active.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex min-h-16 flex-col items-center justify-center gap-1 px-0.5 py-2"
                style={{ minHeight: 64 }}
                onClick={closeMenu}
              >
                <span
                  className={cls(
                    "flex h-8 w-full max-w-[4.5rem] items-center justify-center rounded-full",
                    isActive ? "bg-gold text-bg" : "text-[#F4F1EA]",
                  )}
                >
                  <TabIcon name={item.icon} />
                </span>
                <span
                  className="whitespace-nowrap text-[10px] font-bold leading-none"
                  style={{ color: isActive ? "#F5B301" : "#F4F1EA" }}
                >
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
      <Suspense fallback={null}>
        <TrafficPing />
      </Suspense>
      <ParlayDrawer />
      <AuthModal />
      <PreviewGate />
    </div>
  );
}

function ParlayNavButton() {
  const { legs, setOpen } = useParlay();
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="shrink-0 rounded-full bg-gold px-3 py-1 text-xs font-bold text-bg md:px-3 md:py-1.5 md:text-sm"
    >
      Parlay{legs.length ? ` · ${legs.length}` : ""}
    </button>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <ParlayProvider>
        <ShellInner>{children}</ShellInner>
      </ParlayProvider>
    </AuthProvider>
  );
}
