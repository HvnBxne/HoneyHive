export function LiveBadge({ label = "LIVE" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-miss/15 px-2 py-0.5 text-[10px] font-bold tracking-wide text-miss">
      <span className="live-pulse">●</span>
      {label}
    </span>
  );
}
