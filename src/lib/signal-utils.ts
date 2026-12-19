import type { SplitSignal } from "./types";

export function uniqueSignals(signals: SplitSignal[]) {
  const grouped = new Map<string, SplitSignal>();
  for (const signal of signals) {
    const existing = grouped.get(signal.type);
    if (!existing) {
      grouped.set(signal.type, {
        ...signal,
        label: `${signal.label} · ${signal.market}`,
        detail: signal.detail,
      });
      continue;
    }
    if (!existing.label.includes(signal.market)) {
      existing.label = `${existing.label}, ${signal.market}`;
    }
    existing.detail = `${existing.detail} ${signal.detail}`;
  }
  return [...grouped.values()];
}
