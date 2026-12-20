import { LineSourceBadge, ProvenanceBadge } from "./Badges";
import type { AskAnswer } from "@/lib/ask-types";

function highlight(text: string) {
  const parts = text.split(/(\d+(?:\.\d+)?)/g);
  return parts.map((part, index) =>
    /^\d/.test(part) ? (
      <strong key={`${part}-${index}`} className="font-semibold text-honey">
        {part}
      </strong>
    ) : (
      <span key={`${part}-${index}`}>{part}</span>
    ),
  );
}

export function HeroAnswer({ answer }: { answer: AskAnswer }) {
  const color = answer.emblem?.color ? `#${answer.emblem.color.replace("#", "")}` : "#3a2a08";
  return (
    <section className="overflow-hidden rounded-3xl border border-white/10" style={{ background: `linear-gradient(135deg, ${color}cc, #17191e 72%)` }}>
      <div className="flex items-start gap-3 p-4 sm:p-5">
        {answer.emblem?.image || answer.emblem?.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={answer.emblem.image || answer.emblem.logo} alt="" className="h-12 w-12 shrink-0 rounded-full bg-black/20 object-contain" />
        ) : (
          <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-black/25 text-xs font-bold">
            {(answer.emblem?.name || answer.league).slice(0, 3).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {answer.source === "statmuse" ? (
              <LineSourceBadge label="LIVE · StatMuse" />
            ) : (
              <ProvenanceBadge provenance={answer.provenance} />
            )}
          </div>
          <p className="text-lg font-semibold leading-7 text-white sm:text-xl">{highlight(answer.answer)}</p>
          {answer.callout ? <p className="mt-2 text-sm text-honey">{answer.callout}</p> : null}
        </div>
      </div>
    </section>
  );
}
