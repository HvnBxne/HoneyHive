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
  const [loading, setLoading] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store", credentials: "include" });
      const data = (await res.json()) as AdminDirectory;
      if (!res.ok) throw new Error(data.error || "Could not load accounts.");
      setDirectory(data);
    } catch (err) {
      setDirectory(null);
      setError(err instanceof Error ? err.message : "Could not load accounts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!ready || !isAdmin) return;
    let cancelled = false;
    void fetch("/api/admin/users", { cache: "no-store", credentials: "include" })
      .then(async (res) => {
        const data = (await res.json()) as AdminDirectory;
        if (!res.ok) throw new Error(data.error || "Could not load accounts.");
        return data;
      })
      .then((data) => {
        if (!cancelled) {
          setDirectory(data);
          setError("");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setDirectory(null);
          setError(err instanceof Error ? err.message : "Could not load accounts.");
        }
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
          <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">{compact ? "Owner Panel" : "HoneyHive Accounts"}</h2>
          <p className="mt-1 text-sm text-muted">Accounts saved in cloud sync. Passwords are never shown.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void loadUsers()} className="rounded-full bg-surface-2 px-3 py-1.5 text-sm">
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          <button type="button" onClick={logout} className="rounded-full bg-surface-2 px-3 py-1.5 text-sm">
            Sign Out
          </button>
        </div>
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
    </div>
  );
}
