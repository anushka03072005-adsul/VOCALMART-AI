"use client";

import { useEffect, useRef, useState } from "react";

import { usePreferences } from "@/components/providers/preferences";
import { LANGUAGES, type Lang } from "@/lib/voice-language";

import { useAssistant } from "./assistant";
import { MicIcon } from "./voice-dock";

/**
 * The welcome screen. Browsers only let a page speak after the user has pressed
 * a key or tapped, so this asks for exactly one: any key, a tap, anywhere.
 * After that the whole visit can be hands-free.
 */
export function VoiceGate() {
  const { prefs, setPref } = usePreferences();
  const { status, start } = useAssistant();
  const [open, setOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const startButton = useRef<HTMLButtonElement>(null);

  // Preferences load from storage after mount; decide once they have.
  useEffect(() => {
    const id = setTimeout(() => setHydrated(true), 50);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const dismissed = sessionStorage.getItem("vocamart:gate-dismissed") === "1";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- decided once preferences are loaded
    setOpen(prefs.voiceAutoStart && !dismissed && status === "off");
    // Only on first decision; later status changes close it explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  useEffect(() => {
    if (!open) return;
    startButton.current?.focus();
    const begin = (e: Event) => {
      // Tab and modifier keys move around the screen; the skip buttons do their own thing.
      if (e instanceof KeyboardEvent && ["Tab", "Shift", "Alt", "Control", "Meta", "CapsLock"].includes(e.key)) return;
      if ((e.target as HTMLElement | null)?.closest("[data-gate-skip], [data-gate-lang]")) return;
      e.preventDefault();
      window.removeEventListener("keydown", begin, { capture: true });
      window.removeEventListener("pointerdown", begin, { capture: true });
      setOpen(false);
      sessionStorage.setItem("vocamart:gate-dismissed", "1");
      start();
    };
    window.addEventListener("keydown", begin, { capture: true });
    window.addEventListener("pointerdown", begin, { capture: true });
    return () => {
      window.removeEventListener("keydown", begin, { capture: true });
      window.removeEventListener("pointerdown", begin, { capture: true });
    };
  }, [open, start]);

  if (!open) return null;

  function startIn(lang: Lang) {
    setOpen(false);
    sessionStorage.setItem("vocamart:gate-dismissed", "1");
    start(lang);
  }

  function skip(remember: boolean) {
    setOpen(false);
    sessionStorage.setItem("vocamart:gate-dismissed", "1");
    if (remember) setPref("voiceAutoStart", false);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gate-title"
      aria-describedby="gate-desc"
      className="fixed inset-0 z-50 grid cursor-pointer place-items-center bg-ink/92 p-6 text-paper backdrop-blur-sm"
    >
      <div className="max-w-2xl text-center">
        <button
          ref={startButton}
          type="button"
          className="relative mx-auto grid size-40 place-items-center rounded-full focus-visible:outline-offset-8"
        >
          <span data-status="speaking" className="orb absolute inset-0" aria-hidden="true" />
          <MicIcon className="relative size-16 text-ink" />
          <span className="sr-only">Start voice shopping</span>
        </button>
        <h1 id="gate-title" className="mt-10 text-4xl font-extrabold sm:text-6xl">
          Just <span className="text-marigold">say</span> what you need.
        </h1>
        <p id="gate-desc" className="mx-auto mt-5 max-w-xl text-xl text-paper/90 sm:text-2xl">
          Press any key, or tap anywhere, to start shopping with your voice. After that, no more clicking.
        </p>
        <div role="group" aria-label="Or choose a language to start in" className="mt-8 flex flex-wrap justify-center gap-3">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              data-gate-lang
              lang={l.speech}
              aria-pressed={prefs.languageChosen && prefs.language === l.code}
              onClick={() => startIn(l.code)}
              className="h-14 min-w-36 rounded-full bg-paper px-6 text-lg font-extrabold text-ink hover:bg-marigold aria-pressed:bg-marigold"
            >
              {l.native}
              {l.code !== "en" && <span className="sr-only"> ({l.name})</span>}
            </button>
          ))}
        </div>
        <p className="mt-3 text-base text-paper/80">
          English, हिन्दी, मराठी: you can also say “change language” at any time.
        </p>
        <div className="mt-10 flex flex-wrap justify-center gap-3 text-base">
          <button
            type="button"
            data-gate-skip
            onClick={() => skip(false)}
            className="h-12 rounded-full border-2 border-paper/60 px-6 font-bold hover:border-paper"
          >
            Shop without voice
          </button>
          <button
            type="button"
            data-gate-skip
            onClick={() => skip(true)}
            className="h-12 rounded-full px-4 font-bold text-paper/80 underline underline-offset-4 hover:text-paper"
          >
            Don’t show this again
          </button>
        </div>
      </div>
    </div>
  );
}
