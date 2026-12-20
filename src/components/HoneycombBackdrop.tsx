const DRIPS = [
  { x: 83.1, y: 406.6, len: 36, wide: 7.4 },
  { x: 166.3, y: 442.6, len: 48, wide: 8.2 },
  { x: 249.4, y: 406.6, len: 32, wide: 6.8 },
  { x: 124.7, y: 478.6, len: 30, wide: 6.6 },
  { x: 207.8, y: 442.6, len: 54, wide: 8.6 },
  { x: 311.8, y: 442.6, len: 40, wide: 7.6 },
] as const;

function honeyCell(cx: number, cy: number) {
  const size = 20.4;
  const hw = (size * Math.sqrt(3)) / 2;
  return [
    [cx, cy - size],
    [cx + hw, cy - size / 2],
    [cx + hw, cy + size / 2],
    [cx, cy + size],
    [cx - hw, cy + size / 2],
    [cx - hw, cy - size / 2],
  ]
    .map((point) => point.join(","))
    .join(" ");
}

function HoneyDrip({ x, y, len, wide }: { x: number; y: number; len: number; wide: number }) {
  const tip = y + len;
  const path = [
    `M ${x - wide * 0.95} ${y - 2}`,
    `C ${x - wide * 1.15} ${y + len * 0.18}, ${x - wide * 0.95} ${y + len * 0.42}, ${x - wide * 0.55} ${y + len * 0.62}`,
    `C ${x - wide * 0.28} ${y + len * 0.78}, ${x - wide * 0.42} ${tip - 7}, ${x} ${tip}`,
    `C ${x + wide * 0.42} ${tip - 7}, ${x + wide * 0.28} ${y + len * 0.78}, ${x + wide * 0.55} ${y + len * 0.62}`,
    `C ${x + wide * 0.95} ${y + len * 0.42}, ${x + wide * 1.15} ${y + len * 0.18}, ${x + wide * 0.95} ${y - 2}`,
    `Q ${x} ${y + 3.5}, ${x - wide * 0.95} ${y - 2}`,
    "Z",
  ].join(" ");
  return (
    <g>
      <path d={path} fill="url(#honey-drip)" />
      <path
        d={`M ${x - wide * 0.35} ${y + 4} C ${x - wide * 0.55} ${y + len * 0.28}, ${x - wide * 0.28} ${y + len * 0.5}, ${x - wide * 0.12} ${y + len * 0.62}`}
        fill="none"
        stroke="rgba(255, 246, 214, 0.55)"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <ellipse cx={x} cy={tip - 1.5} rx={wide * 0.48} ry={wide * 0.42} fill="#f0a012" />
      <ellipse cx={x - wide * 0.16} cy={tip - 2.6} rx={wide * 0.16} ry={wide * 0.12} fill="rgba(255, 248, 220, 0.75)" />
    </g>
  );
}

export function HoneycombBackdrop() {
  return (
    <div aria-hidden="true" className="honeycomb-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div className="honeycomb-glow absolute inset-0" />
      <div className="honeycomb-tiles absolute inset-0" />
      <div className="honeycomb-vignette absolute inset-0" />
      <svg className="honeycomb-honey absolute inset-0 h-full w-full" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="honey-fill" x1="0" y1="0" x2="0.2" y2="1">
            <stop offset="0%" stopColor="#ffcf4d" stopOpacity="0.82" />
            <stop offset="52%" stopColor="#f59e0b" stopOpacity="0.74" />
            <stop offset="100%" stopColor="#b45309" stopOpacity="0.7" />
          </linearGradient>
          <linearGradient id="honey-drip" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffcf4d" />
            <stop offset="46%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
        </defs>
        {DRIPS.map((drip) => (
          <g key={`${drip.x}-${drip.y}`}>
            <polygon points={honeyCell(drip.x, drip.y - 22.6)} fill="url(#honey-fill)" />
            <ellipse cx={drip.x - 5} cy={drip.y - 30} rx="6.5" ry="3.4" fill="rgba(255, 246, 214, 0.42)" />
            <HoneyDrip {...drip} />
          </g>
        ))}
      </svg>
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
