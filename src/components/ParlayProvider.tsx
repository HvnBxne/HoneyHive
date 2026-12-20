"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore } from "react";
import {
  clearParlay,
  combinedParlay,
  loadParlayLegs,
  removeParlayLeg,
  subscribeParlay,
  addParlayLegs,
  toggleParlayLeg,
  type ParlayLeg,
} from "@/lib/parlay";

type ParlayContextValue = {
  legs: ParlayLeg[];
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: (leg: ParlayLeg) => void;
  addLegs: (legs: ParlayLeg[]) => void;
  remove: (id: string) => void;
  clear: () => void;
  has: (id: string) => boolean;
  combined: ReturnType<typeof combinedParlay>;
};

const ParlayContext = createContext<ParlayContextValue | null>(null);
const EMPTY: ParlayLeg[] = [];

function getSnapshot() {
  return JSON.stringify(loadParlayLegs());
}

function getServerSnapshot() {
  return "[]";
}

export function ParlayProvider({ children }: { children: React.ReactNode }) {
  const raw = useSyncExternalStore(subscribeParlay, getSnapshot, getServerSnapshot);
  const legs = useMemo(() => {
    try {
      const parsed = JSON.parse(raw) as ParlayLeg[];
      return Array.isArray(parsed) ? parsed : EMPTY;
    } catch {
      return EMPTY;
    }
  }, [raw]);
  const [open, setOpen] = useState(false);
  const toggle = useCallback((leg: ParlayLeg) => toggleParlayLeg(leg), []);
  const addLegs = useCallback((incoming: ParlayLeg[]) => {
    addParlayLegs(incoming);
  }, []);
  const remove = useCallback((id: string) => removeParlayLeg(id), []);
  const clear = useCallback(() => clearParlay(), []);
  const has = useCallback((id: string) => legs.some((leg) => leg.id === id), [legs]);
  const combined = useMemo(() => combinedParlay(legs), [legs]);

  return (
    <ParlayContext.Provider value={{ legs, open, setOpen, toggle, addLegs, remove, clear, has, combined }}>
      {children}
    </ParlayContext.Provider>
  );
}

export function useParlay() {
  const ctx = useContext(ParlayContext);
  if (!ctx) throw new Error("useParlay must be used within ParlayProvider");
  return ctx;
}
