import type { LeagueId } from "@/lib/types";

export function SportPageTitle({
  league,
  title,
  subtitle,
}: {
  league: LeagueId;
  title: string;
  subtitle: string;
}) {
  const sport = league.toUpperCase();
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-honey">{sport}</span>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">
          {sport} {title}
        </h1>
      </div>
      <p className="mt-1 text-sm text-muted">{subtitle}</p>
    </div>
  );
}
