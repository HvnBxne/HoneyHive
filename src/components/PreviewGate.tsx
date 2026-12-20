"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { HoneyLogo } from "./Logo";
import { useAuth } from "./AuthProvider";

const PREVIEW_MS = 15_000;
const PREVIEW_KEY = "honeyhive-preview-started";

function readStoredStart() {
  if (typeof window === "undefined") return null;
  try {
    const started = Number(window.sessionStorage.getItem(PREVIEW_KEY));
    if (Number.isFinite(started) && started > 0 && started <= Date.now() + 1000) return started;
  } catch {
    // sessionStorage can be unavailable in strict privacy modes.
  }
  return null;
}

function ensurePreviewStart() {
  const existing = readStoredStart();
  if (existing != null) return existing;
  const started = Date.now();
  try {
    window.sessionStorage.setItem(PREVIEW_KEY, String(started));
  } catch {
    // The timer still runs for this page view if storage is blocked.
  }
  return started;
}

function clearPreviewStart() {
  try {
    window.sessionStorage.removeItem(PREVIEW_KEY);
  } catch {
    // Ignore storage failures; the signed-in session already lifts the gate.
  }
}

function previewExpired() {
  const started = readStoredStart();
  return started != null && Date.now() - started >= PREVIEW_MS;
}

export function PreviewGate() {
  const pathname = usePathname();
  const { user, isAdmin, ready, login, signup, cloudEnabled } = useAuth();
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const onAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const signedIn = Boolean(user) || isAdmin;
  const locked = ready && !signedIn && !onAdmin && previewExpired();

  useEffect(() => {
    if (!ready) return;
    if (signedIn) {
      clearPreviewStart();
      return;
    }
    if (onAdmin) return;

    const started = ensurePreviewStart();
    const remaining = PREVIEW_MS - (Date.now() - started);
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setTick((value) => value + 1), remaining);
    return () => window.clearTimeout(timer);
  }, [ready, signedIn, onAdmin]);

  useEffect(() => {
    if (!locked) return;
    const scrollY = window.scrollY;
    const { body, documentElement } = document;
    const previous = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      htmlOverflow: documentElement.style.overflow,
    };
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    documentElement.style.overflow = "hidden";

    function blockEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("keydown", blockEscape, true);
    const focusTimer = window.setTimeout(() => firstFieldRef.current?.focus(), 30);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", blockEscape, true);
      body.style.overflow = previous.overflow;
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.width = previous.width;
      documentElement.style.overflow = previous.htmlOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [locked]);

  if (!locked) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "signup") await signup({ displayName, username, password });
      else await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-3 backdrop-blur-md sm:items-center sm:p-6"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[min(92vh,720px)] w-full max-w-md overflow-y-auto rounded-3xl border border-gold/30 bg-surface p-5 shadow-[0_0_40px_rgba(245,179,1,0.18)] sm:p-6"
      >
        <div className="flex justify-center">
          <HoneyLogo />
        </div>
        <h2 id={titleId} className="mt-4 text-center font-[family-name:var(--font-space)] text-2xl font-semibold tracking-tight text-text">
          Create a free account or sign in to keep viewing HoneyHive
        </h2>
        <p className="mt-2 text-center text-sm leading-6 text-muted">
          It&apos;s free, and it saves your picks and parlays so you can pick up where you left off.
        </p>
        {cloudEnabled ? (
          <p className="mt-2 text-center text-xs font-semibold text-honey">Cloud sync keeps the same account on every device.</p>
        ) : null}

        <div className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-surface-2 p-1">
          <button
            type="button"
            className={`rounded-full px-3 py-2 text-sm font-semibold ${mode === "signup" ? "bg-gold text-bg" : "text-muted"}`}
            onClick={() => {
              setMode("signup");
              setError("");
            }}
          >
            Create Account
          </button>
          <button
            type="button"
            className={`rounded-full px-3 py-2 text-sm font-semibold ${mode === "login" ? "bg-gold text-bg" : "text-muted"}`}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            Sign In
          </button>
        </div>

        <form onSubmit={submit} className="mt-4 space-y-2">
          {mode === "signup" ? (
            <input
              ref={firstFieldRef}
              required
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="Display name"
              autoComplete="name"
              className="w-full rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-text outline-none ring-gold/40 focus:ring-2"
            />
          ) : null}
          <input
            ref={mode === "login" ? firstFieldRef : undefined}
            required
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="Email or username"
            autoComplete="username"
            className="w-full rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-text outline-none ring-gold/40 focus:ring-2"
          />
          <input
            required
            type="password"
            minLength={mode === "signup" ? 6 : undefined}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            className="w-full rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-text outline-none ring-gold/40 focus:ring-2"
          />
          {error ? <p className="text-sm text-miss">{error}</p> : null}
          <button type="submit" disabled={busy} className="w-full rounded-full bg-gold px-4 py-2.5 text-sm font-bold text-bg disabled:opacity-60">
            {busy ? "Please wait…" : mode === "signup" ? "Create Account" : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}
