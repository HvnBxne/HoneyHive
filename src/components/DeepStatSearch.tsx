import Link from "next/link";

export function DeepStatSearch({
  league,
  query,
  label = "Deep Stat Search",
}: {
  league: string;
  query: string;
  label?: string;
}) {
  const href = `/ask?league=${encodeURIComponent(league)}&q=${encodeURIComponent(query)}`;
  return (
    <Link
      href={href}
      className="inline-flex items-center rounded-full border border-gold/40 bg-gold/10 px-3 py-1.5 text-xs font-semibold text-honey"
    >
      {label}
    </Link>
  );
}
