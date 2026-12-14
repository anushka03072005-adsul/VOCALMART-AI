"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { speechLang, type Lang } from "@/lib/voice-language";

import { usePreferences } from "./preferences";

type Politeness = "polite" | "assertive";

interface AnnounceOptions {
  politeness?: Politeness;
  /** Speak even if spoken feedback is off (e.g. the user pressed "Listen"). */
  forceSpeak?: boolean;
}

interface SpeakOptions {
  /** Speak in this language instead of the shopper's chosen one. */
  lang?: Lang;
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

/**
 * A voice for the language: an Indian English voice for English; for Hindi and
 * Marathi the natural (online) voices Edge offers, then any. Few browsers have a
 * Marathi voice, and a Hindi one reads Marathi (same script) well enough.
 */
function pickVoice(lang: Lang): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  const find = (code: string) =>
    voices.find((v) => v.lang.replace("_", "-") === code && /natural|online/i.test(v.name)) ??
    voices.find((v) => v.lang.replace("_", "-") === code);
  if (lang === "en") {
    return (
      voices.find((v) => v.lang === "en-IN") ??
      voices.find((v) => v.lang.startsWith("en") && /natural|online/i.test(v.name)) ??
      voices.find((v) => v.lang.startsWith("en"))
    );
  }
  if (lang === "mr") return find("mr-IN") ?? find("hi-IN");
  return find("hi-IN");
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
  const speakToken = useRef(0);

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
      const synth = window.speechSynthesis;
      synth.cancel();
      const token = ++speakToken.current;
      // Sentence by sentence: Chrome silently stops utterances longer than about
      // 15 seconds, and short pieces let "stop" cut in sooner.
      const lang = options.lang ?? prefs.language;
      const parts = text.match(/[^.!?।]+[.!?।]*\s*/g)?.map((x) => x.trim()).filter(Boolean) ?? [text];
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        current.current = null;
        options.onEnd?.();
      };
      const sayPart = (i: number) => {
        // Cancelled (stop, or a newer reply): whoever cancelled owns the state now,
        // so don't report the end of this one.
        if (speakToken.current !== token) return;
        if (i >= parts.length) return finish();
        const utterance = new SpeechSynthesisUtterance(parts[i]);
        utterance.rate = prefs.speechRate;
        utterance.lang = lang === "mr" && !pickVoice("mr")?.lang.startsWith("mr") ? "hi-IN" : speechLang(lang);
        const voice = pickVoice(lang);
        if (voice) utterance.voice = voice;
        let done = false;
        // Browsers sometimes never fire onend; don't wait forever.
        const words = parts[i].split(/\s+/).length;
        const watchdog = setTimeout(next, 2500 + (words / 2.3 / prefs.speechRate) * 1000);
        function next() {
          if (done) return;
          done = true;
          clearTimeout(watchdog);
          sayPart(i + 1);
        }
        if (i === 0) utterance.onstart = () => options.onStart?.();
        utterance.onend = next;
        utterance.onerror = next;
        current.current = utterance;
        synth.speak(utterance);
      };
      sayPart(0);
    },
    [prefs.speechRate, prefs.language],
  );

  const stopSpeaking = useCallback(() => {
    speakToken.current += 1;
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
