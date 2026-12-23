"use client";

import { useEffect } from "react";
import type { Provenance, SplitSignal } from "@/lib/types";
import { cls } from "@/lib/client";
import { signalTermId, type TermId } from "@/lib/glossary";
import { noteSport } from "@/lib/traffic-client";
import { InfoTip } from "./InfoTip";

function provenanceTerm(kind: Provenance["kind"]): TermId {
  if (kind === "LIVE") return "live";
  if (kind === "MODEL") return "model";
  return "user";
}

export function ProvenanceBadge({ provenance }: { provenance?: Provenance | null }) {
  if (!provenance) return null;
  const styles =
    provenance.kind === "LIVE"
      ? "border-gold text-gold"
      : provenance.kind === "MODEL"
        ? "border-dashed border-amber text-amber"
        : "border-muted text-muted";
  return (
    <span className="inline-flex max-w-full items-center gap-1">
      <span
        title={provenance.note || `${provenance.kind} · ${provenance.source}`}
        className={cls("inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide", styles)}
      >
        {provenance.kind === "LIVE" ? "Live" : provenance.kind === "MODEL" ? "Model" : "You"}
        <span className="ml-1 truncate font-normal opacity-80">{provenance.source}</span>
      </span>
      <InfoTip term={provenanceTerm(provenance.kind)} compact />
    </span>
  );
}

export function LineSourceBadge({ label }: { label?: string | null }) {
  if (!label) return null;
  return (
    <span className="inline-flex max-w-full items-center gap-1">
      <span
        title={label}
        className="inline-flex max-w-full items-center rounded-full border border-gold px-2 py-0.5 text-[10px] font-semibold tracking-wide text-gold"
      >
        <span className="truncate">{label}</span>
      </span>
      <InfoTip term="live" compact />
    </span>
  );
}

export function SignalBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex max-w-full rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-honey">
      {label}
    </span>
  );
}

export function SignalBadgeTip({ signal }: { signal: SplitSignal }) {
  const term = signalTermId(signal.type);
  return (
    <span className="inline-flex max-w-full items-center gap-1">
      <SignalBadge label={signal.label} />
      {term ? <InfoTip term={term} text={signal.detail} label={signal.label} compact /> : null}
    </span>
  );
}

export function LeaguePills({
  value,
  onChange,
}: {
  value: string;
  onChange: (league: string) => void;
}) {
  const leagues = [
    { id: "ncaaf", label: "NCAAF" },
    { id: "nba", label: "NBA" },
    { id: "mlb", label: "MLB" },
    { id: "nfl", label: "NFL" },
  ];
  useEffect(() => {
    noteSport(value);
  }, [value]);
  return (
    <div className="flex flex-wrap gap-2">
      {leagues.map((league) => (
        <button
          key={league.id}
          type="button"
          onClick={() => onChange(league.id)}
          className={cls(
            "rounded-full px-3 py-1.5 text-sm font-semibold transition",
            value === league.id ? "bg-gold text-bg" : "bg-surface-2 text-muted hover:text-text",
          )}
        >
          {league.label}
        </button>
      ))}
    </div>
  );
}
