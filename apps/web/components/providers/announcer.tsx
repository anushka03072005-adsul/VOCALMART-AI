"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { usePreferences } from "./preferences";

type Politeness = "polite" | "assertive";

interface AnnounceOptions {
  politeness?: Politeness;
  /** Speak even if spoken feedback is off (e.g. the user pressed "Listen"). */
  forceSpeak?: boolean;
}

interface SpeakOptions {
  onStart?: () => void;
  onEnd?: () => void;
}

interface Ctx {
  announce: (message: string, options?: AnnounceOptions) => void;
  speak: (text: string, options?: SpeakOptions) => void;
  stopSpeaking: () => void;
  /**
   * While the voice assistant is running it takes over announcements, so the
   * user hears one voice instead of the assistant and the page talking over each other.
   */
  setAssistantSink: (sink: ((message: string) => void) | null) => void;
}

const AnnouncerContext = createContext<Ctx | null>(null);

/** Prefer an Indian English voice, then any English one. */
function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang === "en-IN") ??
    voices.find((v) => v.lang.startsWith("en") && /natural|online/i.test(v.name)) ??
    voices.find((v) => v.lang.startsWith("en"))
  );
}

export function AnnouncerProvider({ children }: { children: React.ReactNode }) {
  const { prefs } = usePreferences();
  const [polite, setPolite] = useState("");
  const [assertive, setAssertive] = useState("");
  const toggle = useRef(false);
  const sink = useRef<((message: string) => void) | null>(null);
  // Keep a reference so Chrome doesn't garbage-collect the utterance mid-sentence
  // (which silently drops its "end" event).
  const current = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    // Voices load asynchronously in Chrome.
    window.speechSynthesis.getVoices();
  }, []);

  const speak = useCallback(
    (text: string, options: SpeakOptions = {}) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        options.onEnd?.();
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = prefs.speechRate;
      utterance.lang = "en-IN";
      const voice = pickVoice();
      if (voice) utterance.voice = voice;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (current.current === utterance) current.current = null;
        options.onEnd?.();
      };
      utterance.onstart = () => options.onStart?.();
      utterance.onend = finish;
      utterance.onerror = finish;
      current.current = utterance;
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
      if (sink.current) {
        sink.current(message);
        return;
      }
      // Alternate a zero-width suffix so repeating the same message is re-announced.
      toggle.current = !toggle.current;
      const text = message + (toggle.current ? "​" : "");
      if (options.politeness === "assertive") setAssertive(text);
      else setPolite(text);
      if (prefs.speechFeedback || options.forceSpeak) speak(message);
    },
    [prefs.speechFeedback, speak],
  );

  const setAssistantSink = useCallback((next: ((message: string) => void) | null) => {
    sink.current = next;
  }, []);

  return (
    <AnnouncerContext value={{ announce, speak, stopSpeaking, setAssistantSink }}>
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
