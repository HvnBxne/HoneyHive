import { marketLabel } from "./glossary";
import type { SplitSignal } from "./types";

export function uniqueSignals(signals: SplitSignal[]) {
  const grouped = new Map<string, SplitSignal>();
  for (const signal of signals) {
    const market = marketLabel(signal.market);
    const existing = grouped.get(signal.type);
    if (!existing) {
      grouped.set(signal.type, {
        ...signal,
        label: `${signal.label} · ${market}`,
        detail: signal.detail,
      });
      continue;
    }
    if (!existing.label.includes(market)) {
      existing.label = `${existing.label}, ${market}`;
    }
    existing.detail = `${existing.detail} ${signal.detail}`;
  }
  return [...grouped.values()];
}
