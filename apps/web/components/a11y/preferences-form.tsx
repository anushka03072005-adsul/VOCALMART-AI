"use client";

import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { usePreferences } from "@/components/providers/preferences";

export function PreferencesForm() {
  const { prefs, setPref } = usePreferences();
  const { speak } = useAnnouncer();

  return (
    <fieldset className="space-y-4">
      <legend className="text-lg font-semibold">Accessibility preferences</legend>
      <p className="text-sm text-muted-foreground">Saved on this device.</p>

      <div className="flex items-start gap-3">
        <input id="p-speech" type="checkbox" className="mt-1 size-5" checked={prefs.speechFeedback}
          onChange={(e) => setPref("speechFeedback", e.target.checked)} aria-describedby="p-speech-hint" />
        <div>
          <label htmlFor="p-speech" className="font-medium">Spoken feedback</label>
          <p id="p-speech-hint" className="text-sm text-muted-foreground">
            Read out confirmations such as “Added to cart” using your device’s voice. Leave this off if you use a
            screen reader, which already announces them.
          </p>
        </div>
      </div>

      <div>
        <label htmlFor="p-rate" className="font-medium block">
          Speech rate: <span>{prefs.speechRate.toFixed(1)}×</span>
        </label>
        <input id="p-rate" type="range" min={0.5} max={2} step={0.1} value={prefs.speechRate}
          aria-valuetext={`${prefs.speechRate.toFixed(1)} times normal speed`}
          onChange={(e) => setPref("speechRate", Number(e.target.value))} className="w-64" />
        <Button variant="outline" size="sm" className="ml-3" onClick={() => speak("This is how VocaMart sounds.")}>
          Test voice
        </Button>
      </div>

      <div className="flex items-center gap-3">
        <input id="p-large" type="checkbox" className="size-5" checked={prefs.largeText}
          onChange={(e) => setPref("largeText", e.target.checked)} />
        <label htmlFor="p-large" className="font-medium">Larger text</label>
      </div>

      <div className="flex items-center gap-3">
        <input id="p-contrast" type="checkbox" className="size-5" checked={prefs.highContrast}
          onChange={(e) => setPref("highContrast", e.target.checked)} />
        <label htmlFor="p-contrast" className="font-medium">High contrast</label>
      </div>
    </fieldset>
  );
}
