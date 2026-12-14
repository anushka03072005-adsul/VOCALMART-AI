"use client";

import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { usePreferences } from "@/components/providers/preferences";
import { LANGUAGES } from "@/lib/voice-language";

export function PreferencesForm() {
  const { prefs, setPref } = usePreferences();
  const { speak } = useAnnouncer();

  return (
    <fieldset className="space-y-4">
      <legend className="sr-only">Accessibility and voice settings</legend>
      <p className="text-sm text-muted-foreground">Saved on this device.</p>

      <div className="flex items-start gap-3">
        <input id="p-autostart" type="checkbox" className="mt-1 size-5 accent-ink" checked={prefs.voiceAutoStart}
          onChange={(e) => setPref("voiceAutoStart", e.target.checked)} aria-describedby="p-autostart-hint" />
        <div>
          <label htmlFor="p-autostart" className="font-bold">Offer voice shopping when VocaMart opens</label>
          <p id="p-autostart-hint" className="text-sm text-muted-foreground">
            Shows the “press any key to start” screen. You can always start with Alt + V or the orb at the bottom.
          </p>
        </div>
      </div>

      <div>
        <p id="p-lang-label" className="font-bold">Voice language</p>
        <div role="radiogroup" aria-labelledby="p-lang-label" className="mt-2 flex flex-wrap gap-4">
          {LANGUAGES.map((l) => (
            <label key={l.code} className="flex items-center gap-2" lang={l.speech}>
              <input type="radio" name="p-lang" className="size-5 accent-ink" checked={prefs.language === l.code}
                onChange={() => {
                  setPref("language", l.code);
                  setPref("languageChosen", true);
                }} />
              {l.native}
              {l.code !== "en" && <span className="text-muted-foreground" lang="en">({l.name})</span>}
            </label>
          ))}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Takes effect the next time voice shopping starts. While talking, you can also say “change language”,
          “हिंदी में बात करो” or “मराठीत बोला”.
        </p>
      </div>

      <div>
        <p id="p-reply-label" className="font-bold">Who reads my replies</p>
        <div role="radiogroup" aria-labelledby="p-reply-label" className="mt-2 flex flex-wrap gap-4">
          {([["voice", "VocaMart’s voice"], ["screen-reader", "My screen reader"]] as const).map(([v, label]) => (
            <label key={v} className="flex items-center gap-2">
              <input type="radio" name="p-reply" className="size-5 accent-ink" checked={prefs.replyVia === v}
                onChange={() => setPref("replyVia", v)} />
              {label}
            </label>
          ))}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose “my screen reader” if you’d rather hear replies in the voice and speed you’re used to.
        </p>
      </div>

      <div>
        <p id="p-rec-label" className="font-bold">Speech recognition</p>
        <div role="radiogroup" aria-labelledby="p-rec-label" className="mt-2 flex flex-wrap gap-4">
          {([["auto", "Browser (fast)"], ["server", "VocaMart’s Whisper model (private, slower)"]] as const).map(([v, label]) => (
            <label key={v} className="flex items-center gap-2">
              <input type="radio" name="p-rec" className="size-5 accent-ink" checked={prefs.recognition === v}
                onChange={() => setPref("recognition", v)} />
              {label}
            </label>
          ))}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Takes effect the next time voice shopping starts.</p>
      </div>

      <div className="flex items-start gap-3">
        <input id="p-speech" type="checkbox" className="mt-1 size-5 accent-ink" checked={prefs.speechFeedback}
          onChange={(e) => setPref("speechFeedback", e.target.checked)} aria-describedby="p-speech-hint" />
        <div>
          <label htmlFor="p-speech" className="font-bold">Spoken feedback when voice shopping is off</label>
          <p id="p-speech-hint" className="text-sm text-muted-foreground">
            Read out confirmations such as “Added to cart” using your device’s voice. Leave this off if you use a
            screen reader, which already announces them.
          </p>
        </div>
      </div>

      <div>
        <label htmlFor="p-rate" className="font-bold block">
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
        <input id="p-large" type="checkbox" className="size-5 accent-ink" checked={prefs.largeText}
          onChange={(e) => setPref("largeText", e.target.checked)} />
        <label htmlFor="p-large" className="font-bold">Larger text</label>
      </div>

      <div className="flex items-center gap-3">
        <input id="p-contrast" type="checkbox" className="size-5 accent-ink" checked={prefs.highContrast}
          onChange={(e) => setPref("highContrast", e.target.checked)} />
        <label htmlFor="p-contrast" className="font-bold">High contrast</label>
      </div>
    </fieldset>
  );
}
