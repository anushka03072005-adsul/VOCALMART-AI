/** Minimal typings for the Web Speech API's recognition half, which TypeScript's DOM lib omits. */

export interface RecognitionResult {
  readonly isFinal: boolean;
  readonly 0: { transcript: string; confidence: number };
  /** Number of alternative guesses (maxAlternatives). */
  readonly length: number;
  readonly [index: number]: { transcript: string; confidence: number };
}

export interface RecognitionEvent extends Event {
  readonly resultIndex: number;
  readonly results: { readonly length: number; [index: number]: RecognitionResult };
}

export interface RecognitionErrorEvent extends Event {
  readonly error: string;
}

export interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

type RecognitionCtor = new () => Recognition;

/** The browser's built-in speech recognition (Chrome, Edge, Safari), if any. */
export function getRecognition(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Lowercase, strip punctuation and collapse spaces, for matching spoken commands. */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    // Keep letters, combining marks (Hindi and Marathi vowel signs) and digits.
    .replace(/[^\p{L}\p{M}\p{N}\s@.']/gu, " ")
    .replace(/(^|\s)'+|'+(?=\s|$)/g, " ")
    .replace(/\.(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ORDINALS: Record<string, number> = {
  one: 1, first: 1, won: 1, two: 2, second: 2, to: 2, too: 2, three: 3, third: 3, four: 4, fourth: 4, for: 4,
  five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9,
  ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12, last: -1,
};

/**
 * The result number a phrase refers to: "number two", "the second one", "open 3", "option four".
 * Returns -1 for "the last one".
 */
export function referencedNumber(text: string): number | null {
  const t = normalise(text);
  const m =
    t.match(/\b(?:number|no|option|item|result|product)\s+(\w+)/) ??
    t.match(/\bthe\s+(\w+)\s+(?:one|product|item|result)\b/) ??
    t.match(/^(?:open|show|select|choose|pick|read|tell me about|go to)\s+(\w+)$/) ??
    t.match(/^(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/);
  if (!m) return null;
  const word = m[1];
  if (/^\d{1,2}$/.test(word)) return Number(word);
  // Homophones like "to" and "for" only count right after "number".
  if (["to", "too", "for", "won"].includes(word) && !/\bnumber\s/.test(t)) return null;
  return ORDINALS[word] ?? null;
}

/** Words that mean yes or no in a confirmation. */
export function yesNo(text: string): "yes" | "no" | null {
  const t = normalise(text);
  if (/^(yes|yeah|yep|yup|sure|ok|okay|confirm|correct|right|go ahead|do it|place it|place the order|that's right|haan|ha)\b/.test(t)) return "yes";
  if (/^(no|nope|nah|cancel|stop|don't|do not|wrong|not now|nahi)\b/.test(t)) return "no";
  return null;
}

/** Turn spoken digits ("four one one zero zero one") into "411001". */
export function spokenDigits(text: string): string {
  const map: Record<string, string> = {
    zero: "0", oh: "0", o: "0", one: "1", two: "2", three: "3", four: "4", five: "5",
    six: "6", seven: "7", eight: "8", nine: "9", double: "double", triple: "triple",
    // Hindi and Marathi.
    शून्य: "0", ज़ीरो: "0", जीरो: "0", एक: "1", दो: "2", दोन: "2", तीन: "3", चार: "4", पांच: "5", पाँच: "5",
    पाच: "5", छह: "6", छः: "6", छे: "6", सहा: "6", सात: "7", आठ: "8", नौ: "9", नऊ: "9",
    डबल: "double", ट्रिपल: "triple",
  };
  const out: string[] = [];
  let repeat = 1;
  const ascii = text.replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
  for (const w of normalise(ascii).split(" ")) {
    const v = map[w] ?? (/^\d+$/.test(w) ? w : null);
    if (v === "double") repeat = 2;
    else if (v === "triple") repeat = 3;
    else if (v) {
      out.push(v.repeat(repeat));
      repeat = 1;
    }
  }
  return out.join("");
}
