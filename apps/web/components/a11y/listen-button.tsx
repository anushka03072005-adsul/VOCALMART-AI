"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";

/** Reads text aloud with the browser's speech synthesis. */
export function ListenButton({ text, label = "Listen to description" }: { text: string; label?: string }) {
  const { speak, stopSpeaking } = useAnnouncer();
  const [speaking, setSpeaking] = useState(false);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- feature detection after mount
    setSupported("speechSynthesis" in window);
    return () => stopSpeaking();
  }, [stopSpeaking]);

  useEffect(() => {
    if (!speaking) return;
    const id = setInterval(() => {
      if (!window.speechSynthesis.speaking) setSpeaking(false);
    }, 300);
    return () => clearInterval(id);
  }, [speaking]);

  if (!supported) return null;

  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={speaking}
      onClick={() => {
        if (speaking) {
          stopSpeaking();
          setSpeaking(false);
        } else {
          speak(text);
          setSpeaking(true);
        }
      }}
    >
      {speaking ? "Stop reading" : label}
    </Button>
  );
}
