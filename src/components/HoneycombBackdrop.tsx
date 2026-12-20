const DRIPS = [
  { x: 62.4, y: 442.6, len: 26, wide: 5.8 },
  { x: 332.6, y: 334.6, len: 22, wide: 5.4 },
  { x: 270.2, y: 442.6, len: 28, wide: 6 },
  { x: 83.1, y: 550.6, len: 24, wide: 5.6 },
] as const;

function honeyCell(cx: number, cy: number) {
  const size = 18.6;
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
    `M ${x - wide * 0.9} ${y - 1.5}`,
    `C ${x - wide * 1.05} ${y + len * 0.22}, ${x - wide * 0.8} ${y + len * 0.48}, ${x - wide * 0.42} ${y + len * 0.68}`,
    `C ${x - wide * 0.2} ${y + len * 0.82}, ${x - wide * 0.34} ${tip - 6}, ${x} ${tip}`,
    `C ${x + wide * 0.34} ${tip - 6}, ${x + wide * 0.2} ${y + len * 0.82}, ${x + wide * 0.42} ${y + len * 0.68}`,
    `C ${x + wide * 0.8} ${y + len * 0.48}, ${x + wide * 1.05} ${y + len * 0.22}, ${x + wide * 0.9} ${y - 1.5}`,
    `Q ${x} ${y + 2.8}, ${x - wide * 0.9} ${y - 1.5}`,
    "Z",
  ].join(" ");
  return (
    <g opacity="0.58">
      <path d={path} fill="url(#honey-drip)" />
      <path
        d={`M ${x - wide * 0.28} ${y + 3} C ${x - wide * 0.42} ${y + len * 0.3}, ${x - wide * 0.18} ${y + len * 0.52}, ${x - 0.6} ${y + len * 0.64}`}
        fill="none"
        stroke="rgba(255, 246, 214, 0.38)"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      <ellipse cx={x} cy={tip - 1.2} rx={wide * 0.42} ry={wide * 0.36} fill="#f0a012" opacity="0.7" />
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
          <linearGradient id="honey-fill" x1="0" y1="0" x2="0.15" y2="1">
            <stop offset="0%" stopColor="#ffcf4d" stopOpacity="0.42" />
            <stop offset="55%" stopColor="#f59e0b" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#b45309" stopOpacity="0.28" />
          </linearGradient>
          <linearGradient id="honey-drip" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffcf4d" stopOpacity="0.72" />
            <stop offset="50%" stopColor="#f59e0b" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#b45309" stopOpacity="0.5" />
          </linearGradient>
        </defs>
        {DRIPS.map((drip) => (
          <g key={`${drip.x}-${drip.y}`}>
            <polygon points={honeyCell(drip.x, drip.y - 22.6)} fill="url(#honey-fill)" />
            <ellipse cx={drip.x - 4} cy={drip.y - 28} rx="5" ry="2.6" fill="rgba(255, 246, 214, 0.22)" />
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
