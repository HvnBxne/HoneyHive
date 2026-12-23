"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { readApiJson } from "@/lib/api-json";
import { auditStepPlan, todayEtDate, type AuditStep } from "@/lib/audit-steps";
import { formatWhen } from "@/lib/client";

type AdminUser = {
  username: string;
  email: string | null;
  displayName: string;
  createdAt: string;
  lastLoginAt: string | null;
  lastSyncedAt: string | null;
  preferredSportsbook: string;
  savedPicksCount: number;
  parlaysCount: number;
  watchlistCount: number;
};

type AdminDirectory = {
  cloudEnabled: boolean;
  totalAccounts: number;
  activeLast7Days: number;
  accountsWithSavedPicks: number;
  users: AdminUser[];
  error?: string;
};

type TrafficDay = {
  date: string;
  label: string;
  views: number;
  uniqueVisitors: number;
};

type TrafficSummary = {
  cloudEnabled: boolean;
  onlineNow: number;
  todayViews: number;
  todayUniqueVisitors: number;
  last7DaysViews: number;
  last7DaysUniqueVisitors: number;
  allTimeViews: number;
  allTimeUniqueVisitors: number;
  dailySeries: TrafficDay[];
  topTabs: Array<{ name: string; views: number }>;
  topSports: Array<{ name: string; views: number }>;
  error?: string;
};

function formatCount(value: number | undefined) {
  return typeof value === "number" ? value.toLocaleString("en-US") : "—";
}

function AuditRateList({ title, rows }: { title: string; rows: RateRow[] }) {
  return (
    <div>
      <p className="text-xs font-semibold">{title}</p>
      {rows.length === 0 ? <p className="text-xs text-muted">No graded props yet.</p> : null}
      {rows.map((row) => (
        <p key={row.key} className="text-xs">
          {row.key}: {formatRate(row.hitRate)} · miss {formatMaybe(row.mae)} · closing value {formatMaybe(row.clv)} · {row.total} props
        </p>
      ))}
    </div>
  );
}

function SideBySideProps({ breakdowns, insights }: { breakdowns: AuditProp[]; insights: AuditProp[] }) {
  const keys = [...new Set([...breakdowns, ...insights].map((prop) => `${prop.playerName}:${prop.marketKey}`))];
  if (!keys.length) return <p className="text-[11px] text-muted">No player props were saved for this look.</p>;
  return (
    <div className="mt-2 space-y-2">
      {keys.map((key) => {
        const left = breakdowns.find((prop) => `${prop.playerName}:${prop.marketKey}` === key);
        const right = insights.find((prop) => `${prop.playerName}:${prop.marketKey}` === key);
        const sample = left ?? right;
        return (
          <div key={key} className="rounded-lg border border-white/5 p-2 text-[11px]">
            <p className="font-semibold">{sample?.playerName}</p>
            <p className="text-muted">
              {sample?.marketKey} · line {formatMaybe(sample?.line)} · {sample?.book ?? "Book not listed"} {sample?.overOdds ?? "—"}/{sample?.underOdds ?? "—"}
            </p>
            <p>Breakdowns: proj {formatMaybe(left?.projection)} · chance {formatRate(left?.hitChance)} · {left?.lean ?? "no lean"}</p>
            <p>Insights: proj {formatMaybe(right?.projection)} · chance {formatRate(right?.hitChance)} · {right?.lean ?? "no lean"}</p>
          </div>
        );
      })}
    </div>
  );
}

function TrafficChart({ series }: { series: TrafficDay[] }) {
  const max = Math.max(1, ...series.map((day) => Math.max(day.views, day.uniqueVisitors)));
  return (
    <div className="rounded-2xl border border-white/5 bg-surface p-3">
      <h3 className="text-sm font-semibold">Last 7 Days</h3>
      <div className="mt-3 flex h-36 items-end gap-1">
        {series.map((day) => (
          <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div className="flex h-24 w-full items-end justify-center gap-0.5">
              <div
                className="w-2.5 rounded-t bg-gold"
                style={{ height: `${day.views ? Math.max(8, (day.views / max) * 100) : 2}%` }}
                title={`${day.views} views`}
              />
              <div
                className="w-2.5 rounded-t bg-honey/80"
                style={{ height: `${day.uniqueVisitors ? Math.max(8, (day.uniqueVisitors / max) * 100) : 2}%` }}
                title={`${day.uniqueVisitors} unique visitors`}
              />
            </div>
            <span className="text-center text-[10px] leading-tight text-muted">{day.label}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted">Gold bars are views. Lighter bars are unique visitors.</p>
    </div>
  );
}

function TrafficBreakdown({ title, rows }: { title: string; rows: Array<{ name: string; views: number }> }) {
  const max = Math.max(1, ...rows.map((row) => row.views));
  return (
    <div className="rounded-2xl border border-white/5 bg-surface p-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="mt-2 space-y-2">
        {rows.length === 0 && <p className="text-xs text-muted">No visits counted yet.</p>}
        {rows.map((row) => (
          <div key={row.name}>
            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
              <span>{row.name}</span>
              <span className="text-honey">{row.views.toLocaleString("en-US")}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-gold" style={{ width: `${Math.max(6, (row.views / max) * 100)}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

type AuditProp = {
  playerName: string;
  marketKey: string;
  line: number | null;
  overOdds?: number | null;
  underOdds?: number | null;
  book?: string | null;
  projection: number | null;
  hitChance: number | null;
  lean: "over" | "under" | null;
};

type AuditSlice = {
  modelVersion: string;
  projection: { awayScore: number | null; homeScore: number | null; total: number | null; spreadHome: number | null };
  props: AuditProp[];
};

type AuditCapture = {
  window: string;
  savedAt: string;
  sources: string[];
  market: {
    sportsbook: string | null;
    spreadHome: number | null;
    total: number | null;
    overOdds: number | null;
    underOdds: number | null;
  };
  splits: { source: string; homeBetsPct: number | null; homeMoneyPct: number | null; overBetsPct: number | null; overMoneyPct: number | null } | null;
  breakdowns: AuditSlice | null;
  insights: AuditSlice | null;
};

type AuditSnapshot = {
  gameId: string;
  startUtc: string;
  savedAt: string;
  projection: { awayScore: number | null; homeScore: number | null; total: number | null };
  props: AuditProp[];
  captures?: { early_24h?: AuditCapture; closing?: AuditCapture; pageview?: AuditCapture };
};

type RateRow = { key: string; hits: number; total: number; hitRate: number | null; mae: number | null; clv: number | null };

type AuditSummary = {
  graded: number;
  hits: number;
  hitRate: number | null;
  mae: number | null;
  clv: number | null;
  clvCount: number;
  byLeague: RateRow[];
  byStatType: RateRow[];
  byEdge: RateRow[];
  bySide: RateRow[];
  calibration: Array<{ key: string; predicted: number | null; actual: number | null; total: number }>;
};

type AuditGrade = {
  gameId: string;
  homeScore: number | null;
  awayScore: number | null;
  windowUsed: string | null;
  summary: AuditSummary;
  props: Array<{ playerName: string; marketKey: string; lean: string | null; result: string; actual: number | null; projection: number | null }>;
  shadow?: { liveScoreMae: number | null; inhouseScoreMae: number | null; statyxScoreMae: number | null } | null;
};

type ShadowCompare = {
  gameId: string;
  statyxAvailable: boolean;
  live: { awayScore: number | null; homeScore: number | null; total: number | null };
  inhouse: { awayScore: number | null; homeScore: number | null; total: number | null };
  statyx: { awayScore: number | null; homeScore: number | null; total: number | null };
  factors: Array<{ playerOrTeam: string; kind: string; inhouse: number | null; statyx: number | null; delta: number | null }>;
  props: Array<{ playerName: string; marketKey: string; liveProjection: number | null; inhouseProjection: number | null; statyxProjection: number | null }>;
};

type ShadowSummary = {
  games: number;
  liveScoreMae: number | null;
  inhouseScoreMae: number | null;
  statyxScoreMae: number | null;
  livePropMae: number | null;
  inhousePropMae: number | null;
  statyxPropMae: number | null;
};

type AskBenchmark = {
  comparedAt: string;
  statmuseAvailable: boolean;
  rows: Array<{ league: string; question: string; inhouseAnswer: string; statmuseAnswer: string | null; matched: boolean }>;
};

type TuningView = {
  version: number;
  updatedAt: string;
  reason: string;
  model: {
    marketShrink: number;
    marketCap: number;
    matchupShift: number;
    usageScale: number;
    teamDefenseCap: number;
    totalDriftNfl: number;
    totalDriftNba: number;
  };
};

type AutoTuneRun = {
  ranAt: string;
  captured: number;
  graded: number;
  sampleProps: number;
  changed: boolean;
  reason: string;
  changes: string[];
  statyx: { available: boolean; inhouseScoreMae: number | null; statyxScoreMae: number | null };
  statmuse: { available: boolean; matched: number; total: number };
};

type AutoTuneView = {
  enabled: boolean;
  windowOpen: boolean;
  cutoff: string;
  runs: AutoTuneRun[];
};

function factorLabel(kind: string) {
  if (kind === "depth") return "Depth chart";
  if (kind === "usage") return "Player workload";
  if (kind === "matchup") return "Opponent matchup";
  if (kind === "defense") return "Team defense";
  return kind;
}

function windowLabel(window: string | null | undefined) {
  if (window === "early_24h") return "About a day before kickoff";
  if (window === "closing") return "Closing look before start";
  if (window === "pageview") return "Saved while the page was open";
  return "Saved look";
}

function formatRate(value: number | null | undefined) {
  return value == null ? "—" : `${value}%`;
}

function formatMaybe(value: number | null | undefined) {
  return value == null ? "—" : String(value);
}

function lastActive(user: AdminUser) {
  const stamps = [user.lastLoginAt, user.lastSyncedAt].filter((value): value is string => Boolean(value));
  if (!stamps.length) return null;
  return stamps.sort().at(-1) ?? null;
}

async function adminFetch(path: string, init?: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    return await fetch(path, { ...init, cache: "no-store", credentials: "include", signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("The owner request took too long. Try again.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function OwnerPanel({ compact = false }: { compact?: boolean }) {
  const { isAdmin, adminConfigured, ownerLogin, logout, ready } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [directory, setDirectory] = useState<AdminDirectory | null>(null);
  const [traffic, setTraffic] = useState<TrafficSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [auditLeague, setAuditLeague] = useState("nfl");
  const [auditDate, setAuditDate] = useState(todayEtDate);
  const [auditRows, setAuditRows] = useState<AuditSnapshot[]>([]);
  const [auditGrades, setAuditGrades] = useState<AuditGrade[]>([]);
  const [auditSummary, setAuditSummary] = useState<AuditSummary | null>(null);
  const [auditShadows, setAuditShadows] = useState<ShadowCompare[]>([]);
  const [shadowSummary, setShadowSummary] = useState<ShadowSummary | null>(null);
  const [shadowOpen, setShadowOpen] = useState(true);
  const [askBenchmark, setAskBenchmark] = useState<AskBenchmark | null>(null);
  const [tuning, setTuning] = useState<TuningView | null>(null);
  const [tuningHistory, setTuningHistory] = useState<TuningView[]>([]);
  const [tuningOpen, setTuningOpen] = useState(true);
  const [autoTune, setAutoTune] = useState<AutoTuneView | null>(null);
  const [autoTuneOpen, setAutoTuneOpen] = useState(true);
  const [auditError, setAuditError] = useState("");
  const [auditBusy, setAuditBusy] = useState(false);
  const [auditNote, setAuditNote] = useState("");

  const loadPanel = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [usersRes, trafficRes, auditRes] = await Promise.all([
        adminFetch("/api/admin/users"),
        adminFetch("/api/admin/traffic"),
        adminFetch("/api/admin/audit"),
      ]);
      const usersData = await readApiJson<AdminDirectory>(usersRes, "Could not load accounts.");
      const trafficData = await readApiJson<TrafficSummary>(trafficRes, "Could not load site traffic.");
      const auditData = await readApiJson<{ autoTune?: AutoTuneView; askBenchmark?: AskBenchmark | null; tuning?: TuningView | null; tuningHistory?: TuningView[]; summary?: AuditSummary | null; error?: string }>(auditRes, "Could not load the private audit.");
      if (!usersRes.ok) throw new Error(usersData.error || "Could not load accounts.");
      if (!trafficRes.ok) throw new Error(trafficData.error || "Could not load site traffic.");
      if (!auditRes.ok) throw new Error(auditData.error || "Could not load the private audit.");
      setDirectory(usersData);
      setTraffic(trafficData);
      setAutoTune(auditData.autoTune ?? null);
      setAskBenchmark(auditData.askBenchmark ?? null);
      setTuning(auditData.tuning ?? null);
      setTuningHistory(auditData.tuningHistory ?? []);
      if (auditData.summary) setAuditSummary(auditData.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the owner panel.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!ready || !isAdmin) return;
    let cancelled = false;
    void Promise.all([
      adminFetch("/api/admin/users").then(async (res) => {
        const data = await readApiJson<AdminDirectory>(res, "Could not load accounts.");
        if (!res.ok) throw new Error(data.error || "Could not load accounts.");
        return data;
      }),
      adminFetch("/api/admin/traffic").then(async (res) => {
        const data = await readApiJson<TrafficSummary>(res, "Could not load site traffic.");
        if (!res.ok) throw new Error(data.error || "Could not load site traffic.");
        return data;
      }),
      adminFetch("/api/admin/audit").then(async (res) => {
        const data = await readApiJson<{ autoTune?: AutoTuneView; askBenchmark?: AskBenchmark | null; tuning?: TuningView | null; tuningHistory?: TuningView[]; summary?: AuditSummary | null; error?: string }>(res, "Could not load the private audit.");
        if (!res.ok) throw new Error(data.error || "Could not load the private audit.");
        return data;
      }),
    ])
      .then(([usersData, trafficData, auditData]) => {
        if (!cancelled) {
          setDirectory(usersData);
          setTraffic(trafficData);
          setAutoTune(auditData.autoTune ?? null);
          setAskBenchmark(auditData.askBenchmark ?? null);
          setTuning(auditData.tuning ?? null);
          setTuningHistory(auditData.tuningHistory ?? []);
          if (auditData.summary) setAuditSummary(auditData.summary);
          setError("");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load the owner panel.");
      });
    return () => {
      cancelled = true;
    };
  }, [ready, isAdmin]);

  const users = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = directory?.users ?? [];
    if (!needle) return rows;
    return rows.filter((user) =>
      [user.username, user.email, user.displayName].some((value) => value?.toLowerCase().includes(needle)),
    );
  }, [directory, query]);

  async function reloadAuditHome() {
    const home = await adminFetch("/api/admin/audit");
    const payload = await readApiJson<{ autoTune?: AutoTuneView; askBenchmark?: AskBenchmark | null; tuning?: TuningView | null; tuningHistory?: TuningView[]; summary?: AuditSummary | null; error?: string }>(home, "Could not load the private audit.");
    if (!home.ok) throw new Error(payload.error || "Could not load the private audit.");
    setAutoTune(payload.autoTune ?? null);
    setAskBenchmark(payload.askBenchmark ?? null);
    setTuning(payload.tuning ?? null);
    setTuningHistory(payload.tuningHistory ?? []);
    if (payload.summary) setAuditSummary(payload.summary);
  }

  async function reloadAuditDate() {
    const date = auditDate || todayEtDate();
    if (!auditDate) setAuditDate(date);
    const reload = await adminFetch(`/api/admin/audit?league=${auditLeague}&date=${date}`);
    const payload = await readApiJson<{ snapshots?: AuditSnapshot[]; grades?: AuditGrade[]; summary?: AuditSummary | null; shadows?: ShadowCompare[]; shadowSummary?: ShadowSummary | null; askBenchmark?: AskBenchmark | null; tuning?: TuningView | null; tuningHistory?: TuningView[]; autoTune?: AutoTuneView; error?: string }>(reload, "Could not load snapshots.");
    if (!reload.ok) throw new Error(payload.error || "Could not load snapshots.");
    setAuditRows(payload.snapshots ?? []);
    setAuditGrades(payload.grades ?? []);
    setAuditSummary(payload.summary ?? null);
    setAuditShadows(payload.shadows ?? []);
    setShadowSummary(payload.shadowSummary ?? null);
    setAskBenchmark(payload.askBenchmark ?? null);
    setTuning(payload.tuning ?? null);
    setTuningHistory(payload.tuningHistory ?? []);
    setAutoTune(payload.autoTune ?? null);
  }

  async function runAuditSteps(full: boolean, league?: "nfl" | "nba" | "ncaaf" | "mlb") {
    setAuditBusy(true);
    setAuditError("");
    setAuditNote("");
    let captured = 0;
    let graded = 0;
    let lastNote = "";
    try {
      const start = await adminFetch("/api/admin/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full, league }),
      });
      const started = await readApiJson<{ plan?: AuditStep[]; error?: string }>(start, "Could not start the private audit.");
      if (!start.ok) throw new Error(started.error || "Could not start the private audit.");
      const plan = started.plan?.length ? started.plan : auditStepPlan(full, league);
      const warnings: string[] = [];
      for (let index = 0; index < plan.length; index += 1) {
        const step = plan[index];
        let cursor = step.stage === "capture" || step.stage === "grade" ? 0 : step.index;
        let guard = 0;
        while (guard < 40) {
          guard += 1;
          setAuditNote(`Step ${index + 1} of ${plan.length}: ${step.label}${cursor ? ` (${cursor} done)` : ""}...`);
          let data: { captured?: number; graded?: number; note?: string; done?: boolean; nextCursor?: number; autoTune?: { reason?: string }; error?: string } | null = null;
          let failed = "";
          for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
              const res = await adminFetch("/api/admin/audit", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ full, stage: step.stage, league: step.league, index: step.index, cursor }),
              });
              data = await readApiJson(res, "The owner refresh took too long. Try again.");
              if (!res.ok) throw new Error(data.error || "Could not refresh snapshots.");
              failed = "";
              break;
            } catch (err) {
              failed = err instanceof Error ? err.message : "Could not refresh snapshots.";
            }
          }
          if (failed || !data) {
            warnings.push(`${step.label} was skipped after a retry. ${failed}`.trim());
            break;
          }
          captured += data.captured ?? 0;
          graded += data.graded ?? 0;
          lastNote = data.autoTune?.reason || data.note || lastNote;
          if (step.stage !== "capture" && step.stage !== "grade") break;
          if (data.done !== false) break;
          cursor = data.nextCursor ?? (cursor ?? 0) + 1;
        }
      }
      setAuditNote(`Saved ${captured} upcoming games and graded ${graded} finished games. ${lastNote}${warnings.length ? ` ${warnings.join(" ")}` : ""}`.trim());
      await reloadAuditHome();
      await reloadAuditDate();
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : "Could not refresh snapshots.");
    } finally {
      setAuditBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await ownerLogin(username, password);
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in as owner.");
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return <p className="text-sm text-muted">Checking owner sign-in…</p>;
  }

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">Owner Sign In</h2>
        <p className="mt-1 text-sm text-muted">Sign in with the owner username and password to see HoneyHive accounts.</p>
        {!adminConfigured && (
          <p className="mt-3 rounded-xl bg-surface-2 px-3 py-2 text-sm text-honey">
            Owner sign-in is not set up yet. Add ADMIN_USERNAME and ADMIN_PASSWORD in the Vercel Environment Variables, then reload this page.
          </p>
        )}
        <form onSubmit={submit} className="mt-4 space-y-2">
          <label className="block text-xs text-muted">
            Username
            <input
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              className="mt-1 w-full rounded-xl bg-surface-2 px-3 py-2 text-sm text-text"
            />
          </label>
          <label className="block text-xs text-muted">
            Password
            <input
              required
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              className="mt-1 w-full rounded-xl bg-surface-2 px-3 py-2 text-sm text-text"
            />
          </label>
          {error && <p className="text-sm text-miss">{error}</p>}
          <button type="submit" disabled={busy} className="w-full rounded-full bg-gold px-4 py-2 font-semibold text-bg">
            {busy ? "Please wait…" : "Sign In as Owner"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">{compact ? "Owner Panel" : "Site Traffic"}</h2>
          <p className="mt-1 text-sm text-muted">Anonymous visit counts. No names, emails, or IP addresses are stored.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void loadPanel()} className="rounded-full bg-surface-2 px-3 py-1.5 text-sm">
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          <button type="button" onClick={logout} className="rounded-full bg-surface-2 px-3 py-1.5 text-sm">
            Sign Out
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-white/5 bg-surface p-3">
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <span className="inline-block h-2 w-2 rounded-full bg-hit" aria-hidden="true" />
            Online Now
          </p>
          <p className="mt-1 text-2xl font-semibold text-honey">{formatCount(traffic?.onlineNow)}</p>
          <p className="mt-1 text-[11px] text-muted">Active in the last 5 minutes</p>
        </div>
        <div className="rounded-2xl border border-white/5 bg-surface p-3">
          <p className="text-xs text-muted">Today&apos;s Views</p>
          <p className="mt-1 text-2xl font-semibold text-honey">{formatCount(traffic?.todayViews)}</p>
          <p className="mt-1 text-[11px] text-muted">{formatCount(traffic?.todayUniqueVisitors)} unique visitors</p>
        </div>
        <div className="rounded-2xl border border-white/5 bg-surface p-3">
          <p className="text-xs text-muted">Last 7 Days</p>
          <p className="mt-1 text-2xl font-semibold text-honey">{formatCount(traffic?.last7DaysViews)}</p>
          <p className="mt-1 text-[11px] text-muted">{formatCount(traffic?.last7DaysUniqueVisitors)} unique visitors</p>
        </div>
        <div className="rounded-2xl border border-white/5 bg-surface p-3">
          <p className="text-xs text-muted">All-Time Views</p>
          <p className="mt-1 text-2xl font-semibold text-honey">{formatCount(traffic?.allTimeViews)}</p>
          <p className="mt-1 text-[11px] text-muted">{formatCount(traffic?.allTimeUniqueVisitors)} unique visitors</p>
        </div>
      </div>

      {traffic && !traffic.cloudEnabled && (
        <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-honey">
          Cloud storage is not connected, so site traffic is not being counted yet.
        </p>
      )}

      <TrafficChart series={traffic?.dailySeries ?? []} />

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        <TrafficBreakdown title="Most Visited Tabs" rows={traffic?.topTabs ?? []} />
        <TrafficBreakdown title="Most Visited Sports" rows={traffic?.topSports ?? []} />
      </div>

      <div>
        <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">HoneyHive Accounts</h2>
        <p className="mt-1 text-sm text-muted">Accounts saved in cloud sync. Passwords are never shown.</p>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-2xl border border-white/5 bg-surface p-3">
          <p className="text-xs text-muted">Total Accounts</p>
          <p className="mt-1 text-2xl font-semibold text-honey">{directory?.totalAccounts ?? "—"}</p>
        </div>
        <div className="rounded-2xl border border-white/5 bg-surface p-3">
          <p className="text-xs text-muted">Active (7 Days)</p>
          <p className="mt-1 text-2xl font-semibold text-honey">{directory?.activeLast7Days ?? "—"}</p>
        </div>
        <div className="rounded-2xl border border-white/5 bg-surface p-3">
          <p className="text-xs text-muted">With Saved Picks</p>
          <p className="mt-1 text-2xl font-semibold text-honey">{directory?.accountsWithSavedPicks ?? "—"}</p>
        </div>
      </div>

      {directory && !directory.cloudEnabled && (
        <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-honey">
          Cloud storage is not connected, so there is no account list yet.
        </p>
      )}
      {error && <p className="text-sm text-miss">{error}</p>}

      <label className="block text-xs text-muted">
        Search accounts
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Username or email"
          className="mt-1 w-full rounded-xl bg-surface-2 px-3 py-2 text-sm text-text"
        />
      </label>

      <div className="space-y-2 md:hidden">
        {users.map((user) => (
          <article key={user.username} className="rounded-2xl border border-white/5 bg-surface p-3">
            <p className="font-semibold">{user.displayName || user.username}</p>
            <p className="text-xs text-muted">{user.email || user.username}</p>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
              <div>
                <dt className="text-muted">Created</dt>
                <dd>{formatWhen(user.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-muted">Last active</dt>
                <dd>{formatWhen(lastActive(user) ?? undefined)}</dd>
              </div>
              <div>
                <dt className="text-muted">Sportsbook</dt>
                <dd>{user.preferredSportsbook}</dd>
              </div>
              <div>
                <dt className="text-muted">Saved picks</dt>
                <dd>
                  {user.savedPicksCount} picks · {user.watchlistCount} watchlist
                </dd>
              </div>
            </dl>
          </article>
        ))}
        {!loading && users.length === 0 && <p className="text-sm text-muted">No accounts match that search.</p>}
      </div>

      <div className="hidden overflow-x-auto rounded-2xl border border-white/5 bg-surface md:block">
        <table className="min-w-full text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Account</th>
              <th className="px-3 py-2 font-medium">Created</th>
              <th className="px-3 py-2 font-medium">Last active</th>
              <th className="px-3 py-2 font-medium">Sportsbook</th>
              <th className="px-3 py-2 font-medium">Saved picks</th>
              <th className="px-3 py-2 font-medium">Watchlist</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.username} className="border-t border-white/5">
                <td className="px-3 py-2">
                  <p className="font-semibold">{user.displayName || user.username}</p>
                  <p className="text-xs text-muted">{user.email || user.username}</p>
                </td>
                <td className="px-3 py-2 text-xs">{formatWhen(user.createdAt)}</td>
                <td className="px-3 py-2 text-xs">{formatWhen(lastActive(user) ?? undefined)}</td>
                <td className="px-3 py-2">{user.preferredSportsbook}</td>
                <td className="px-3 py-2">{user.savedPicksCount}</td>
                <td className="px-3 py-2">{user.watchlistCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && users.length === 0 && <p className="px-3 py-3 text-sm text-muted">No accounts match that search.</p>}
      </div>

      <div className="space-y-2">
        <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">Private Projection Snapshots</h2>
        <p className="text-sm text-muted">Owner-only pre-game model numbers for later audits. These are not shown on the public site.</p>
        <div className="flex flex-wrap gap-2">
          <select value={auditLeague} onChange={(event) => setAuditLeague(event.target.value)} className="rounded-xl bg-surface-2 px-3 py-2 text-sm">
            <option value="nfl">NFL</option>
            <option value="nba">NBA</option>
            <option value="ncaaf">NCAAF</option>
            <option value="mlb">MLB</option>
          </select>
          <input type="date" value={auditDate} onChange={(event) => setAuditDate(event.target.value)} className="rounded-xl bg-surface-2 px-3 py-2 text-sm" />
          <button
            type="button"
            className="rounded-full bg-surface-2 px-3 py-1.5 text-sm"
            onClick={() => {
              setAuditError("");
              void reloadAuditDate().catch((err) => setAuditError(err instanceof Error ? err.message : "Could not load snapshots."));
            }}
          >
            Load snapshots
          </button>
          <button
            type="button"
            className="rounded-full bg-gold px-3 py-1.5 text-sm font-semibold text-bg"
            disabled={auditBusy}
            onClick={() => {
              void runAuditSteps(false);
            }}
          >
            {auditBusy ? "Refreshing…" : "Refresh snapshots and grades"}
          </button>
        </div>
        {auditError ? <p className="text-sm text-miss">{auditError}</p> : null}
        {auditNote ? <p className="text-sm text-honey">{auditNote}</p> : null}

        <div className="space-y-2 rounded-2xl border border-white/5 bg-surface p-3">
          <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setAutoTuneOpen((open) => !open)}>
            <h3 className="text-sm font-semibold">Automated Site Audit & Auto-Tune</h3>
            <span className="text-xs text-muted">{autoTuneOpen ? "Hide" : "Show"}</span>
          </button>
          <p className="text-xs text-muted">This private check runs on the HoneyHive site twice a day. It does not appear on public pages.</p>
          {autoTuneOpen ? (
            <div className="space-y-2">
              <p className="text-xs">
                Auto-tune is {autoTune == null ? "loading" : autoTune.enabled ? "On" : "Off"}
                {autoTune == null ? "." : autoTune.windowOpen ? ` through ${autoTune.cutoff}.` : `. The Friday cutoff has passed, so only snapshots and grading still run.`}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-full bg-surface-2 px-3 py-1.5 text-sm"
                  onClick={() => {
                    const next = !(autoTune?.enabled ?? true);
                    void adminFetch("/api/admin/audit", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ autoTuneEnabled: next }),
                    })
                      .then(async (res) => {
                        const data = await readApiJson<{ autoTune?: { enabled?: boolean }; error?: string }>(res, "Could not update auto-tune.");
                        if (!res.ok) throw new Error(data.error || "Could not update auto-tune.");
                        setAutoTune((current) => (current ? { ...current, enabled: Boolean(data.autoTune?.enabled) } : current));
                        setAuditNote(next ? "Auto-tune is On." : "Auto-tune is Off.");
                      })
                      .catch((err) => setAuditError(err instanceof Error ? err.message : "Could not update auto-tune."));
                  }}
                >
                  {autoTune?.enabled ? "Turn Auto-Tune Off" : "Turn Auto-Tune On"}
                </button>
                <button
                  type="button"
                  className="rounded-full bg-gold px-3 py-1.5 text-sm font-semibold text-bg"
                  disabled={auditBusy}
                  onClick={() => {
                    void runAuditSteps(true);
                  }}
                >
                  {auditBusy ? "Running…" : "Run All Sports"}
                </button>
                {(["nfl", "nba", "ncaaf", "mlb"] as const).map((league) => (
                  <button
                    key={league}
                    type="button"
                    className="rounded-full bg-surface-2 px-3 py-1.5 text-sm"
                    disabled={auditBusy}
                    onClick={() => {
                      void runAuditSteps(true, league);
                    }}
                  >
                    Audit {league.toUpperCase()}
                  </button>
                ))}
              </div>
              {(autoTune?.runs ?? []).length === 0 ? <p className="text-xs text-muted">No automated audit runs have been saved yet.</p> : null}
              {(autoTune?.runs ?? []).slice(0, 6).map((run) => (
                <details key={run.ranAt} className="rounded-xl bg-surface-2 p-2">
                  <summary className="cursor-pointer text-xs font-semibold">{formatWhen(run.ranAt)}</summary>
                  <p className="mt-1 text-[11px]">Saved {run.captured} upcoming games and graded {run.graded} finished games.</p>
                  <p className="text-[11px]">Graded sample: {run.sampleProps} props.</p>
                  <p className="text-[11px]">
                    Statyx check: {run.statyx.available ? `in-house score miss ${formatMaybe(run.statyx.inhouseScoreMae)} · Statyx score miss ${formatMaybe(run.statyx.statyxScoreMae)}` : "Statyx ratings were not available."}
                  </p>
                  <p className="text-[11px]">
                    Ask check: {run.statmuse.available ? `${run.statmuse.matched} of ${run.statmuse.total} questions lined up with StatMuse.` : "StatMuse was not available for this check."}
                  </p>
                  <p className="text-[11px] text-muted">{run.reason}</p>
                  {run.changes.map((change) => (
                    <p key={change} className="text-[11px]">{change}</p>
                  ))}
                </details>
              ))}
            </div>
          ) : null}
        </div>

        <div className="space-y-2 rounded-2xl border border-white/5 bg-surface p-3">
          <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setShadowOpen((open) => !open)}>
            <h3 className="text-sm font-semibold">In-House vs. Statyx Comparison</h3>
            <span className="text-xs text-muted">{shadowOpen ? "Hide" : "Show"}</span>
          </button>
          <p className="text-xs text-muted">Private check of the in-house ratings against Statyx. Live picks now use the in-house ratings.</p>
          {shadowOpen ? (
            <div className="space-y-2">
              {shadowSummary ? (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <p>Current model score miss: {formatMaybe(shadowSummary.liveScoreMae)}</p>
                  <p>In-house score miss: {formatMaybe(shadowSummary.inhouseScoreMae)}</p>
                  <p>Statyx score miss: {formatMaybe(shadowSummary.statyxScoreMae)}</p>
                  <p>In-house prop miss: {formatMaybe(shadowSummary.inhousePropMae)}</p>
                </div>
              ) : (
                <p className="text-xs text-muted">Refresh snapshots to build the comparison.</p>
              )}
              {auditShadows.map((shadow) => (
                <details key={shadow.gameId} className="rounded-xl bg-surface-2 p-2">
                  <summary className="cursor-pointer text-xs font-semibold">Game {shadow.gameId}</summary>
                  <p className="mt-1 text-[11px]">
                    Current {formatMaybe(shadow.live.awayScore)}-{formatMaybe(shadow.live.homeScore)} · In-house {formatMaybe(shadow.inhouse.awayScore)}-{formatMaybe(shadow.inhouse.homeScore)} · Statyx {formatMaybe(shadow.statyx.awayScore)}-{formatMaybe(shadow.statyx.homeScore)}
                  </p>
                  {!shadow.statyxAvailable ? <p className="text-[11px] text-muted">Statyx ratings were not available for this comparison.</p> : null}
                  {shadow.factors.slice(0, 8).map((factor) => (
                    <p key={`${shadow.gameId}-${factor.kind}-${factor.playerOrTeam}`} className="text-[11px]">
                      {factorLabel(factor.kind)} · {factor.playerOrTeam}: in-house {formatMaybe(factor.inhouse)} · Statyx {formatMaybe(factor.statyx)}
                    </p>
                  ))}
                  {shadow.props.slice(0, 6).map((prop) => (
                    <p key={`${shadow.gameId}-${prop.playerName}-${prop.marketKey}`} className="text-[11px] text-muted">
                      {prop.playerName} {prop.marketKey}: current {formatMaybe(prop.liveProjection)} · in-house {formatMaybe(prop.inhouseProjection)}
                    </p>
                  ))}
                </details>
              ))}
            </div>
          ) : null}
        </div>

        <div className="space-y-2 rounded-2xl border border-white/5 bg-surface p-3">
          <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setTuningOpen((open) => !open)}>
            <h3 className="text-sm font-semibold">Private Ask check and tuning</h3>
            <span className="text-xs text-muted">{tuningOpen ? "Hide" : "Show"}</span>
          </button>
          <p className="text-xs text-muted">These notes stay on this owner page only. Public Ask uses HoneyHive answers.</p>
          {tuningOpen ? (
            <div className="space-y-2">
              {askBenchmark ? (
                <div className="space-y-1">
                  <p className="text-xs">Last Ask check: {formatWhen(askBenchmark.comparedAt)}</p>
                  {askBenchmark.rows.map((row) => (
                    <details key={`${row.league}-${row.question}`} className="rounded-xl bg-surface-2 p-2">
                      <summary className="cursor-pointer text-xs font-semibold">{row.question}</summary>
                      <p className="mt-1 text-[11px]">HoneyHive: {row.inhouseAnswer}</p>
                      <p className="text-[11px] text-muted">StatMuse: {row.statmuseAnswer ?? "Not available for this check."}</p>
                    </details>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted">Refresh snapshots to run the private Ask check.</p>
              )}
              {tuning ? (
                <div className="text-xs">
                  <p>Current tuning version {tuning.version}</p>
                  <p className="text-muted">{tuning.reason}</p>
                  <p>Market pull {tuning.model.marketShrink} · max move {tuning.model.marketCap}</p>
                  <p>Matchup shift {tuning.model.matchupShift} · workload scale {tuning.model.usageScale}</p>
                  <p>Team defense cap {tuning.model.teamDefenseCap} · NFL total drift {tuning.model.totalDriftNfl} · NBA total drift {tuning.model.totalDriftNba}</p>
                </div>
              ) : null}
              {tuningHistory.slice(0, 5).map((row) => (
                <p key={`${row.version}-${row.updatedAt}`} className="text-[11px] text-muted">
                  Version {row.version} · {formatWhen(row.updatedAt)} · {row.reason}
                </p>
              ))}
            </div>
          ) : null}
        </div>

        {auditSummary ? (
          <div className="space-y-2 rounded-2xl border border-white/5 bg-surface p-3">
            <h3 className="text-sm font-semibold">Private graded results</h3>
            <p className="text-xs text-muted">These results stay on this owner page only.</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-xs text-muted">Hit rate</p>
                <p className="text-lg font-semibold text-honey">{formatRate(auditSummary.hitRate)}</p>
                <p className="text-[11px] text-muted">{auditSummary.hits} of {auditSummary.graded} decided props</p>
              </div>
              <div>
                <p className="text-xs text-muted">Average projection miss</p>
                <p className="text-lg font-semibold text-honey">{formatMaybe(auditSummary.mae)}</p>
              </div>
              <div>
                <p className="text-xs text-muted">Closing-line value</p>
                <p className="text-lg font-semibold text-honey">{formatMaybe(auditSummary.clv)}</p>
                <p className="text-[11px] text-muted">{auditSummary.clvCount} props with early and closing lines</p>
              </div>
            </div>
            <AuditRateList title="By league" rows={auditSummary.byLeague} />
            <AuditRateList title="By stat type" rows={auditSummary.byStatType} />
            <AuditRateList title="By Over / Under" rows={auditSummary.bySide} />
            <AuditRateList title="By edge size" rows={auditSummary.byEdge} />
            <div>
              <p className="text-xs font-semibold">Predicted chance vs actual hits</p>
              {auditSummary.calibration.length === 0 ? <p className="text-xs text-muted">No graded props yet.</p> : null}
              {auditSummary.calibration.map((row) => (
                <p key={row.key} className="text-xs">
                  {row.key}: predicted {formatRate(row.predicted)} · actual {formatRate(row.actual)} · {row.total} props
                </p>
              ))}
            </div>
          </div>
        ) : null}

        {auditRows.map((row) => {
          const grade = auditGrades.find((item) => item.gameId === row.gameId);
          const captures = [row.captures?.early_24h, row.captures?.closing, row.captures?.pageview].filter(Boolean) as AuditCapture[];
          return (
            <article key={row.gameId} className="space-y-2 rounded-2xl border border-white/5 bg-surface p-3 text-sm">
              <p className="font-semibold">{row.gameId}</p>
              <p className="text-xs text-muted">{formatWhen(row.startUtc)}</p>
              <p className="text-xs">
                Away {row.projection.awayScore ?? "—"} · Home {row.projection.homeScore ?? "—"} · Total {row.projection.total ?? "—"} · {row.props.length} props
              </p>
              {grade ? (
                <p className="text-xs text-honey">
                  Final {grade.awayScore ?? "—"}-{grade.homeScore ?? "—"} · Hit rate {formatRate(grade.summary.hitRate)} · Graded from {windowLabel(grade.windowUsed)}
                </p>
              ) : (
                <p className="text-xs text-muted">This game has not been graded yet.</p>
              )}
              {captures.map((capture) => (
                <div key={`${row.gameId}-${capture.window}`} className="rounded-xl bg-surface-2 p-2">
                  <p className="text-xs font-semibold">{windowLabel(capture.window)}</p>
                  <p className="text-[11px] text-muted">Saved {formatWhen(capture.savedAt)}</p>
                  <p className="text-[11px]">
                    Line {capture.market.sportsbook ?? "—"} · Spread {formatMaybe(capture.market.spreadHome)} · Total {formatMaybe(capture.market.total)}
                  </p>
                  <p className="text-[11px] text-muted">Sources: {capture.sources.length ? capture.sources.join(", ") : "Not recorded"}</p>
                  {capture.splits ? (
                    <p className="text-[11px] text-muted">
                      Splits from {capture.splits.source}: home bets {formatMaybe(capture.splits.homeBetsPct)} · home money {formatMaybe(capture.splits.homeMoneyPct)}
                    </p>
                  ) : null}
                  <p className="mt-1 text-[11px]">
                    Breakdowns {formatMaybe(capture.breakdowns?.projection.awayScore)}-{formatMaybe(capture.breakdowns?.projection.homeScore)} · Insights {formatMaybe(capture.insights?.projection.awayScore)}-{formatMaybe(capture.insights?.projection.homeScore)}
                  </p>
                  <SideBySideProps breakdowns={capture.breakdowns?.props ?? []} insights={capture.insights?.props ?? []} />
                </div>
              ))}
            </article>
          );
        })}
      </div>
    </div>
  );
}
