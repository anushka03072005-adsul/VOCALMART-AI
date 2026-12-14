"use client";

import { useAssistant } from "./assistant";

/** An example voice command; pressing it runs the command as if it were spoken. */
export function SayChip({ phrase, className = "" }: { phrase: string; className?: string }) {
  const { submit } = useAssistant();
  return (
    <button
      type="button"
      onClick={() => submit(phrase)}
      className={`bubble bg-white px-3.5 py-2 text-left text-sm font-semibold text-ink shadow-sm hover:bg-[#fff6e0] ${className}`}
    >
      <span className="sr-only">Try saying: </span>“{phrase}”
    </button>
  );
}
