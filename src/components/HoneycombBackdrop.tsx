export function HoneycombBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div className="honeycomb-grid absolute inset-0" />
      <div className="honeycomb-watermark absolute inset-0">
        {Array.from({ length: 18 }).map((_, index) => (
          <span key={index}>HvnBxne X WicksPicks</span>
        ))}
      </div>
    </div>
  );
}

export function CollabBadge({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex max-w-full items-center whitespace-nowrap rounded-full border border-gold/40 bg-gold/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-honey ${className}`}>
      HvnBxne X WicksPicks
    </span>
  );
}
