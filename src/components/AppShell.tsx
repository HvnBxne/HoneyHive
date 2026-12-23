"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
import { parseLeague, SPORT_MENU_ORDER, SPORT_PAGES, sportPageHref } from "@/lib/leagues";
import { noteSport } from "@/lib/traffic-client";
import type { LeagueId, SearchHit } from "@/lib/types";

const ALL_SPORTS_NAV = [
  { href: "/top-picks", label: "Top Picks" },
  { href: "/arbitrage", label: "Arbitrage" },
  { href: "/peoples-picks", label: "People's Picks" },
  { href: "/picks", label: "My Picks" },
  { href: "/guide", label: "Terms Guide" },
];

function navActive(pathname: string, href: string) {
  if (href === "/breakdowns") return pathname.startsWith("/breakdowns") || pathname.startsWith("/games/");
  if (href === "/top-picks") return pathname === "/top-picks" || pathname.startsWith("/insights") || pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function sportPageActive(pathname: string, path: string) {
  if (path === "/breakdowns") return pathname.startsWith("/breakdowns") || pathname.startsWith("/games/");
  if (path === "/teams") return pathname === "/teams" || pathname.startsWith("/teams/");
  return pathname === path || pathname.startsWith(`${path}/`);
}

const MOBILE_TOP = "max(calc(env(safe-area-inset-top, 0px) + 14px), 54px)";
const MOBILE_GLASS =
  "inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-[#14161b]/80 text-text shadow-lg backdrop-blur-md";

function ShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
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
  const [openSport, setOpenSport] = useState<LeagueId | "none" | null>(null);
  const [sportMenuKey, setSportMenuKey] = useState("");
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
  const pathLeague = pathname.startsWith("/teams/") ? pathname.split("/")[2] : null;
  const activeLeague = parseLeague(searchParams.get("league") || pathLeague, "nfl");
  const onSportPage = SPORT_PAGES.some((page) => sportPageActive(pathname, page.path));
  const nextSportMenuKey = onSportPage ? `${pathname}:${activeLeague}` : "";
  if (nextSportMenuKey !== sportMenuKey) {
    setSportMenuKey(nextSportMenuKey);
    setOpenSport(null);
  }
  const expandedSport = openSport === "none" ? null : (openSport ?? (onSportPage ? activeLeague : null));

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

  function toggleSport(league: LeagueId) {
    setOpenSport(expandedSport === league ? "none" : league);
    setAskLeague(league);
    noteSport(league);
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
    const query = q.trim();
    setOpen(false);
    setSearchOpen(false);
    router.push(query ? `/ask?league=${askLeague}&q=${encodeURIComponent(query)}` : `/ask?league=${askLeague}`);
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
      <div className="md:hidden" ref={menuRef}>
        <button
          type="button"
          aria-label="Open menu"
          aria-expanded={menuOpen}
          onClick={() => {
            setSearchOpen(false);
            setOpen(false);
            setMenuOpen((value) => {
              const next = !value;
              if (next) setOpenSport(null);
              return next;
            });
          }}
          className={`fixed left-3 z-50 ${MOBILE_GLASS}`}
          style={{ top: MOBILE_TOP }}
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
        <button
          type="button"
          aria-label={searchOpen ? "Close Ask and search" : "Open Ask and search"}
          aria-expanded={searchOpen}
          onClick={() => (searchOpen ? closeMobileSearch() : openMobileSearch())}
          className={cls("fixed right-3 z-50", searchOpen ? "inline-flex h-10 w-10 items-center justify-center rounded-full bg-gold text-bg shadow-lg" : MOBILE_GLASS)}
          style={{ top: MOBILE_TOP }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4 4" />
          </svg>
        </button>
        {searchOpen && (
          <div className="fixed inset-x-3 z-50" style={{ top: `calc(${MOBILE_TOP} + 48px)` }}>
            <div className="relative rounded-2xl border border-white/10 bg-[#14161b]/92 p-2 shadow-xl backdrop-blur-md">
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
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={goToAsk}
                  className="rounded-full bg-gold px-3 py-1.5 text-xs font-semibold text-bg"
                >
                  Open Ask
                </button>
                <SearchChips league={askLeague} onPick={closeMobileSearch} />
              </div>
              {open && visibleHits.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-80 overflow-auto rounded-2xl border border-white/10 bg-surface shadow-xl">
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
                        {hitTypeLabel(hit.type)} · {hit.subtitle}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        {menuOpen && (
          <div className="fixed inset-x-3 z-50 max-h-[70vh] overflow-auto rounded-2xl border border-white/10 bg-[#14161b]/95 p-3 shadow-xl backdrop-blur-md" style={{ top: `calc(${MOBILE_TOP} + 48px)` }}>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-muted">All Sports</div>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {ALL_SPORTS_NAV.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={closeMenu}
                    className={cls(
                      "flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold leading-snug",
                      navActive(active, item.href) ? "bg-gold text-bg" : "bg-surface-2 text-text",
                    )}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
              <div className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-muted">Sports</div>
              <div className="mt-2 space-y-1.5">
                {SPORT_MENU_ORDER.map((league) => {
                  const expanded = expandedSport === league;
                  return (
                    <div key={league} className="rounded-xl bg-surface-2">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => toggleSport(league)}
                        className={cls(
                          "flex min-h-11 w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-semibold uppercase",
                          onSportPage && activeLeague === league ? "bg-gold text-bg" : "text-text",
                        )}
                      >
                        {league}
                        <span aria-hidden className={`text-xs ${expanded ? "rotate-180" : ""}`}>
                          ▾
                        </span>
                      </button>
                      {expanded ? (
                        <div className="mt-2 grid gap-2 px-2 pb-2">
                          {SPORT_PAGES.map((page) => (
                            <Link
                              key={`${league}-${page.path}`}
                              href={sportPageHref(page.path, league)}
                              onClick={() => {
                                noteSport(league);
                                closeMenu();
                              }}
                              className={cls(
                                "rounded-lg px-3 py-2 text-sm font-semibold",
                                onSportPage && activeLeague === league && sportPageActive(active, page.path)
                                  ? "bg-gold text-bg"
                                  : "bg-surface text-text",
                              )}
                            >
                              {page.label}
                            </Link>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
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
      <header className="relative z-30 md:sticky md:top-0 md:z-40 md:border-b md:border-white/5 md:bg-bg/90 md:backdrop-blur">
        <div className="md:hidden" style={{ paddingTop: MOBILE_TOP }}>
          <div className="flex h-14 items-center justify-center">
            <Link href="/top-picks">
              <HoneyLogo compact />
            </Link>
          </div>
          {searchOpen ? <div className="h-28" aria-hidden="true" /> : null}
        </div>
        <div className="hidden md:block">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-3 py-3 sm:flex-nowrap sm:gap-3 sm:px-6">
            <Link href="/top-picks" className="shrink-0">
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
                  if (event.key !== "Enter") return;
                  setOpen(false);
                  const query = q.trim();
                  router.push(query ? `/ask?league=${askLeague}&q=${encodeURIComponent(query)}` : `/ask?league=${askLeague}`);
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
                        {hitTypeLabel(hit.type)} · {hit.subtitle}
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
      <div className="relative z-10 mx-auto grid w-full max-w-[1440px] gap-5 px-3 py-4 pb-[calc(env(safe-area-inset-bottom)+5.5rem)] sm:px-6 md:grid-cols-[188px_minmax(0,1fr)_280px] md:pb-10">
        <aside className="hidden md:block">
          <nav className="sticky top-28 space-y-1">
            <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">All Sports</div>
            {ALL_SPORTS_NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cls("block rounded-xl px-3 py-2 text-sm leading-snug", navActive(active, item.href) ? "bg-gold text-bg" : "text-muted hover:bg-surface hover:text-text")}
              >
                {item.label}
              </Link>
            ))}
            <div className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wide text-muted">Sports</div>
            {SPORT_MENU_ORDER.map((league) => {
              const expanded = expandedSport === league;
              return (
                <div key={league}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => toggleSport(league)}
                    className={cls(
                      "flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-semibold uppercase",
                      onSportPage && activeLeague === league ? "bg-gold text-bg" : "text-muted hover:bg-surface hover:text-text",
                    )}
                  >
                    {league}
                    <span aria-hidden className={`text-xs ${expanded ? "rotate-180" : ""}`}>
                      ▾
                    </span>
                  </button>
                  {expanded ? (
                    <div className="mb-1 ml-2 mt-2 space-y-2 border-l border-white/10 pl-2">
                      {SPORT_PAGES.map((page) => (
                        <Link
                          key={`${league}-${page.path}`}
                          href={sportPageHref(page.path, league)}
                          onClick={() => noteSport(league)}
                          className={cls(
                            "block rounded-lg px-2 py-1.5 text-sm leading-snug",
                            onSportPage && activeLeague === league && sportPageActive(active, page.path)
                              ? "bg-gold text-bg"
                              : "text-muted hover:bg-surface hover:text-text",
                          )}
                        >
                          {page.label}
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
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
      <footer className="relative z-10 mx-auto max-w-7xl px-3 pb-[calc(env(safe-area-inset-bottom)+2rem)] text-xs text-muted sm:px-6 md:pb-8">
        <div className="rounded-2xl border border-white/5 bg-bg/85 p-3 backdrop-blur">
          <div className="mb-2">
            <CollabBadge />
          </div>
          For research and entertainment only. Not betting advice. 21+. HoneyHive does not offer wagering, deposits, or sportsbook checkout.
          Live means a public source. Model means HoneyHive math. You means a pick you entered. Hit rates and public splits describe history and market behavior, not guarantees.{" "}
          <Link href="/guide" className="text-gold">
            Open the Terms Guide
          </Link>
          .
        </div>
      </footer>
      <Suspense fallback={null}>
        <TrafficPing />
      </Suspense>
      <ParlayDrawer />
      <AuthModal />
      <PreviewGate />
    </div>
  );
}

function hitTypeLabel(type: string) {
  if (type === "player") return "Player";
  if (type === "prop") return "Prop";
  if (type === "game") return "Game";
  if (type === "team") return "Team";
  return type;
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
        <Suspense fallback={null}>
          <ShellInner>{children}</ShellInner>
        </Suspense>
      </ParlayProvider>
    </AuthProvider>
  );
}
