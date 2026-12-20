"use client";

import { useEffect, useId, useRef, useState } from "react";
import { TERMS, type TermId } from "@/lib/glossary";
import { cls } from "@/lib/client";

export function InfoTip({
  term,
  text,
  label,
  compact = false,
}: {
  term?: TermId;
  text?: string;
  label?: string;
  compact?: boolean;
}) {
  const copy = text ?? (term ? TERMS[term].text : "");
  const name = label ?? (term ? TERMS[term].label : "this term");
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const id = useId();
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        setPinned(false);
      }
    }
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setPinned(false);
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  if (!copy) return null;

  return (
    <span ref={rootRef} className="relative inline-flex align-middle">
      <button
        type="button"
        aria-label={`What does ${name} mean?`}
        aria-expanded={open}
        aria-controls={id}
        className={
          compact
            ? "inline-flex h-8 min-w-8 items-center justify-center bg-transparent px-1 text-[13px] font-semibold leading-none text-gold/80 hover:text-gold"
            : "inline-flex h-11 min-w-11 items-center justify-center bg-transparent px-2 text-[15px] font-semibold leading-none text-gold/80 hover:text-gold"
        }
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (pinned) {
            setPinned(false);
            setOpen(false);
            return;
          }
          setPinned(true);
          setOpen(true);
        }}
        onMouseEnter={() => {
          if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) setOpen(true);
        }}
        onMouseLeave={() => {
          if (window.matchMedia("(hover: hover) and (pointer: fine)").matches && !pinned) setOpen(false);
        }}
      >
        ?
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Close explanation"
            className="fixed inset-0 z-[80] bg-black/40 md:hidden"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              setPinned(false);
            }}
          />
          <span
            id={id}
            role="tooltip"
            className={cls(
              "z-[90] rounded-2xl border border-white/10 bg-surface p-3 text-left text-xs leading-5 text-text shadow-xl",
              "fixed inset-x-3 bottom-28 md:absolute md:inset-auto md:left-1/2 md:top-6 md:w-64 md:-translate-x-1/2",
            )}
          >
            <span className="mb-1 block font-semibold text-gold">{name}</span>
            {copy}
          </span>
        </>
      )}
    </span>
  );
}

export function TermLabel({
  term,
  children,
  className,
  compact = false,
}: {
  term: TermId;
  children?: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <span className={cls("inline-flex items-center gap-0.5", className)}>
      <span>{children ?? TERMS[term].label}</span>
      <InfoTip term={term} compact={compact} />
    </span>
  );
}
