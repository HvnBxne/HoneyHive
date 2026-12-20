"use client";

import Link from "next/link";
import { useState } from "react";
import { FavoritesPicker } from "@/components/FavoritesPicker";
import { OwnerPanel } from "@/components/OwnerPanel";
import { SportsbookFilter } from "@/components/SportsbookFilter";
import { useAuth } from "@/components/AuthProvider";
import { exportSyncCode, importSyncCode } from "@/lib/cloud-sync";

function SyncBackup() {
  const { refresh } = useAuth();
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");

  async function copyCode() {
    const next = exportSyncCode();
    setCode(next);
    try {
      await navigator.clipboard.writeText(next);
      setNote("Sync code copied. Paste it on another device to load this backup.");
    } catch {
      setNote("Copy the sync code below and paste it on the other device.");
    }
  }

  function loadCode() {
    try {
      importSyncCode(code);
      refresh();
      setNote("Sync code loaded. Favorites, picks, and watchlist from that backup are now on this device.");
    } catch {
      setNote("That sync code could not be read. Copy a fresh code and try again.");
    }
  }

  return (
    <div className="rounded-2xl border border-white/5 bg-surface p-4">
      <h2 className="font-semibold">Manual sync backup</h2>
      <p className="mt-1 text-xs text-muted">
        Copy a sync code from this device, then load it on another phone or computer if cloud sync is not connected yet.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => void copyCode()} className="rounded-full bg-surface-2 px-3 py-1.5 text-sm">
          Copy Sync Code
        </button>
        <button type="button" onClick={loadCode} className="rounded-full bg-surface-2 px-3 py-1.5 text-sm">
          Load Sync Code
        </button>
      </div>
      <textarea
        value={code}
        onChange={(event) => setCode(event.target.value)}
        placeholder="Paste a sync code here"
        className="mt-3 min-h-20 w-full rounded-xl bg-surface-2 px-3 py-2 text-xs"
      />
      {note && <p className="mt-2 text-xs text-muted">{note}</p>}
    </div>
  );
}

export default function AccountPage() {
  const { user, openAuth, logout, cloudEnabled, isAdmin } = useAuth();

  if (!user) {
    return (
      <div className="space-y-4">
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Account & Favorites</h1>
        <p className="text-sm text-muted">
          Sign in to save favorite sports, teams, and players, then open a For You insights feed.
        </p>
        {cloudEnabled ? (
          <p className="text-xs text-honey">Cloud Sync Active. Sign in on any device with the same email or username.</p>
        ) : (
          <p className="text-xs text-muted">Connect a free Upstash Redis store in Vercel Storage to sync sign-ins across devices.</p>
        )}
        <div className="rounded-2xl border border-white/5 bg-surface p-4">
          <h2 className="font-semibold">Preferences</h2>
          <p className="mt-1 text-xs text-muted">Preferred sportsbook is saved on this device and used for picks and odds.</p>
          <div className="mt-3">
            <SportsbookFilter />
          </div>
        </div>
        {!cloudEnabled && <SyncBackup />}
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
            Signed in as {user.displayName}.{" "}
            {cloudEnabled
              ? "Favorites, My Picks, Watchlist, and your sportsbook sync to this account on every device."
              : "Favorites, My Picks, and Watchlist stay with this account on this browser/device."}
          </p>
          {cloudEnabled ? (
            <p className="mt-2 text-xs font-semibold text-honey">Cloud Sync Active</p>
          ) : (
            <p className="mt-2 text-xs text-muted">Connect a free Upstash Redis store in Vercel Storage to sync sign-ins across devices.</p>
          )}
        </div>
        <button type="button" onClick={logout} className="rounded-full bg-surface-2 px-3 py-1.5 text-sm">
          Log Out
        </button>
      </div>
      <div className="rounded-2xl border border-white/5 bg-surface p-4">
        <h2 className="font-semibold">Preferences</h2>
        <p className="mt-1 text-xs text-muted">
          {cloudEnabled ? "Preferred sportsbook syncs with this account." : "Preferred sportsbook is saved on this device and used for picks and odds."}
        </p>
        <div className="mt-3">
          <SportsbookFilter />
        </div>
      </div>
      {!cloudEnabled && <SyncBackup />}
      {isAdmin && (
        <div className="rounded-2xl border border-white/5 bg-surface p-4">
          <OwnerPanel compact />
        </div>
      )}
      <FavoritesPicker />
      <Link href="/insights" className="inline-flex rounded-full bg-gold px-4 py-2 text-sm font-semibold text-bg">
        Open For You insights
      </Link>
    </div>
  );
}
