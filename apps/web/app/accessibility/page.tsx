import type { Metadata } from "next";

import { ShortcutTable } from "@/components/a11y/keyboard-shortcuts";
import { PreferencesForm } from "@/components/a11y/preferences-form";

export const metadata: Metadata = { title: "Accessibility and voice commands" };

const COMMANDS: { group: string; items: [string, string][] }[] = [
  {
    group: "Finding things",
    items: [
      ["Show me shoes under 3000", "Search, with a category and price"],
      ["Find a black t-shirt", "Search by colour, brand or material"],
      ["Next · Read the list", "Hear the next three results, or start again"],
      ["Number two · The first one", "Open a result and hear all about it"],
    ],
  },
  {
    group: "On a product",
    items: [
      ["Describe it · How much is it?", "Hear the details or the price"],
      ["Add it to my cart · Add two of these", "Add to your cart"],
      ["Add number three to my cart", "Add a result without opening it"],
      ["Next · Previous", "Move to the next or previous result"],
    ],
  },
  {
    group: "Cart and checkout",
    items: [
      ["What's in my cart?", "Hear your cart and its total"],
      ["Remove the laptop", "Take something out of your cart"],
      ["Checkout", "I ask for an address if needed, then how you'd like to pay, then confirm"],
      ["My orders", "Hear your latest orders and their status"],
    ],
  },
  {
    group: "Any time",
    items: [
      ["Stop", "Interrupt me while I'm talking"],
      ["Repeat · Help · Where am I?", "Hear it again, hear what you can say, or where you are"],
      ["Go back · Go home", "Move around the site"],
      ["Stop listening, then “Hey VocaMart”", "Take a break, then wake me up again"],
    ],
  },
];

// The same commands in Hindi and Marathi: what to say, and what it does.
const OTHER_LANGUAGES: { code: string; name: string; native: string; items: [string, string][] }[] = [
  {
    code: "hi-IN",
    name: "Hindi",
    native: "हिन्दी",
    items: [
      ["बीस हज़ार से कम के फ़ोन दिखाओ", "Show me phones under 20000"],
      ["लाल जूते दिखाओ", "Show me red shoes"],
      ["अगला · नंबर दो · दूसरा वाला", "Next · Number two"],
      ["इसके बारे में बताओ · कितने का है", "Describe it · How much is it?"],
      ["इसे कार्ट में डालो", "Add it to my cart"],
      ["मेरे कार्ट में क्या है", "What's in my cart?"],
      ["कार्ट से हटाओ", "Remove it from my cart"],
      ["ऑर्डर करो · हाँ · नहीं", "Checkout · Yes · No"],
      ["कैश ऑन डिलीवरी", "Pay cash on delivery"],
      ["मेरे ऑर्डर", "My orders"],
      ["मदद · फिर से बोलो · रुको · वापस जाओ", "Help · Repeat · Stop · Go back"],
      ["मैं कहाँ हूँ", "Where am I?"],
      ["भाषा बदलो", "Change language"],
    ],
  },
  {
    code: "mr-IN",
    name: "Marathi",
    native: "मराठी",
    items: [
      ["वीस हजारांच्या आतले फोन दाखवा", "Show me phones under 20000"],
      ["काळे बूट दाखवा", "Show me black shoes"],
      ["पुढचा · नंबर दोन · दुसरा", "Next · Number two"],
      ["याबद्दल सांगा · किंमत किती", "Describe it · How much is it?"],
      ["हे कार्टमध्ये टाका", "Add it to my cart"],
      ["माझ्या कार्टमध्ये काय आहे", "What's in my cart?"],
      ["कार्टमधून काढा", "Remove it from my cart"],
      ["ऑर्डर करा · होय · नाही", "Checkout · Yes · No"],
      ["कॅश ऑन डिलिव्हरी", "Pay cash on delivery"],
      ["माझे ऑर्डर", "My orders"],
      ["मदत · पुन्हा सांगा · थांबा · मागे जा", "Help · Repeat · Stop · Go back"],
      ["मी कुठे आहे", "Where am I?"],
      ["भाषा बदला", "Change language"],
    ],
  },
];

export default function AccessibilityPage() {
  return (
    <div className="max-w-4xl space-y-14">
      <div className="space-y-4">
        <p className="eyebrow text-violet">Accessibility</p>
        <h1 className="text-5xl font-extrabold">Shop without a mouse, a screen, or your hands.</h1>
        <p className="text-xl text-muted-foreground">
          Press any key when VocaMart opens, then just talk. I keep listening, read everything back to you, and take you
          from search to a placed order. You can use a keyboard and screen reader too, and VocaMart aims to meet WCAG 2.2
          level AA.
        </p>
      </div>

      <section aria-labelledby="voice-heading" className="space-y-6">
        <h2 id="voice-heading" className="text-3xl font-extrabold">What you can say</h2>
        <div className="grid gap-5 md:grid-cols-2">
          {COMMANDS.map((g) => (
            <section key={g.group} aria-labelledby={`g-${g.group}`} className="sticker p-5">
              <h3 id={`g-${g.group}`} className="text-xl font-extrabold">{g.group}</h3>
              <dl className="mt-3 space-y-3">
                {g.items.map(([say, does]) => (
                  <div key={say}>
                    <dt className="font-bold">“{say}”</dt>
                    <dd className="text-muted-foreground">{does}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <section aria-labelledby="lang-heading" className="space-y-4">
          <h3 id="lang-heading" className="text-2xl font-extrabold">Talk in English, Hindi or Marathi</h3>
          <p className="text-lg">
            The first time you start voice shopping, I ask which language you’d like. Say “English”, “Hindi” or
            “Marathi”. To switch later, say “change language”, or the language’s name, like “switch to Hindi”.
            Product names are read as they’re written, mostly in English.
          </p>
          <div className="grid gap-5 md:grid-cols-2">
            {OTHER_LANGUAGES.map((l) => (
              <section key={l.code} aria-labelledby={`l-${l.code}`} className="sticker p-5">
                <h4 id={`l-${l.code}`} className="text-xl font-extrabold">
                  <span lang={l.code}>{l.native}</span> ({l.name})
                </h4>
                <dl className="mt-3 space-y-3">
                  {l.items.map(([say, means]) => (
                    <div key={say}>
                      <dt className="font-bold" lang={l.code}>“{say}”</dt>
                      <dd className="text-muted-foreground">{means}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </section>
        <div className="sticker bg-sky p-5">
          <h3 className="text-xl font-extrabold">Good to know</h3>
          <ul className="mt-2 list-disc space-y-1 pl-6">
            <li>Speech recognition runs in Chrome, Edge and Safari. In other browsers your speech is sent to VocaMart’s own Whisper model instead, which is slower.</li>
            <li>In Chrome and Edge, the browser sends your voice to its maker’s speech service to recognise it.</li>
            <li>For Hindi and Marathi, Microsoft Edge has the most natural voices. Where a browser has no Marathi voice, I read Marathi with a Hindi voice.</li>
            <li>Cash on delivery works entirely by voice. Online payment uses Razorpay’s window, which needs a screen reader or a helper.</li>
            <li>Signing in isn’t voice controlled yet. Use the form once; you’ll stay signed in on this device.</li>
          </ul>
        </div>
      </section>

      <section aria-labelledby="prefs-heading" className="space-y-4">
        <h2 id="prefs-heading" className="text-3xl font-extrabold">Settings</h2>
        <div className="sticker p-6">
          <PreferencesForm />
        </div>
      </section>

      <section aria-labelledby="shortcuts-heading" className="space-y-4">
        <h2 id="shortcuts-heading" className="text-3xl font-extrabold">Keyboard shortcuts</h2>
        <div className="sticker p-6">
          <ShortcutTable />
        </div>
      </section>

      <section aria-labelledby="also-heading" className="space-y-3">
        <h2 id="also-heading" className="text-3xl font-extrabold">Also built in</h2>
        <ul className="list-disc space-y-1 pl-6 text-lg">
          <li>A “Skip to main content” link is the first thing you reach with the Tab key.</li>
          <li>Headings, landmarks and labelled forms for screen reader navigation.</li>
          <li>The Atkinson Hyperlegible typeface, designed by the Braille Institute for low-vision readers.</li>
          <li>Thick outlines on every card and control, and a strong focus ring.</li>
          <li>Filters only apply when you press “Apply filters”, so nothing changes unexpectedly.</li>
          <li>Animations stop if your device asks for reduced motion.</li>
        </ul>
      </section>
    </div>
  );
}
