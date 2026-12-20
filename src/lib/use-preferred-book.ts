"use client";

import { useSyncExternalStore } from "react";
import { loadPreferredBook, subscribePreferredBook, type PreferredBookId } from "./sportsbooks";

export function usePreferredBook(): PreferredBookId {
  return useSyncExternalStore(subscribePreferredBook, loadPreferredBook, () => "all");
}
