"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { SportPageTitle } from "@/components/SportPageTitle";
import { api } from "@/lib/client";
import { parseLeague } from "@/lib/leagues";
import { filterTeams, type TeamDirectoryEntry } from "@/lib/team-research";
import { noteSport } from "@/lib/traffic-client";
import { useLoad } from "@/lib/use-load";

function TeamsPage() {
  const params = useSearchParams();
  const league = parseLeague(params.get("league"));
  const [query, setQuery] = useState("");
  const { data, error, loading } = useLoad(`teams:${league}`, () =>
    api<{ teams: TeamDirectoryEntry[] }>(`/api/team-research?league=${league}`),
  );
  const teams = useMemo(() => filterTeams(data?.teams ?? [], query), [data, query]);

  useEffect(() => {
    noteSport(league);
  }, [league]);

  return (
    <div className="space-y-4">
      <SportPageTitle league={league} title="Teams" subtitle="Search any team, then open Offense and Defense to research the roster." />
      <label className="block">
        <span className="sr-only">Search teams</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search teams"
          className="min-h-11 w-full rounded-2xl border border-white/10 bg-surface px-3 text-sm outline-none ring-gold/40 focus:ring-2"
        />
      </label>
      {loading ? <div className="text-sm text-muted">Loading teams…</div> : null}
      {error ? <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Teams unavailable. {error}</div> : null}
      {!loading && !error && teams.length === 0 ? (
        <div className="rounded-2xl bg-surface p-4 text-sm text-muted">No teams match that search.</div>
      ) : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {teams.map((team) => (
          <Link
            key={team.id}
            href={`/teams/${league}/${team.id}`}
            className="flex min-h-[5.5rem] items-center gap-2 rounded-2xl border border-white/5 bg-surface p-3"
          >
            {team.logo ? (
              // ESPN team logos come from the public standings and teams feeds.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={team.logo} alt="" width={36} height={36} className="h-9 w-9 shrink-0 object-contain" />
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xs font-bold text-honey">
                {team.abbr.slice(0, 3)}
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{team.shortName || team.name}</span>
              <span className="block text-xs text-muted">
                {team.abbr}
                {team.record ? ` · ${team.record}` : ""}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function TeamsRoute() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading teams…</div>}>
      <TeamsPage />
    </Suspense>
  );
}
