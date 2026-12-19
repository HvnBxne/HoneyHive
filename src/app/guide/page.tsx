import { TermLabel } from "@/components/InfoTip";
import { GUIDE_SECTIONS, TERMS } from "@/lib/glossary";

export default function GuidePage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Terms Guide</h1>
        <p className="mt-1 text-sm text-muted">
          A plain-English cheat sheet for the research words used in HoneyHive. Tap any ? on the site for the same one-sentence explanation.
        </p>
      </div>
      {GUIDE_SECTIONS.map((section) => (
        <section key={section.title} className="rounded-2xl border border-white/5 bg-surface p-4">
          <h2 className="mb-3 font-semibold">{section.title}</h2>
          <div className="space-y-3">
            {section.ids.map((id) => (
              <div key={id} className="border-b border-white/5 pb-3 last:border-b-0 last:pb-0">
                <div className="text-sm font-semibold text-gold">
                  <TermLabel term={id}>{TERMS[id].label}</TermLabel>
                </div>
                <p className="mt-1 text-sm text-muted">{TERMS[id].text}</p>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
