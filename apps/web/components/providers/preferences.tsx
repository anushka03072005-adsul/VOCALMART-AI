"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface Preferences {
  /** Speak announcements aloud with the browser's speech synthesis. */
  speechFeedback: boolean;
  speechRate: number;
  largeText: boolean;
  highContrast: boolean;
  /** Offer hands-free voice shopping when the site opens. */
  voiceAutoStart: boolean;
  /** Who reads the assistant's replies: its own voice, or the user's screen reader. */
  replyVia: "voice" | "screen-reader";
  /** Browser speech recognition when available, or always the server's Whisper model. */
  recognition: "auto" | "server";
}

const DEFAULTS: Preferences = {
  speechFeedback: false,
  speechRate: 1,
  largeText: false,
  highContrast: false,
  voiceAutoStart: true,
  replyVia: "voice",
  recognition: "auto",
};

const KEY = "vocamart:preferences";

interface Ctx {
  prefs: Preferences;
  setPref: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
}

const PreferencesContext = createContext<Ctx | null>(null);

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULTS);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from storage after mount
      if (saved) setPrefs({ ...DEFAULTS, ...JSON.parse(saved) });
    } catch {
      /* ignore corrupt storage */
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("large-text", prefs.largeText);
    root.classList.toggle("high-contrast", prefs.highContrast);
  }, [prefs.largeText, prefs.highContrast]);

  const setPref = useCallback<Ctx["setPref"]>((key, value) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  return <PreferencesContext value={{ prefs, setPref }}>{children}</PreferencesContext>;
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error("usePreferences must be used inside PreferencesProvider");
  return ctx;
}
