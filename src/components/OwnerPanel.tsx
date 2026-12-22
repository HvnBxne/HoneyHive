"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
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

function lastActive(user: AdminUser) {
  const stamps = [user.lastLoginAt, user.lastSyncedAt].filter((value): value is string => Boolean(value));
  if (!stamps.length) return null;
  return stamps.sort().at(-1) ?? null;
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
  const [auditDate, setAuditDate] = useState("");
  const [auditRows, setAuditRows] = useState<Array<{ gameId: string; startUtc: string; projection: { awayScore: number | null; homeScore: number | null; total: number | null }; props: unknown[] }>>([]);
  const [auditError, setAuditError] = useState("");

  const loadPanel = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [usersRes, trafficRes] = await Promise.all([
        fetch("/api/admin/users", { cache: "no-store", credentials: "include" }),
        fetch("/api/admin/traffic", { cache: "no-store", credentials: "include" }),
      ]);
      const usersData = (await usersRes.json()) as AdminDirectory;
      const trafficData = (await trafficRes.json()) as TrafficSummary;
      if (!usersRes.ok) throw new Error(usersData.error || "Could not load accounts.");
      if (!trafficRes.ok) throw new Error(trafficData.error || "Could not load site traffic.");
      setDirectory(usersData);
      setTraffic(trafficData);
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
      fetch("/api/admin/users", { cache: "no-store", credentials: "include" }).then(async (res) => {
        const data = (await res.json()) as AdminDirectory;
        if (!res.ok) throw new Error(data.error || "Could not load accounts.");
        return data;
      }),
      fetch("/api/admin/traffic", { cache: "no-store", credentials: "include" }).then(async (res) => {
        const data = (await res.json()) as TrafficSummary;
        if (!res.ok) throw new Error(data.error || "Could not load site traffic.");
        return data;
      }),
    ])
      .then(([usersData, trafficData]) => {
        if (!cancelled) {
          setDirectory(usersData);
          setTraffic(trafficData);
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
              if (!auditDate) {
                setAuditError("Pick a date to load snapshots.");
                return;
              }
              setAuditError("");
              void fetch(`/api/admin/audit?league=${auditLeague}&date=${auditDate}`, { cache: "no-store", credentials: "include" })
                .then(async (res) => {
                  const data = (await res.json()) as { snapshots?: typeof auditRows; error?: string };
                  if (!res.ok) throw new Error(data.error || "Could not load snapshots.");
                  setAuditRows(data.snapshots ?? []);
                })
                .catch((err) => setAuditError(err instanceof Error ? err.message : "Could not load snapshots."));
            }}
          >
            Load snapshots
          </button>
        </div>
        {auditError ? <p className="text-sm text-miss">{auditError}</p> : null}
        {auditRows.map((row) => (
          <article key={row.gameId} className="rounded-2xl border border-white/5 bg-surface p-3 text-sm">
            <p className="font-semibold">{row.gameId}</p>
            <p className="text-xs text-muted">{row.startUtc}</p>
            <p className="mt-1 text-xs">
              Away {row.projection.awayScore ?? "—"} · Home {row.projection.homeScore ?? "—"} · Total {row.projection.total ?? "—"} · {row.props.length} props
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
