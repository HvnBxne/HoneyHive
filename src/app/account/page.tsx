"use client";

import Link from "next/link";
import { FavoritesPicker } from "@/components/FavoritesPicker";
import { SportsbookFilter } from "@/components/SportsbookFilter";
import { useAuth } from "@/components/AuthProvider";

export default function AccountPage() {
  const { user, openAuth, logout } = useAuth();

  if (!user) {
    return (
      <div className="space-y-4">
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Account & Favorites</h1>
        <p className="text-sm text-muted">
          Sign in to save favorite sports, teams, and players on this device, then open a For You insights feed.
        </p>
        <p className="text-xs text-muted">Accounts are saved on this browser/device.</p>
        <div className="rounded-2xl border border-white/5 bg-surface p-4">
          <h2 className="font-semibold">Preferences</h2>
          <p className="mt-1 text-xs text-muted">Preferred sportsbook is saved on this device and used for picks and odds.</p>
          <div className="mt-3">
            <SportsbookFilter />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => openAuth("signup")} className="rounded-full bg-gold px-4 py-2 font-semibold text-bg">
            Create Account
          </button>
          <button type="button" onClick={() => openAuth("login")} className="rounded-full bg-surface-2 px-4 py-2 font-semibold">
            Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Account & Favorites</h1>
          <p className="mt-1 text-sm text-muted">
            Signed in as {user.displayName}. Favorites, My Picks, and Watchlist stay with this account on this browser/device.
          </p>
        </div>
        <button type="button" onClick={logout} className="rounded-full bg-surface-2 px-3 py-1.5 text-sm">
          Log Out
        </button>
      </div>
      <div className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">Preferences</h2>
        <p className="mt-1 text-xs text-muted">Preferred sportsbook is saved on this device and used for picks and odds.</p>
        <div className="mt-3">
          <SportsbookFilter />
        </div>
      </div>
      <FavoritesPicker />
      <Link href="/insights" className="inline-flex rounded-full bg-gold px-4 py-2 text-sm font-semibold text-bg">
        Open For You insights
      </Link>
    </div>
  );
}
