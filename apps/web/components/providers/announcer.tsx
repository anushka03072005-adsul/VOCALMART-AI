"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";

import { usePreferences } from "./preferences";

type Politeness = "polite" | "assertive";

interface AnnounceOptions {
  politeness?: Politeness;
  /** Speak even if spoken feedback is off (e.g. the user pressed "Listen"). */
  forceSpeak?: boolean;
}

interface Ctx {
  announce: (message: string, options?: AnnounceOptions) => void;
  speak: (text: string) => void;
  stopSpeaking: () => void;
}

const AnnouncerContext = createContext<Ctx | null>(null);

export function AnnouncerProvider({ children }: { children: React.ReactNode }) {
  const { prefs } = usePreferences();
  const [polite, setPolite] = useState("");
  const [assertive, setAssertive] = useState("");
  const toggle = useRef(false);

  const speak = useCallback(
    (text: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = prefs.speechRate;
      utterance.lang = "en-IN";
      window.speechSynthesis.speak(utterance);
    },
    [prefs.speechRate],
  );

  const stopSpeaking = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const announce = useCallback(
    (message: string, options: AnnounceOptions = {}) => {
      // Alternate a zero-width suffix so repeating the same message is re-announced.
      toggle.current = !toggle.current;
      const text = message + (toggle.current ? "\u200B" : "");
      if (options.politeness === "assertive") setAssertive(text);
      else setPolite(text);
      if (prefs.speechFeedback || options.forceSpeak) speak(message);
    },
    [prefs.speechFeedback, speak],
  );

  return (
    <AnnouncerContext value={{ announce, speak, stopSpeaking }}>
      {children}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {polite}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {assertive}
      </div>
    </AnnouncerContext>
  );
}

export function useAnnouncer() {
  const ctx = useContext(AnnouncerContext);
  if (!ctx) throw new Error("useAnnouncer must be used inside AnnouncerProvider");
  return ctx;
}
