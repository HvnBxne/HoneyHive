"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  AUTH_EVENT,
  createAccount,
  findLocalAccount,
  getCurrentUser,
  loginAccount,
  logoutAccount,
  type PublicUser,
} from "@/lib/auth";
import { adminLogin, cloudLogin, cloudLogout, cloudSignup, hydrateCloudSession } from "@/lib/cloud-sync";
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
  cloudEnabled: boolean;
  isAdmin: boolean;
  adminConfigured: boolean;
  authOpen: boolean;
  authMode: "login" | "signup";
  openAuth: (mode?: "login" | "signup") => void;
  closeAuth: () => void;
  signup: (input: { displayName: string; username: string; password: string }) => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  ownerLogin: (username: string, password: string) => Promise<void>;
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

function adoptLocalSession(userId: string) {
  migrateGuestTracker(userId);
  migrateGuestParlay(userId);
  migrateGuestFavorites(userId);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const snapshot = useSyncExternalStore(subscribe, readSnapshot, () => SERVER_SNAPSHOT);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [ready, setReady] = useState(false);
  const [cloudEnabled, setCloudEnabled] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminConfigured, setAdminConfigured] = useState(false);

  const refresh = useCallback(() => {
    window.dispatchEvent(new Event(AUTH_EVENT));
  }, []);

  useEffect(() => {
    let cancelled = false;
    hydrateCloudSession()
      .then((data) => {
        if (cancelled) return;
        setCloudEnabled(Boolean(data.cloudEnabled));
        setIsAdmin(Boolean(data.isAdmin));
        setAdminConfigured(Boolean(data.adminConfigured));
        refresh();
      })
      .catch(() => {
        if (!cancelled) setCloudEnabled(false);
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: snapshot.user,
      favorites: snapshot.favorites,
      ready,
      cloudEnabled,
      isAdmin: isAdmin || Boolean(snapshot.user?.isAdmin),
      adminConfigured,
      authOpen,
      authMode,
      openAuth: (mode = "login") => {
        setAuthMode(mode);
        setAuthOpen(true);
      },
      closeAuth: () => setAuthOpen(false),
      signup: async (input) => {
        const cloud = await cloudSignup(input);
        if (cloud.fallback) {
          const created = await createAccount(input);
          adoptLocalSession(created.id);
        }
        refresh();
        setAuthOpen(false);
      },
      login: async (username, password) => {
        const cloud = await cloudLogin(username, password);
        if (cloud.fallback) {
          const signedIn = await loginAccount(username, password);
          adoptLocalSession(signedIn.id);
        } else if ("missing" in cloud && cloud.missing) {
          if (!findLocalAccount(username)) throw new Error(cloud.error || "That email, username, or password does not match.");
          const signedIn = await loginAccount(username, password);
          adoptLocalSession(signedIn.id);
          const migrated = await cloudSignup({
            displayName: signedIn.displayName,
            username: signedIn.username,
            password,
          });
          if (migrated.fallback) {
            refresh();
            setAuthOpen(false);
            return;
          }
        }
        refresh();
        setAuthOpen(false);
        void hydrateCloudSession().then((data) => {
          setCloudEnabled(Boolean(data.cloudEnabled));
          setIsAdmin(Boolean(data.isAdmin));
          setAdminConfigured(Boolean(data.adminConfigured));
          refresh();
        });
      },
      ownerLogin: async (username, password) => {
        await adminLogin(username, password);
        const data = await hydrateCloudSession();
        setCloudEnabled(Boolean(data.cloudEnabled));
        setIsAdmin(true);
        setAdminConfigured(Boolean(data.adminConfigured));
        refresh();
        setAuthOpen(false);
      },
      logout: () => {
        void cloudLogout();
        logoutAccount();
        setIsAdmin(false);
        refresh();
      },
      setFavorites: (next) => {
        saveFavorites(next);
        refresh();
      },
      refresh,
    }),
    [snapshot, authOpen, authMode, ready, cloudEnabled, isAdmin, adminConfigured, refresh],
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
