"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "./AuthProvider";

export function AuthModal() {
  const { authOpen, authMode, closeAuth, login, signup, openAuth, cloudEnabled } = useAuth();
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!authOpen) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (authMode === "signup") {
        await signup({ displayName, username, password });
        router.push("/account?setup=1");
      } else {
        await login(username, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-3 sm:items-center">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-surface p-5 shadow-2xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">
              {authMode === "signup" ? "Create Account" : "Sign In"}
            </h2>
            <p className="mt-1 text-xs text-muted">
              {cloudEnabled
                ? "Sign in to keep favorites, picks, and your sportsbook on every phone and computer."
                : "Accounts are saved on this browser/device. Connect cloud sync to use the same sign-in on another phone or computer."}
            </p>
          </div>
          <button type="button" className="text-sm text-muted" onClick={closeAuth}>
            Close
          </button>
        </div>
        <form onSubmit={submit} className="space-y-2">
          {authMode === "signup" && (
            <input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Display name"
              className="w-full rounded-xl bg-surface-2 px-3 py-2"
            />
          )}
          <input
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Email or username"
            className="w-full rounded-xl bg-surface-2 px-3 py-2"
          />
          <input
            required
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="w-full rounded-xl bg-surface-2 px-3 py-2"
          />
          {error && <p className="text-sm text-miss">{error}</p>}
          <button type="submit" disabled={busy} className="w-full rounded-full bg-gold px-4 py-2 font-semibold text-bg">
            {busy ? "Please wait…" : authMode === "signup" ? "Create Account" : "Log In"}
          </button>
        </form>
        <p className="mt-3 text-center text-sm text-muted">
          {authMode === "signup" ? "Already have an account?" : "New to HoneyHive?"}{" "}
          <button
            type="button"
            className="text-gold"
            onClick={() => openAuth(authMode === "signup" ? "login" : "signup")}
          >
            {authMode === "signup" ? "Log In" : "Create Account"}
          </button>
        </p>
        {authMode === "login" && (
          <p className="mt-3 text-center text-xs text-muted">
            <Link href="/admin" className="inline-flex min-h-10 items-center px-3 text-muted underline-offset-2 hover:text-honey hover:underline" onClick={closeAuth}>
              Owner Sign In
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
