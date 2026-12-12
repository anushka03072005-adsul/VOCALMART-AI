import type { Metadata } from "next";

import { PreferencesForm } from "@/components/a11y/preferences-form";
import { ShortcutTable } from "@/components/a11y/keyboard-shortcuts";

export const metadata: Metadata = { title: "Accessibility" };

export default function AccessibilityPage() {
  return (
    <div className="space-y-10 max-w-3xl">
      <div className="space-y-3">
        <h1 className="text-2xl font-bold">Accessibility</h1>
        <p>
          VocaMart aims to meet WCAG 2.2 level AA. Everything can be done with a keyboard, a screen reader, or your
          voice.
        </p>
        <ul className="list-disc pl-6 space-y-1">
          <li>A “Skip to main content” link is the first thing you reach with the Tab key.</li>
          <li>Pages use headings, landmarks and labelled forms so screen readers can navigate them.</li>
          <li>Changes such as adding to cart or filtering results are announced without moving your focus.</li>
          <li>Every product has a plain-language spoken summary you can listen to.</li>
          <li>Filters only apply when you press “Apply filters”, so nothing changes unexpectedly.</li>
          <li>Animations are turned off if your device asks for reduced motion.</li>
        </ul>
      </div>

      <section aria-labelledby="shortcuts-heading" className="space-y-3">
        <h2 id="shortcuts-heading" className="text-lg font-semibold">Keyboard shortcuts</h2>
        <ShortcutTable />
      </section>

      <section aria-labelledby="voice-heading" className="space-y-3">
        <h2 id="voice-heading" className="text-lg font-semibold">Voice commands</h2>
        <p>Press the microphone button or <kbd className="rounded border px-1.5 font-mono">Alt + V</kbd>, speak, then press it again to stop. Try:</p>
        <ul className="list-disc pl-6 space-y-1">
          <li>“Search for running shoes”</li>
          <li>“Show me electronics under 30000”</li>
          <li>“Add this to my cart”</li>
          <li>“What’s in my cart?”</li>
          <li>“Read the description”</li>
          <li>“Go to checkout”</li>
          <li>“Help”</li>
        </ul>
      </section>

      <section aria-label="Preferences">
        <PreferencesForm />
      </section>
    </div>
  );
}
