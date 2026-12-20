"use client";

import { useEffect, useMemo, useState } from "react";
import { ProvenanceBadge } from "@/components/Badges";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { TermLabel } from "@/components/InfoTip";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { MissingBookNote } from "@/components/SportsbookFilter";
import { useAuth } from "@/components/AuthProvider";
import { storageScope } from "@/lib/auth";
import { formatWhen } from "@/lib/client";
import { canAutoGradePick } from "@/lib/pick-legs";
import { useLoad } from "@/lib/use-load";
import {
  createLocalPick,
  deleteLocalPick,
  deleteLocalWatch,
  loadLocalPicks,
  loadLocalWatchlist,
  patchLocalPick,
  saveLocalPicks,
  syncServerStore,
} from "@/lib/user-store";
import { bookDisplayName, pickMatchesBook, PREFERRED_BOOKS, savePreferredBook } from "@/lib/sportsbooks";
import { noteSport } from "@/lib/traffic-client";
import { usePreferredBook } from "@/lib/use-preferred-book";
import type { LeagueId, PickResult, UserPick, WatchItem } from "@/lib/types";

const emptyForm = {
  league: "nfl" as LeagueId,
  market: "spread" as UserPick["market"],
  matchup: "",
  playerName: "",
  selection: "",
  line: "",
  odds: "",
  closingOdds: "",
  units: "1",
  confidence: "3",
  notes: "",
};

function checkedKey(scope = storageScope()) {
  return `honeyhive-grade-checked:${scope}`;
}

function loadCheckedAt() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(checkedKey()) ?? "";
}

function saveCheckedAt(value: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(checkedKey(), value);
}

function ResultPill({ result }: { result: PickResult }) {
  const styles =
    result === "win"
      ? "bg-hit/20 text-hit"
      : result === "loss"
        ? "bg-miss/20 text-miss"
        : result === "push"
          ? "bg-white/10 text-muted"
          : "bg-gold/20 text-gold";
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${styles}`}>{result}</span>;
}

export default function PicksPage() {
  const { user } = useAuth();
  const [form, setForm] = useState(emptyForm);
  const [leagueFilter, setLeagueFilter] = useState("all");
  const book = usePreferredBook();
  const [tick, setTick] = useState(0);
  const [checking, setChecking] = useState(false);
  const [checkedAt, setCheckedAt] = useState("");
  const [gradeNote, setGradeNote] = useState("");
  const loaded = useLoad(`picks:${user?.id ?? "guest"}:${tick}`, async () => {
    return { picks: loadLocalPicks(), watchlist: loadLocalWatchlist() };
  });
  const picks = useMemo(() => loaded.data?.picks ?? [], [loaded.data]);
  const watch = loaded.data?.watchlist ?? [];

  async function refresh() {
    setTick((n) => n + 1);
  }

  async function checkResults(force = false) {
    const current = loadLocalPicks();
    const pending = current.filter((pick) => canAutoGradePick(pick));
    if (!pending.length && !force) {
      setCheckedAt(loadCheckedAt());
      return;
    }
    if (!pending.length) {
      const now = new Date().toISOString();
      saveCheckedAt(now);
      setCheckedAt(now);
      setGradeNote("No pending picks need an automatic result check.");
      return;
    }
    setChecking(true);
    setGradeNote("");
    try {
      const res = await fetch("/api/picks/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ picks: pending }),
        cache: "no-store",
      });
      const data = (await res.json()) as { picks?: UserPick[]; checkedAt?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Could not check results");
      const graded = new Map((data.picks ?? []).map((pick) => [pick.id, pick]));
      saveLocalPicks(current.map((pick) => graded.get(pick.id) ?? pick));
      const now = data.checkedAt ?? new Date().toISOString();
      saveCheckedAt(now);
      setCheckedAt(now);
      const settled = (data.picks ?? []).filter((pick) => pick.result !== "pending").length;
      setGradeNote(
        settled
          ? `Updated ${settled} pick${settled === 1 ? "" : "s"} from final scores.`
          : "Checked live results. Unfinished games stay pending.",
      );
      await refresh();
    } catch (err) {
      setGradeNote(err instanceof Error ? err.message : "Could not check results");
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      const stored = loadCheckedAt();
      if (stored) setCheckedAt(stored);
      await checkResults(false);
    })();
    return () => {
      cancelled = true;
    };
    // Auto-check once when My Picks opens for this account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const stats = useMemo(() => {
    const graded = picks.filter((p) => p.result === "win" || p.result === "loss" || p.result === "push");
    const wins = graded.filter((p) => p.result === "win").length;
    const losses = graded.filter((p) => p.result === "loss").length;
    const units = picks.reduce((acc, p) => {
      if (p.result === "win") {
        const odds = p.odds ?? -110;
        const profit = odds > 0 ? p.units * (odds / 100) : p.units * (100 / Math.abs(odds));
        return acc + profit;
      }
      if (p.result === "loss") return acc - p.units;
      return acc;
    }, 0);
    const bySport = ["ncaaf", "nba", "mlb", "nfl"].map((lg) => {
      const subset = picks.filter((p) => p.league === lg && (p.result === "win" || p.result === "loss"));
      const w = subset.filter((p) => p.result === "win").length;
      return { lg, record: `${w}-${subset.length - w}`, pct: subset.length ? Math.round((w / subset.length) * 100) : null };
    });
    return {
      wins,
      losses,
      winRate: wins + losses ? Math.round((wins / (wins + losses)) * 100) : null,
      units,
      roi: picks.length ? (units / picks.reduce((a, p) => a + p.units, 0)) * 100 : 0,
      bySport,
    };
  }, [picks]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const pick = createLocalPick({
      league: form.league,
      market: form.market,
      matchup: form.matchup,
      playerName: form.playerName || undefined,
      selection: form.selection,
      line: form.line ? Number(form.line) : null,
      odds: form.odds ? Number(form.odds) : null,
      closingOdds: form.closingOdds ? Number(form.closingOdds) : null,
      units: Number(form.units),
      confidence: Number(form.confidence),
      notes: form.notes,
      source: "USER",
    });
    void syncServerStore("/api/picks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pick),
    });
    setForm(emptyForm);
    await refresh();
  }

  const leagueVisible = picks.filter((pick) => {
    if (leagueFilter === "all") return true;
    if (pick.league === leagueFilter) return true;
    return pick.legs?.some((leg) => leg.league === leagueFilter);
  });
  const visible = leagueVisible.filter((pick) => pickMatchesBook(pick, book));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">My Picks</h1>
        <p className="mt-1 text-sm text-muted">
          Personal research tracker. Units are for accuracy math only — HoneyHive does not place wagers. Picks stay in this browser
          {user ? ` with ${user.displayName}'s account` : ""}. Finished games can be graded automatically from public scores.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => checkResults(true)}
          disabled={checking}
          className="rounded-full bg-gold px-3 py-2 text-xs font-bold text-bg disabled:opacity-50"
        >
          {checking ? "Checking results…" : "Check Results"}
        </button>
        <span className="text-xs text-muted">
          {checkedAt ? `Last checked ${formatWhen(checkedAt)}` : "Results have not been checked yet."}
        </span>
        {gradeNote && <span className="text-xs text-honey">{gradeNote}</span>}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Record" value={`${stats.wins}-${stats.losses}`} />
        <Stat label="Win rate" value={stats.winRate == null ? "—" : `${stats.winRate}%`} />
        <Stat label="Net units" value={stats.units.toFixed(2)} tip="units" />
        <Stat label="ROI" value={`${stats.roi.toFixed(1)}%`} tip="roi" />
      </div>
      <div className="rounded-2xl bg-surface p-4 text-sm text-muted">
        <TermLabel term="beatClosingLine">Average Beat Closing Line</TermLabel>:{" "}
        {(() => {
          const rows = picks.filter((p) => p.odds != null && p.closingOdds != null);
          if (!rows.length) return "Add the closing odds when you grade a pick to see whether you beat the closing line.";
          const avg =
            rows.reduce((acc, p) => acc + ((p.closingOdds ?? 0) - (p.odds ?? 0)), 0) / rows.length;
          return `${avg.toFixed(1)} cents vs the close across ${rows.length} picks.`;
        })()}
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        {stats.bySport.map((s) => (
          <div key={s.lg} className="rounded-xl bg-surface p-3 text-sm">
            <div className="uppercase text-muted">{s.lg}</div>
            <div className="font-semibold">
              {s.record} {s.pct != null ? `· ${s.pct}%` : ""}
            </div>
          </div>
        ))}
      </div>

      <form onSubmit={submit} className="grid gap-2 rounded-2xl border border-white/5 bg-surface p-4 md:grid-cols-2">
        <select value={form.league} onChange={(e) => setForm({ ...form, league: e.target.value as LeagueId })} className="rounded-xl bg-surface-2 px-3 py-2">
          <option value="ncaaf">NCAAF</option>
          <option value="nba">NBA</option>
          <option value="mlb">MLB</option>
          <option value="nfl">NFL</option>
        </select>
        <select value={form.market} onChange={(e) => setForm({ ...form, market: e.target.value as UserPick["market"] })} className="rounded-xl bg-surface-2 px-3 py-2">
          <option value="spread">Spread (win by more / lose by less)</option>
          <option value="total">Total (combined score)</option>
          <option value="moneyline">Moneyline (who wins)</option>
          <option value="prop">Player prop</option>
          <option value="parlay">Parlay</option>
        </select>
        <input required placeholder="Matchup" value={form.matchup} onChange={(e) => setForm({ ...form, matchup: e.target.value })} className="rounded-xl bg-surface-2 px-3 py-2" />
        <input placeholder="Player (props)" value={form.playerName} onChange={(e) => setForm({ ...form, playerName: e.target.value })} className="rounded-xl bg-surface-2 px-3 py-2" />
        <input required placeholder="Selection" value={form.selection} onChange={(e) => setForm({ ...form, selection: e.target.value })} className="rounded-xl bg-surface-2 px-3 py-2" />
        <input placeholder="Line" value={form.line} onChange={(e) => setForm({ ...form, line: e.target.value })} className="rounded-xl bg-surface-2 px-3 py-2" />
        <input placeholder="Odds" value={form.odds} onChange={(e) => setForm({ ...form, odds: e.target.value })} className="rounded-xl bg-surface-2 px-3 py-2" />
        <input placeholder="Closing odds (Beat Closing Line)" value={form.closingOdds} onChange={(e) => setForm({ ...form, closingOdds: e.target.value })} className="rounded-xl bg-surface-2 px-3 py-2" />
        <input placeholder="Units (pick size)" value={form.units} onChange={(e) => setForm({ ...form, units: e.target.value })} className="rounded-xl bg-surface-2 px-3 py-2" />
        <input placeholder="Confidence 1-5" value={form.confidence} onChange={(e) => setForm({ ...form, confidence: e.target.value })} className="rounded-xl bg-surface-2 px-3 py-2" />
        <textarea placeholder="Research notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="rounded-xl bg-surface-2 px-3 py-2 md:col-span-2" />
        <button type="submit" className="rounded-full bg-gold px-4 py-2 font-semibold text-bg md:col-span-2">
          Log research pick
        </button>
      </form>

      <FiltersMenu
        summary={["Filters", leagueFilter === "all" ? "All leagues" : leagueFilter.toUpperCase(), book !== "all" ? bookDisplayName(book) : null]
          .filter(Boolean)
          .join(" · ")}
        activeCount={Number(leagueFilter !== "all") + Number(book !== "all")}
        sections={[
          {
            id: "league",
            label: "League",
            value: leagueFilter,
            options: [{ id: "all", label: "All" }, ...LEAGUE_OPTIONS],
            onChange: (id) => {
              setLeagueFilter(id);
              noteSport(id === "all" ? null : id);
            },
          },
          {
            id: "sportsbook",
            label: "Sportsbook",
            value: book,
            options: PREFERRED_BOOKS.map((item) => ({ id: item.id, label: item.name })),
            onChange: (id) => savePreferredBook(id as typeof book),
          },
        ]}
        onReset={() => {
          setLeagueFilter("all");
          savePreferredBook("all");
          noteSport(null);
        }}
      />
      {book !== "all" && !!leagueVisible.length && !visible.length && (
        <MissingBookNote bookName={bookDisplayName(book)} noun="saved picks" onShowAll={() => savePreferredBook("all")} />
      )}
      <div className="space-y-2">
        {visible.map((pick) => (
          <div key={pick.id} className="rounded-2xl border border-white/5 bg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  {pick.playerName ? (
                    <PlayerHeadshot name={pick.playerName} league={pick.league} playerId={pick.playerId} headshot={pick.headshot} />
                  ) : null}
                  <span>
                    {pick.selection} · {pick.matchup}
                  </span>
                  <ResultPill result={pick.result} />
                </div>
                <div className="text-xs text-muted">
                  {pick.market} {pick.line ?? ""} {pick.odds ?? ""}
                  {pick.closingOdds != null ? ` · close ${pick.closingOdds}` : ""} · {pick.units}u · conf {pick.confidence}
                  {pick.sportsbook ? ` · ${pick.sportsbook}` : ""}
                  {pick.stake != null ? ` · $${pick.stake}` : ""}
                </div>
                {pick.notes && <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{pick.notes}</p>}
                {!!pick.legs?.length && (
                  <div className="mt-3 space-y-2">
                    {pick.legs.map((leg) => (
                      <div key={leg.id} className="rounded-xl bg-surface-2 px-3 py-2">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-gold">{leg.league}</span>
                          {leg.playerName ? (
                            <PlayerHeadshot name={leg.playerName} league={leg.league} playerId={leg.playerId} headshot={leg.headshot} />
                          ) : null}
                          <span>{leg.selection}</span>
                          <ResultPill result={leg.result ?? "pending"} />
                        </div>
                        <div className="text-xs text-muted">
                          {leg.matchup}
                          {leg.actualValue ? ` · ${leg.actualValue}` : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <ProvenanceBadge provenance={{ kind: "USER", source: pick.autoSaved ? "Auto-saved" : "You" }} />
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {(["pending", "win", "loss", "push"] as const).map((result) => (
                <button
                  key={result}
                  type="button"
                  onClick={async () => {
                    patchLocalPick(pick.id, { result, status: result });
                    void syncServerStore("/api/picks", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ id: pick.id, result }),
                    });
                    await refresh();
                  }}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${pick.result === result ? "bg-gold text-bg" : "bg-surface-2 text-muted"}`}
                >
                  {result}
                </button>
              ))}
              <button
                type="button"
                className="rounded-full px-3 py-1 text-xs text-miss"
                onClick={async () => {
                  deleteLocalPick(pick.id);
                  void syncServerStore(`/api/picks?id=${pick.id}`, { method: "DELETE" });
                  await refresh();
                }}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="mb-2 font-semibold">Watchlist</h2>
        {!watch.length && <p className="text-sm text-muted">Save games or props from research pages later. You can also add a note here.</p>}
        {watch.map((item: WatchItem) => (
          <div key={item.id} className="flex items-center justify-between border-b border-white/5 py-2 text-sm">
            <a href={item.href} className="text-gold">
              {item.title}
            </a>
            <button
              type="button"
              className="text-xs text-miss"
              onClick={async () => {
                deleteLocalWatch(item.id);
                void syncServerStore(`/api/watchlist?id=${item.id}`, { method: "DELETE" });
                await refresh();
              }}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value, tip }: { label: string; value: string; tip?: "units" | "roi" }) {
  return (
    <div className="rounded-2xl bg-surface p-4">
      <div className="text-xs uppercase tracking-wide text-muted">
        {tip ? <TermLabel term={tip}>{label}</TermLabel> : label}
      </div>
      <div className="text-2xl font-semibold tabular">{value}</div>
    </div>
  );
}
