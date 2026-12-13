"use client";

import { useAssistant } from "./assistant";

/** An example voice command; pressing it runs the command as if it were spoken. */
export function SayChip({ phrase, className = "" }: { phrase: string; className?: string }) {
  const { submit } = useAssistant();
  return (
    <button
      type="button"
      onClick={() => submit(phrase)}
      className={`bubble sticker-hover px-4 py-2.5 text-left font-bold ${className}`}
    >
      <span className="sr-only">Try saying: </span>“{phrase}”
    </button>
  );
}
