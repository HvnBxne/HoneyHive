export function HoneyMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <polygon points="32,3 58,18 58,46 32,61 6,46 6,18" fill="#F5B301" />
      <polygon points="32,12 50,22 50,42 32,52 14,42 14,22" fill="#0E0F12" />
      <polygon points="22,24 32,18 42,24 42,36 32,42 22,36" fill="#FF8A00" />
      <path d="M27 26h4v12h-4zm6 0h4v12h-4z" fill="#0E0F12" />
    </svg>
  );
}

export function HoneyLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`flex items-center ${compact ? "gap-1.5" : "gap-2"}`}>
      <HoneyMark size={compact ? 26 : 32} />
      <div className="leading-tight">
        <div className={`font-[family-name:var(--font-space)] font-semibold tracking-tight text-gold ${compact ? "text-[15px]" : "text-lg"}`}>
          HoneyHive
        </div>
        <div className={`text-honey ${compact ? "text-[9px]" : "text-[10px] sm:text-[11px]"}`}>HvnBxne X WicksPicks</div>
      </div>
    </div>
  );
}
