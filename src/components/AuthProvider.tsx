"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore } from "react";
import {
  AUTH_EVENT,
  createAccount,
  getCurrentUser,
  loginAccount,
  logoutAccount,
  type PublicUser,
} from "@/lib/auth";
import { FAVORITES_EVENT, hasFavorites, loadFavorites, migrateGuestFavorites, saveFavorites } from "@/lib/favorites";
import { migrateGuestParlay } from "@/lib/parlay";
import { migrateGuestTracker } from "@/lib/user-store";
import type { Favorites } from "@/lib/types";

type AuthSnapshot = {
  user: PublicUser | null;
  favorites: Favorites;
};

type AuthContextValue = {
  user: PublicUser | null;
  favorites: Favorites;
  ready: boolean;
  authOpen: boolean;
  authMode: "login" | "signup";
  openAuth: (mode?: "login" | "signup") => void;
  closeAuth: () => void;
  signup: (input: { displayName: string; username: string; password: string }) => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  setFavorites: (favorites: Favorites) => void;
  refresh: () => void;
};

const EMPTY_FAVORITES: Favorites = { sports: [], teams: [], players: [] };
const SERVER_SNAPSHOT: AuthSnapshot = { user: null, favorites: EMPTY_FAVORITES };

const AuthContext = createContext<AuthContextValue | null>(null);

let cachedSnapshot: AuthSnapshot = SERVER_SNAPSHOT;
let cachedKey = "";

function readSnapshot(): AuthSnapshot {
  const user = getCurrentUser();
  const favorites = loadFavorites();
  const key = JSON.stringify({ user, favorites });
  if (key === cachedKey) return cachedSnapshot;
  cachedKey = key;
  cachedSnapshot = { user, favorites };
  return cachedSnapshot;
}

function subscribe(onStoreChange: () => void) {
  window.addEventListener(AUTH_EVENT, onStoreChange);
  window.addEventListener(FAVORITES_EVENT, onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    window.removeEventListener(AUTH_EVENT, onStoreChange);
    window.removeEventListener(FAVORITES_EVENT, onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const snapshot = useSyncExternalStore(subscribe, readSnapshot, () => SERVER_SNAPSHOT);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");

  const refresh = useCallback(() => {
    window.dispatchEvent(new Event(AUTH_EVENT));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: snapshot.user,
      favorites: snapshot.favorites,
      ready: true,
      authOpen,
      authMode,
      openAuth: (mode = "login") => {
        setAuthMode(mode);
        setAuthOpen(true);
      },
      closeAuth: () => setAuthOpen(false),
      signup: async (input) => {
        const created = await createAccount(input);
        migrateGuestTracker(created.id);
        migrateGuestParlay(created.id);
        migrateGuestFavorites(created.id);
        refresh();
        setAuthOpen(false);
      },
      login: async (username, password) => {
        const signedIn = await loginAccount(username, password);
        migrateGuestTracker(signedIn.id);
        migrateGuestParlay(signedIn.id);
        migrateGuestFavorites(signedIn.id);
        refresh();
        setAuthOpen(false);
      },
      logout: () => {
        logoutAccount();
        refresh();
      },
      setFavorites: (next) => {
        saveFavorites(next);
        refresh();
      },
      refresh,
    }),
    [snapshot, authOpen, authMode, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

export function useHasFavorites() {
  const { favorites } = useAuth();
  return hasFavorites(favorites);
}
