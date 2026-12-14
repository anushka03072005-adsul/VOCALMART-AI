/**
 * Languages for the voice assistant, and making sense of what was heard.
 *
 * Shoppers can talk in English, Hindi or Marathi. The browser's speech
 * recognition listens in the chosen language; Hindi and Marathi are then
 * turned into the English command words the rest of the assistant (and the
 * server) understands, and replies come back in the shopper's language.
 *
 * Recognition also mishears: "cart" comes back as "car" or "card". So every
 * phrase is corrected using what makes sense in a shop, and when the browser
 * offers several guesses, the one that matches the store's words wins.
 */

import { normalise } from "@/lib/speech";

export type Lang = "en" | "hi" | "mr";

export const LANGUAGES: { code: Lang; name: string; native: string; speech: string }[] = [
  { code: "en", name: "English", native: "English", speech: "en-IN" },
  { code: "hi", name: "Hindi", native: "हिन्दी", speech: "hi-IN" },
  { code: "mr", name: "Marathi", native: "मराठी", speech: "mr-IN" },
];

export function speechLang(lang: Lang): string {
  return LANGUAGES.find((l) => l.code === lang)?.speech ?? "en-IN";
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replace whole words or phrases (works for Devanagari, unlike \b). */
function replaceAll(text: string, pairs: [string, string][]): string {
  let out = ` ${text} `;
  for (const [from, to] of [...pairs].sort((a, b) => b[0].length - a[0].length)) {
    out = out.replace(new RegExp(`(?<=\\s)${escape(from)}(?=\\s)`, "g"), to);
  }
  return out.replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------- language switching

/** "Switch to Hindi", "हिंदी में बात करो", "मराठी", "English please": the language asked for. */
export function languageRequest(text: string): Lang | null {
  const t = normalise(text);
  if (t.split(" ").length > 6) return null;
  const switching = /\b(switch|change|speak|talk|use|in|language|please)\b|भाषा|में|मध्ये|मधे|बोलो|बोलिए|बात|बोला|करो|करा/.test(t);
  const onlyName = t.split(" ").length <= 2;
  if (!switching && !onlyName) return null;
  if (/\b(hindi|hindhi|hindu)\b|हिंदी|हिन्दी/.test(t)) return "hi";
  if (/\b(marathi|marati|maharashtrian)\b|मराठी/.test(t)) return "mr";
  if (/\b(english|angrezi|inglish)\b|इंग्लिश|अंग्रेज़ी|अंग्रेजी|इंग्रजी/.test(t)) return "en";
  return null;
}

/** "Change language" without naming one. */
export function wantsLanguageMenu(text: string): boolean {
  const t = normalise(text);
  return /^(change|switch|select|choose) (the )?language$|^languages?$|^भाषा( बदलो| बदलिए| बदला| बदल| बदलें)?$/.test(t);
}

// ---------------------------------------------------------------- English mishearings

// Shop words that speech recognition often gets wrong, fixed only where the
// mistake is clear from the words around them.
const EN_FIXES: [RegExp, string][] = [
  // "add it to my car", "what's in my card", "empty the kart" -> cart (but not "pay by card").
  [/\b(my|the|to|in|into|from|of|your|a|view|open|show|empty|clear)\s+(car|cars|card|cards|kart|karts|court|caught|cot|carte|cut|cards')\b/g, "$1 cart"],
  [/^(car|card|kart|court)$/, "cart"],
  [/\b(car|card|kart)\s+(page|items|total)\b/g, "cart $2"],
  [/\bcheck[\s-]+out\b|\bchuck out\b|\bcheckout out\b/g, "checkout"],
  [/\b(lab|lap|lamp)\s+(top|tops)\b/g, "laptop"],
  [/\b(i|eye|aye|hi)[\s-]+(phone|fone)s?\b/g, "iphone"],
  [/\bi[\s-]+pad\b/g, "ipad"],
  [/\bhead\s+(phone|phones|fones)\b/g, "headphones"],
  [/\bear\s+(phone|phones|buds?)\b/g, "earphones"],
  [/\bsun\s+glass(es)?\b/g, "sunglasses"],
  [/\bsmart\s+(phone|watch)(es|s)?\b/g, "smart$1$2"],
  [/\b(the|this)\s+scribe\b/g, "describe"],
  [/\bdescribe\s+(eat|hit|8)\b/g, "describe it"],
  [/^(ad|at|and|had)\s+(it|this|that)\b/g, "add $2"],
  [/^(ad|at)\s+to\b/g, "add to"],
  [/^(by|bye)\s+(a|an|the|some|me)\b/g, "buy $2"],
  [/\bnumber\s+(to|too|tu|do)\b/g, "number two"],
  [/\bnumber\s+(for|fore|far)\b/g, "number four"],
  [/\bnumber\s+(won|wan)\b/g, "number one"],
  [/\bnumber\s+(tree|free)\b/g, "number three"],
  [/\bnumber\s+(ate)\b/g, "number eight"],
  [/^(necks|nexus|text|nest|neck|next one please)$/, "next"],
  [/^(heap|kelp|yelp)$/, "help"],
  [/\bre\s+move\b/g, "remove"],
  [/\bper\s+fume(s)?\b/g, "perfume$1"],
  [/\bshows\b(?=\s+(under|below|for|in)\b)/g, "shoes"],
  [/\bshow me shows\b/g, "show me shoes"],
  [/\bcash on (delivery|deliver|the livery|livery)\b|\bcash and delivery\b|\bc o d\b|\bcod\b/g, "cash on delivery"],
];

export function fixMishearings(text: string): string {
  let t = normalise(text);
  for (const [pattern, to] of EN_FIXES) t = t.replace(pattern, to);
  return t;
}

// ---------------------------------------------------------------- choosing between guesses

const COMMAND_WORDS = new Set(
  `add cart checkout show me find search next previous number one two three four five six seven eight nine ten
  help repeat stop describe price how much what's what is in my orders order remove from buy under over below
  above rupees thousand lakh home back yes no cash on delivery online pay address account sign out the it this
  a an for of to and with please hey vocamart listening`.split(/\s+/),
);

/** How well a guess fits a shop: the share of its words we know. */
function fit(text: string, vocabulary: Set<string>): number {
  const words = normalise(text).split(" ").filter(Boolean);
  if (!words.length) return 0;
  let known = 0;
  for (const w of words) {
    const one = w.endsWith("s") ? w.slice(0, -1) : w;
    if (COMMAND_WORDS.has(w) || vocabulary.has(w) || vocabulary.has(one) || /^\d+$/.test(w) || /[ऀ-ॿ]/.test(w)) known += 1;
  }
  return known / words.length;
}

/**
 * Of the recogniser's guesses (best first), the one that makes most sense in a
 * shop. The first guess keeps its place unless another fits clearly better.
 */
export function bestGuess(guesses: string[], vocabulary: Set<string>): string {
  const fixed = guesses.map((g) => fixMishearings(g)).filter(Boolean);
  if (fixed.length <= 1) return guesses[0] ?? "";
  const scores = fixed.map((g) => fit(g, vocabulary));
  let best = 0;
  for (let i = 1; i < fixed.length; i++) if (scores[i] > scores[best] + 0.15) best = i;
  return guesses[best];
}

// ---------------------------------------------------------------- Hindi and Marathi

const DIGITS = "०१२३४५६७८९";

const NUMBER_WORDS: Record<string, number> = {
  // Hindi
  शून्य: 0, एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, छः: 6, छे: 6, सात: 7, आठ: 8, नौ: 9,
  दस: 10, ग्यारह: 11, बारह: 12, तेरह: 13, चौदह: 14, पंद्रह: 15, सोलह: 16, बीस: 20, पच्चीस: 25, तीस: 30,
  पैंतीस: 35, चालीस: 40, पैंतालीस: 45, पचास: 50, साठ: 60, सत्तर: 70, अस्सी: 80, नब्बे: 90,
  डेढ़: 1.5, ढाई: 2.5,
  // Marathi
  दोन: 2, पाच: 5, सहा: 6, नऊ: 9, दहा: 10, अकरा: 11, बारा: 12, पंधरा: 15, वीस: 20, पंचवीस: 25,
  पस्तीस: 35, चाळीस: 40, पंचेचाळीस: 45, पन्नास: 50, ऐंशी: 80, नव्वद: 90, दीड: 1.5, अडीच: 2.5,
};
const MULTIPLIERS: Record<string, number> = {
  सौ: 100, शंभर: 100, हज़ार: 1000, हजार: 1000, हजारांच्या: 1000, हजारांचे: 1000, हजारांपर्यंत: 1000,
  हजाराच्या: 1000, हजारांत: 1000, हजारांपेक्षा: 1000, हजारपेक्षा: 1000, हजाराहून: 1000, हजारांहून: 1000,
  हजारच्या: 1000, हजारापर्यंत: 1000, हजारपर्यंत: 1000, हजारात: 1000, लाखापेक्षा: 100000, लाखांपेक्षा: 100000, हज़ारों: 1000, k: 1000, thousand: 1000,
  लाख: 100000, लाखांच्या: 100000, लाखाच्या: 100000, लाखांपर्यंत: 100000, lakh: 100000,
};
const ORDINALS: Record<string, number> = {
  पहला: 1, पहले: 1, पहली: 1, दूसरा: 2, दूसरे: 2, दूसरी: 2, तीसरा: 3, तीसरे: 3, तीसरी: 3, चौथा: 4, चौथे: 4,
  चौथी: 4, पांचवां: 5, पांचवा: 5, पाँचवाँ: 5, छठा: 6, सातवां: 7, आठवां: 8, आखिरी: -1, आख़िरी: -1, लास्ट: -1,
  पहिला: 1, पहिल्या: 1, पहिली: 1, दुसरा: 2, दुसऱ्या: 2, दुसरी: 2, तिसरा: 3, तिसऱ्या: 3, तिसरी: 3, चौथ्या: 4,
  पाचवा: 5, पाचव्या: 5, सहावा: 6, शेवटचा: -1, शेवटच्या: -1,
};

/** "बीस हज़ार" -> "20000", "1 लाख" -> "100000", "२०००" -> "2000". */
function numbersToDigits(text: string): string {
  const words = text
    .replace(/[०-९]/g, (d) => String(DIGITS.indexOf(d)))
    .replace(/(\d),(?=\d)/g, "$1")
    .split(" ");
  const out: string[] = [];
  let value: number | null = null;
  const flush = () => {
    if (value !== null) out.push(String(Math.round(value)));
    value = null;
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    // "डाल दो", "कर दो", "दिखा दो": here "दो" means "give", not two.
    if ((w === "दो" || w === "दे") && i > 0 && !(words[i - 1] in NUMBER_WORDS) && !/^(नंबर|नम्बर|number|\d+)$/.test(words[i - 1])) {
      flush();
      out.push(w);
      continue;
    }
    const n = /^\d+(\.\d+)?$/.test(w) ? Number(w) : NUMBER_WORDS[w];
    const m = MULTIPLIERS[w];
    if (n !== undefined) {
      if (value !== null) flush();
      value = n;
    } else if (m !== undefined && value !== null) {
      value *= m;
    } else if (m !== undefined && m >= 1000) {
      value = m; // "हज़ार के अंदर" = a thousand
    } else {
      flush();
      out.push(w);
    }
  }
  flush();
  return out.join(" ");
}

// Price limits come after the number in Hindi and Marathi: "20000 से कम" = under 20000.
const PRICE_PATTERNS: [RegExp, string][] = [
  // "10000 रुपयांपेक्षा कमी" -> "10000 पेक्षा कमी"
  [/(\d+)\s*(?:रुपयांपेक्षा|रुपयेपेक्षा|रुपयापेक्षा)/g, "$1 पेक्षा"],
  [/(\d+)\s*(?:रुपयांच्या|रुपयाच्या|रुपयेच्या)/g, "$1 च्या"],
  [/(\d+)\s*(?:रुपयांपर्यंत|रुपयेपर्यंत|रुपयांपर्यंतचे|रुपयांपर्यंतचा)/g, "$1 पर्यंत"],
  [/(\d+)\s*(?:पेक्षा|च्या)?\s*(?:कमी|स्वस्त|आत|आतले|आतील|खाली)(?=\s|$)/g, " under $1 "],
  [/(\d+)\s*(?:रुपये|रुपए|रुपया|रुपयांच्या|रुपयांचे|रु)?\s*(?:से कम|से नीचे|के नीचे|के अंदर|के भीतर|तक|से सस्ता|से सस्ते|से सस्ती|च्या आत|च्या आतले|च्या आतील|च्या खाली|पेक्षा कमी|पेक्षा स्वस्त|पर्यंत|पर्यंतचे|पर्यंतचा|पर्यंतची|च्या आतला|च्या आतली|आतले|आतील|आतला|आतली|आत|खाली|पर्यंत)/g, " under $1 "],
  [/(\d+)\s*(?:रुपये|रुपए|रु)?\s*(?:से ज़्यादा|से ज्यादा|से ऊपर|से अधिक|के ऊपर|पेक्षा जास्त|च्या वर|च्या वरचे|पेक्षा अधिक)/g, " over $1 "],
  [/(?:बजट|बजेट|budget)\s*(?:है|आहे|का|चा|माझे|मेरा)?\s*(\d+)/g, " under $1 "],
  [/(\d+)\s*(?:रुपये|रुपए)?\s*(?:का बजट|बजट है|चे बजेट|बजेट आहे)/g, " under $1 "],
  [/(\d+)\s*(?:रुपये|रुपए|रुपया|रुपयांचा|रुपयांची|रुपयांचे|रु)\b/g, " $1 "],
];

const POLITE = new Set(
  `कृपया प्लीज प्लिज़ जरा ज़रा ना जी आहे आहेत है हैं मला मुझे माझे माझा माझी माझं माझ्या मेरे मेरा मेरी तो
  याची याचा याचे याच्या इसकी इसका इसके त्याची त्याचा हिची ह्याची ह्याचा प्रॉडक्टची प्रोडक्ट की प्रॉडक्ट
  आता अब एकदा परत मग फिर से तुम्ही आप`.split(/\s+/),
);
function withoutPolite(t: string): string {
  return t.split(" ").filter((w) => !POLITE.has(w)).join(" ");
}

/** Whole-command phrases, checked first. [pattern on the Devanagari text, English command]. */
const COMMANDS: [RegExp, string][] = [
  // Yes and no only as whole answers: "हा" is "this" in Marathi, and "ना" is a polite ending in Hindi.
  [/^(हाँ|हां|हा|हाँ जी|हां जी|जी हाँ|जी हां|जी|ठीक है|बिल्कुल|सही है|हाँ कर दो|हां कर दो|कर दो|हाँ करो|हो|होय|हो ना|होय करा|चालेल|हो चालेल|होय चालेल|हो बरोबर|होय बरोबर|हो करा|बरोबर|ठीक आहे|ओके|ओके करो|हाँ ठीक है)$/, "yes"],
  [/^(नहीं|नही|ना|मत करो|नहीं चाहिए|नहीं करना|नाही|नको|नाही करायचे|नको करू)$/, "no"],
  [/^(पुढील|पुढील दाखवा|पुढील प्रॉडक्ट|पुढचा दाखव|पुढचं|पुढचे प्रॉडक्ट|पुढे जा|पुढचा प्रॉडक्ट)$/, "next"],
  [/^(मागील|मागचं|आधीचं|मागील दाखवा|मागचा दाखवा|मागचा प्रॉडक्ट)$/, "previous"],
  [/^(ऑर्डर कर|ऑर्डर करून टाका|ऑर्डर करून द्या|ऑर्डर करायची आहे|ऑर्डर करायचे आहे|ऑर्डर करायची|ऑर्डर करायचे|ऑर्डर करायचा|पैसे भरा|पेमेंट कर|खरेदी करा|खरेदी पूर्ण करा|चेकआउट कर)$/, "checkout"],
  [/^(परत सांग|पुन्हा बोला|पुन्हा एकदा सांगा|काय म्हणालास|परत बोला)$/, "repeat"],
  [/^(मदत कर|मदत पाहिजे|काय बोलायचं|काय बोलायचे|काय करू शकतो|मी काय म्हणू)$/, "help"],
  [/^(थांबव|बंद कर|बस झाले|बस झालं|गप्प बस)$/, "stop"],
  [/^(अगला|अगले|अगली|आगे|और|और दिखाओ|और बताओ|अगला वाला|अगला प्रोडक्ट|पुढचा|पुढचे|पुढची|पुढे|आणखी|अजून|आणखी दाखवा|अजून दाखवा|पुढचे दाखवा)( दिखाओ| बताओ| सांगा| दाखवा)?$/, "next"],
  [/^(पिछला|पिछले वाला|पहले वाला|मागचा|मागचे|आधीचा|आधीचे)$/, "previous"],
  [/^(वापस जाओ|वापस|पीछे जाओ|पीछे चलो|पीछे|मागे जा|मागे|परत जा|मागे चला)$/, "go back"],
  [/^(फिर से|दोबारा|फिर से बोलो|दोबारा बोलो|फिर से बताओ|क्या कहा|क्या बोला|पुन्हा|पुन्हा सांग|पुन्हा सांगा|परत सांगा|काय म्हणालात|काय म्हणाला)$/, "repeat"],
  [/^(मदद|मदद करो|सहायता|हेल्प|मैं क्या बोल सकता हूँ|मैं क्या बोल सकती हूँ|क्या बोल सकते हैं|मदत|मदत करा|मी काय बोलू|काय बोलू)$/, "help"],
  [/^(रुको|रुकिए|रुक जाओ|बस|बस करो|चुप|चुप रहो|ठहरो|थांब|थांबा|पुरे|पुरे झाले|स्टॉप)$/, "stop"],
  [/^(सुनना बंद करो|सुनना बंद|अभी मत सुनो|ऐकणे बंद कर|ऐकणे बंद करा|ऐकू नको)$/, "stop listening"],
  [/^(आवाज़ बंद करो|आवाज बंद करो|वॉइस बंद करो|वॉईस बंद करा|आवाज बंद करा)$/, "turn off voice"],
  [/^(रद्द करो|रहने दो|छोड़ो|कैंसल|कैंसल करो|रद्द करा|राहू दे|सोडून द्या|कॅन्सल)$/, "cancel"],
  [/^(मैं कहाँ हूँ|मैं कहां हूं|मैं कहाँ हूं|ये कौन सा पेज है|कौन सा पेज है|मी कुठे आहे|हे कोणते पेज आहे|कोणते पेज आहे)$/, "where am i"],
  [/^(होम|होम पेज|मुख्य पेज|शुरुआत|होम पेजवर जा|होम पेज खोलो|होम पेज उघडा|मुख्यपृष्ठ)$/, "home"],
  [/^(साइन आउट|लॉग आउट|लॉगआउट)( करो| करा)?$/, "sign out"],
  [/^(साइन इन|लॉगिन|लॉग इन)( करो| करा| पेज)?$/, "sign in"],
  [/^(मेरा अकाउंट|मेरा खाता|मेरी प्रोफाइल|प्रोफाइल|माझे खाते|माझे अकाउंट|माझी प्रोफाइल)( खोलो| दिखाओ| उघडा| दाखवा)?$/, "my account"],
  [/^(सेटिंग|सेटिंग्स|सेटिंग्ज)( खोलो| उघडा)?$/, "settings"],
  [/(मेरे|मेरा|मेरी|माझे|माझी|माझा)?\s*(ऑर्डर|ऑर्डर्स|आर्डर)\s*(कहाँ है|कहां है|दिखाओ|बताओ|कुठे आहे|दाखवा|सांगा)?$/, "__orders__"],
  [/^(चेकआउट|चेक आउट|ऑर्डर करो|ऑर्डर कर दो|ऑर्डर प्लेस करो|ऑर्डर दे दो|पेमेंट करो|खरीद लो|ये खरीद लो|ऑर्डर करा|ऑर्डर द्या|ऑर्डर प्लेस करा|चेकआउट करा|पेमेंट करा|विकत घ्या)( करो| करा)?$/, "checkout"],
  [/^(इसके बारे में बताओ|इसके बारे में बताइए|बताओ|विवरण|विवरण बताओ|डिटेल्स|डिटेल बताओ|जानकारी दो|ये क्या है|याबद्दल सांगा|याबद्दल सांग|माहिती द्या|माहिती सांगा|वर्णन|वर्णन सांगा|सांगा|हे काय आहे)$/, "describe it"],
  [/^(कितने का है|इसकी कीमत|कीमत|दाम|कीमत क्या है|कितना है|कितने का|किंमत|किंमत किती|किती आहे|किती रुपये|किती ला आहे)$/, "how much is it"],
];

const CART = /(कार्टमध्ये|कार्टमधे|कार्टमधील|कार्टमधून|कार्टमधे|कार्टचे|कार्टला|कार्ट से|कार्ट में|कार्ट|टोकरी|बास्केट|थैले|कार्ड)/;
const ADD = /(डालो|डाल दो|डाल दीजिए|जोड़ो|जोड़ दो|जोड़िए|ऐड करो|एड करो|ऐड|एड|रख दो|रखो|टाका|टाक|घाला|जोडा|ॲड करा|ऍड करा|अॅड करा|ॲड|add)/;
const REMOVE = /(काढून टाका|काढून टाक|काढून|हटाओ|हटा दो|हटाइए|निकालो|निकाल दो|डिलीट|काढा|काढून टाका|काढ|डिलीट करा|रिमूव)/;
const LOOK = /(क्या है|क्या क्या है|दिखाओ|बताओ|खोलो|देखना|कितने|काय आहे|दाखवा|उघडा|पहा|सांगा|किती|बघा|मध्ये काय)/;
const THIS = /(^|\s)(ये|यह|इसे|इसको|इस|वो|उसे|हे|ते|याला|ह्याला|त्याला|हा|ही)(\s|$)/;

/** Hindi and Marathi words to English command and shop words. */
const WORDS: [string, string][] = [
  // asking
  ["दिखाओ", "show me"], ["दिखाइए", "show me"], ["दिखा दो", "show me"], ["दिखाना", "show me"], ["दिखा", "show me"],
  ["दाखवा", "show me"], ["दाखव", "show me"], ["दाखवाल का", "show me"], ["दाखवशील का", "show me"],
  ["बघायचा आहे", "show me"], ["बघायचे आहे", "show me"], ["बघायची आहे", "show me"], ["बघायचा", "show me"],
  ["बघायचे", "show me"], ["बघायची", "show me"], ["बघू", "show me"], ["बघा", "show me"], ["पाहू", "show me"],
  ["पाहायचे आहे", "show me"], ["शोधून दाखवा", "find"], ["आहेत का", "do you have"], ["मिळतील का", "do you have"], ["दाखवून द्या", "show me"], ["ढूंढो", "find"], ["ढूँढो", "find"],
  ["खोजो", "find"], ["शोधा", "find"], ["शोध", "find"], ["खोलो", "open"], ["उघडा", "open"],
  ["चाहिए", "i want"], ["चाहिये", "i want"], ["खरीदना है", "i want to buy"], ["खरीदना", "buy"], ["लेना है", "i want"],
  ["हवा आहे", "i want"], ["हवे आहे", "i want"], ["हवी आहे", "i want"], ["हवा", "i want"], ["हवे", "i want"], ["हवी", "i want"],
  ["पाहिजे", "i want"], ["घ्यायचा आहे", "i want to buy"], ["घ्यायची आहे", "i want to buy"], ["घ्यायचे आहे", "i want to buy"],
  ["विकत", "buy"], ["है क्या", "do you have"], ["आहे का", "do you have"], ["मिलेगा", "do you have"], ["मिळेल का", "do you have"],
  // yes / no / payment
  ["हाँ", "yes"], ["हां", "yes"], ["होय", "yes"], ["नहीं", "no"], ["नही", "no"], ["नाही", "no"], ["नको", "no"],
  ["कैश ऑन डिलीवरी", "cash on delivery"], ["कैश ऑन डिलिवरी", "cash on delivery"], ["कॅश ऑन डिलिव्हरी", "cash on delivery"],
  ["डिलीवरी पर", "cash on delivery"], ["नकद", "cash"], ["नगद", "cash"], ["कैश", "cash"], ["कॅश", "cash"], ["रोख", "cash"],
  ["ऑनलाइन", "online"], ["ऑनलाईन", "online"], ["यूपीआई", "upi"], ["नया पता", "new address"], ["नवीन पत्ता", "new address"],
  ["दूसरा पता", "new address"], ["दुसरा पत्ता", "new address"],
  // the cart
  ["कार्ट", "cart"], ["टोकरी", "cart"], ["बास्केट", "cart"], ["कार्टमध्ये", "in cart"], ["कार्टमधे", "in cart"],
  ["कार्टमधील", "in cart"], ["कार्टचे", "cart"], ["कार्टला", "to cart"],
  // shop words
  ["फोन", "phone"], ["फ़ोन", "phone"], ["फोन्स", "phones"], ["मोबाइल", "phone"], ["मोबाईल", "phone"], ["स्मार्टफोन", "smartphone"],
  ["लैपटॉप", "laptop"], ["लॅपटॉप", "laptop"], ["लेपटॉप", "laptop"], ["कंप्यूटर", "computer"], ["कॉम्प्युटर", "computer"],
  ["टैबलेट", "tablet"], ["टॅबलेट", "tablet"], ["आईपैड", "ipad"], ["आयपॅड", "ipad"], ["आईफोन", "iphone"], ["आयफोन", "iphone"],
  ["हेडफोन", "headphones"], ["हेडफ़ोन", "headphones"], ["ईयरफोन", "earphones"], ["इयरफोन", "earphones"], ["चार्जर", "charger"],
  ["घड़ी", "watch"], ["घडी", "watch"], ["घड़ियां", "watch"], ["घड्याळ", "watch"], ["घड्याळे", "watch"], ["वॉच", "watch"],
  ["जूते", "shoes"], ["जूता", "shoes"], ["जूतों", "shoes"], ["शूज़", "shoes"], ["शूज", "shoes"], ["बूट", "shoes"],
  ["चप्पल", "slipper"], ["चपला", "slipper"], ["सैंडल", "sandal"], ["सँडल", "sandal"], ["स्नीकर्स", "sneakers"],
  ["कपड़े", "clothes"], ["कपडे", "clothes"], ["शर्ट", "shirt"], ["कमीज़", "shirt"], ["कमीज", "shirt"], ["सदरा", "shirt"],
  ["टी शर्ट", "tshirt"], ["ड्रेस", "dress"], ["फ्रॉक", "frock"], ["टॉप", "top"], ["कुर्ता", "kurta"], ["साड़ी", "saree"], ["साडी", "saree"], ["साड्या", "saree"], ["पँट", "pants"], ["पॅन्ट", "pants"],
  ["जीन्स", "jeans"], ["परफ्युम", "perfume"], ["चष्मा", "sunglasses"], ["खेळणी", "toys"], ["पुस्तक", "book"],
  ["मोबाइल्स", "phone"], ["मोबाईल्स", "phone"], ["फोन्सची", "phone"], ["कपड्यांचे", "clothes"], ["कपडे", "clothes"],
 
  ["बैग", "bag"], ["बॅग", "bag"], ["थैला", "bag"], ["पिशवी", "bag"], ["पर्स", "handbag"], ["हैंडबैग", "handbag"],
  ["परफ्यूम", "perfume"], ["परफ़्यूम", "perfume"], ["इत्र", "perfume"], ["खुशबू", "perfume"], ["अत्तर", "perfume"], ["सुगंध", "perfume"],
  ["चश्मा", "sunglasses"], ["धूप का चश्मा", "sunglasses"], ["सनग्लास", "sunglasses"], ["गॉगल", "sunglasses"], ["गॉगल्स", "sunglasses"],
  ["गहने", "jewellery"], ["ज्वेलरी", "jewellery"], ["दागिने", "jewellery"], ["अंगूठी", "ring"], ["अंगठी", "ring"], ["हार", "necklace"],
  ["झुमके", "earrings"], ["कानातले", "earrings"],
  ["रसोई", "kitchen"], ["किचन", "kitchen"], ["स्वयंपाकघर", "kitchen"], ["बर्तन", "kitchen"], ["भांडी", "kitchen"],
  ["फर्नीचर", "furniture"], ["फर्निचर", "furniture"], ["सोफा", "sofa"], ["बिस्तर", "bed"], ["पलंग", "bed"], ["कुर्सी", "chair"],
  ["खुर्ची", "chair"], ["मेज़", "table"], ["टेबल", "table"], ["सजावट", "decoration"], ["सजावटीचे", "decoration"],
  ["किराना", "groceries"], ["राशन", "groceries"], ["किराणा", "groceries"], ["सामान", "groceries"], ["फल", "fruit"], ["फळे", "fruit"],
  ["फळ", "fruit"], ["सब्ज़ी", "vegetable"], ["सब्जी", "vegetable"], ["भाजी", "vegetable"], ["दूध", "milk"], ["अंडे", "egg"],
  ["अंडी", "egg"], ["पानी", "water"], ["पाणी", "water"], ["चाय", "tea"], ["चहा", "tea"], ["कॉफी", "coffee"], ["तेल", "oil"],
  ["खेल", "sports"], ["खेळ", "sports"], ["क्रिकेट", "cricket"], ["बल्ला", "bat"], ["बॅट", "bat"], ["गेंद", "ball"], ["चेंडू", "ball"],
  ["फुटबॉल", "football"], ["मेकअप", "makeup"], ["मेकप", "makeup"], ["लिपस्टिक", "lipstick"], ["सौंदर्य", "beauty"], ["क्रीम", "cream"],
  ["क्रिम", "cream"], ["शैम्पू", "shampoo"], ["शाम्पू", "shampoo"], ["साबुन", "soap"], ["साबण", "soap"], ["इलेक्ट्रॉनिक्स", "electronics"],
  ["इलेक्ट्रॉनिक", "electronics"],
  // colours
  ["लाल", "red"], ["काला", "black"], ["काले", "black"], ["काली", "black"], ["काळा", "black"], ["काळे", "black"], ["काळी", "black"],
  ["सफ़ेद", "white"], ["सफेद", "white"], ["पांढरा", "white"], ["पांढरे", "white"], ["पांढरी", "white"], ["नीला", "blue"],
  ["नीले", "blue"], ["नीली", "blue"], ["निळा", "blue"], ["निळे", "blue"], ["निळी", "blue"], ["हरा", "green"], ["हरे", "green"],
  ["हरी", "green"], ["हिरवा", "green"], ["हिरवे", "green"], ["हिरवी", "green"], ["पीला", "yellow"], ["पीले", "yellow"],
  ["पिवळा", "yellow"], ["पिवळे", "yellow"], ["गुलाबी", "pink"], ["सुनहरा", "golden"], ["सोनेरी", "golden"], ["भूरा", "brown"],
  ["भूरे", "brown"], ["तपकिरी", "brown"], ["स्लेटी", "grey"], ["राखाडी", "grey"], ["चांदी", "silver"],
  // brands said in English, written in Devanagari
  ["सैमसंग", "samsung"], ["सॅमसंग", "samsung"], ["एप्पल", "apple"], ["ऐप्पल", "apple"], ["ॲपल", "apple"], ["अ‍ॅपल", "apple"],
  ["वीवो", "vivo"], ["विवो", "vivo"], ["ओप्पो", "oppo"], ["रियलमी", "realme"], ["रिअलमी", "realme"], ["लेनोवो", "lenovo"],
  ["डेल", "dell"], ["आसुस", "asus"], ["एसस", "asus"], ["हुआवेई", "huawei"], ["नाइकी", "nike"], ["नाईकी", "nike"], ["नाइक", "nike"],
  ["गुच्ची", "gucci"], ["रोलेक्स", "rolex"], ["प्राडा", "prada"], ["डायर", "dior"], ["शनेल", "chanel"], ["पूमा", "puma"],
  ["प्यूमा", "puma"], ["एडिडास", "adidas"], ["आदिदास", "adidas"],
  // a few joining words
  ["और", "and"], ["आणि", "and"], ["के लिए", "for"], ["साठी", "for"], ["वाला", ""], ["वाले", ""], ["वाली", ""],
  ["सस्ता", "cheap"], ["सस्ते", "cheap"], ["सस्ती", "cheap"], ["स्वस्त", "cheap"], ["महंगा", "expensive"], ["महाग", "expensive"],
  ["नया", "new"], ["नए", "new"], ["नवीन", "new"], ["अच्छा", "good"], ["चांगला", "good"], ["बढ़िया", "best"], ["सर्वोत्तम", "best"],
  ["पुरुषों", "men's"], ["पुरुष", "men's"], ["मर्दाना", "men's"], ["पुरुषांचे", "men's"], ["महिलाओं", "women's"], ["महिला", "women's"],
  ["लेडीज", "women's"], ["स्त्रियांचे", "women's"], ["बच्चों", "kids"], ["मुलांचे", "kids"],
];

// Little words that carry no meaning for a shop search.
const FILLERS = new Set(
  `मुझे मेरे मेरा मेरी लिए कोई कुछ एक का की के को है हैं हो था में से पर जी प्लीज़ प्लीज कृपया तो भी जरा ज़रा
  मला माझ्या माझ्यासाठी काही एखादा एखादी एखादे आहे आहेत का ची चा चे च्या ला ने त मध्ये वर पण सुद्धा जरा कृपया
  करो करिए करें कीजिए करा कर दे द्या दो देना ना हो हा क्या काय कुछ मधून मधील मधे किमतीचे किमतीचा किमतीची किंमतीचे
  रुपये रुपयांचे रुपयांचा रुपयांची रुपयाचे वाले माझं तुमच्याकडे आपल्याकडे`.split(/\s+/),
);

// Marathi joins endings onto words ("फोनची", "बुटांचे"): try without them.
const SUFFIXES = ["मध्ये", "मधील", "मधे", "पेक्षा", "साठी", "ांच्या", "ांचे", "ांची", "ांचा", "च्या", "ची", "चा", "चे", "ला", "ना", "ने", "त", "ं", "ां", "ों", "ें", "े"];

const WORD_MAP = new Map(WORDS);

function lookup(word: string): string | null {
  if (WORD_MAP.has(word)) return WORD_MAP.get(word)!;
  for (const suffix of SUFFIXES) {
    if (word.length > suffix.length + 1 && word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length);
      if (WORD_MAP.has(stem)) return WORD_MAP.get(stem)!;
    }
  }
  return null;
}

// Devanagari to Latin letters, for product names said in English but written in
// Hindi ("हेडफोन"): the server matches the result against the catalog.
const VOWELS: Record<string, string> = { अ: "a", आ: "a", इ: "i", ई: "i", उ: "u", ऊ: "u", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o", ॲ: "a", ऋ: "ri" };
const SIGNS: Record<string, string> = { "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "a", "ृ": "ri", "ं": "n", "ँ": "n", "ः": "h" };
const CONSONANTS: Record<string, string> = {
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n", ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n",
  त: "t", थ: "th", द: "d", ध: "dh", न: "n", प: "p", फ: "f", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", ळ: "l", व: "v",
  श: "sh", ष: "sh", स: "s", ह: "h", क़: "q", ख़: "kh", ग़: "g", ज़: "z", ड़: "d", ढ़: "rh", फ़: "f",
};

function transliterate(word: string): string {
  const chars = Array.from(word.normalize("NFC")).filter((c) => c !== "़");
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c in CONSONANTS) {
      out += CONSONANTS[c];
      const next = chars[i + 1];
      const after = chars[i + 2];
      // The inherent "a" is dropped before a virama or vowel sign, at the end of
      // a word, and (usually) before a consonant that has its own vowel sign.
      const silent = next === undefined || next === "्" || next in SIGNS || (next in CONSONANTS && after in SIGNS);
      if (!silent) out += "a";
    } else if (c in SIGNS) out += SIGNS[c];
    else if (c in VOWELS) out += VOWELS[c];
    else if (c !== "्") out += c;
  }
  return out;
}

// Hindi and Marathi words as the recogniser may write them in English letters.
// Words that are also English ("me", "do", "he", "main") only count once the
// phrase is clearly Hindi or Marathi.
const ROMAN: Record<string, string> = {
  // Hindi
  kar: "कर", mujhe: "मुझे", mujhko: "मुझे", mera: "मेरा", mere: "मेरे", meri: "मेरी", kya: "क्या", hai: "है", hain: "हैं",
  dikhao: "दिखाओ", dikhaao: "दिखाओ", dikhaiye: "दिखाइए", dikhayiye: "दिखाइए", dikha: "दिखा", chahiye: "चाहिए", chahie: "चाहिए",
  agla: "अगला", agle: "अगले", agli: "अगली", aage: "आगे", pichla: "पिछला", wapas: "वापस", vapas: "वापस", jao: "जाओ",
  peeche: "पीछे", haan: "हाँ", nahi: "नहीं", nahin: "नहीं", nai: "नहीं", mein: "में", kam: "कम",
  tak: "तक", zyada: "ज़्यादा", jyada: "ज़्यादा", upar: "ऊपर", neeche: "नीचे", niche: "नीचे", dalo: "डालो", daalo: "डालो",
  daal: "डाल", jodo: "जोड़ो", hatao: "हटाओ", hata: "हटा", nikalo: "निकालो", batao: "बताओ", bataiye: "बताइए",
  bata: "बता", iske: "इसके", iska: "इसका", isko: "इसको", ise: "इसे", isse: "इसे", baare: "बारे", bare: "बारे",
  kitne: "कितने", kitna: "कितना", keemat: "कीमत", kimat: "कीमत", daam: "दाम", madad: "मदद", phir: "फिर", fir: "फिर",
  dobara: "दोबारा", bolo: "बोलो", ruko: "रुको", rukiye: "रुकिए", karo: "करो", kariye: "करिए", nambar: "नंबर",
  pehla: "पहला", pahla: "पहला", pehle: "पहले", doosra: "दूसरा", dusra: "दूसरा", doosre: "दूसरे", teesra: "तीसरा",
  tisra: "तीसरा", chautha: "चौथा", aakhri: "आखिरी", akhri: "आखिरी", hazaar: "हज़ार", hazar: "हज़ार", hajar: "हजार",
lakh: "लाख", rupaye: "रुपये", rupay: "रुपये", rupye: "रुपये", teen: "तीन", paanch: "पांच",
  panch: "पांच", das: "दस", bees: "बीस", tees: "तीस", chalis: "चालीस", pachas: "पचास", joote: "जूते", jute: "जूते",
  kapde: "कपड़े", ghadi: "घड़ी", lal: "लाल", kala: "काला", kaala: "काला", kale: "काले", safed: "सफ़ेद", neela: "नीला",
  kahan: "कहाँ", kaha: "कहाँ", hoon: "हूँ", hun: "हूँ", bhasha: "भाषा", badlo: "बदलो", badal: "बदल", sasta: "सस्ता",
  saste: "सस्ते", wala: "वाला", wale: "वाले", wali: "वाली", vala: "वाला", ji: "जी", theek: "ठीक", thik: "ठीक",
  // Marathi
  mala: "मला", maza: "माझा", majha: "माझा", maze: "माझे", majhe: "माझे", mazi: "माझी", majhi: "माझी", mazya: "माझ्या",
  majhya: "माझ्या", kay: "काय", aahe: "आहे", ahe: "आहे", dakhva: "दाखवा", dakhava: "दाखवा", dakhwa: "दाखवा",
  pahije: "पाहिजे", hava: "हवा", havi: "हवी", pudhcha: "पुढचा", pudhacha: "पुढचा", pudhe: "पुढे",
  mage: "मागे", hoy: "होय", nako: "नको", taka: "टाका", taak: "टाका", ghala: "घाला", kadha: "काढा", sanga: "सांगा",
  sang: "सांग", yabaddal: "याबद्दल", kimmat: "किंमत", kiti: "किती", madat: "मदत", punha: "पुन्हा", thamba: "थांबा",
  thamb: "थांब", kuthe: "कुठे", aat: "आत", atle: "आतले", peksha: "पेक्षा", kami: "कमी", jast: "जास्त",
  paryant: "पर्यंत", hajaranchya: "हजारांच्या", badla: "बदला", kara: "करा", madhe: "मध्ये", madhye: "मध्ये",
  madhun: "मधून", pahila: "पहिला", vis: "वीस", ghadyal: "घड्याळ", chalel: "चालेल",
  barobar: "बरोबर", ani: "आणि", ajun: "अजून", aankhi: "आणखी",
};
const ROMAN_WEAK: Record<string, string> = {
  me: "में", main: "मैं", do: "दो", se: "से", ka: "का", ki: "की", ke: "के", ko: "को", he: "हे", ho: "हो", ja: "जा",
  char: "चार", cart: "कार्ट", kart: "कार्ट", card: "कार्ट", order: "ऑर्डर", orders: "ऑर्डर", number: "नंबर",
  phone: "फोन", ha: "हा", mai: "में", dal: "डाल", han: "हाँ", mi: "मी", don: "दोन", boot: "बूट", have: "हवे", de: "दे", na: "ना",
};

/** Hindi or Marathi in English letters, or mixed with English words, written in Devanagari. */
function toDevanagari(text: string): string {
  const words = normalise(text).split(" ");
  const hasDevanagari = /[ऀ-ॿ]/.test(text);
  const strong = words.some((w) => w in ROMAN);
  if (!hasDevanagari && !strong) return text;
  return words.map((w) => ROMAN[w] ?? ROMAN_WEAK[w] ?? w).join(" ");
}

/**
 * Turn what a shopper said in Hindi or Marathi into the English command the
 * assistant understands. English passes through with mishearings fixed.
 */
export function toCommand(text: string, lang: Lang): string {
  if (lang !== "en") text = toDevanagari(text);
  if (lang === "en" || !/[ऀ-ॿ]/.test(text)) return fixMishearings(text);

  let t = normalise(text).replace(/[।॥]/g, " ");
  t = numbersToDigits(t);
  for (const [pattern, to] of PRICE_PATTERNS) t = t.replace(pattern, to);
  t = t.replace(/\s+/g, " ").trim();

  // Picking from a list: "नंबर दो", "दूसरा वाला", "3 नंबर", "तिसरा".
  const num =
    t.match(/(?:नंबर|नम्बर|क्रमांक|number)\s*(\d+)/)?.[1] ??
    t.match(/(\d+)\s*(?:नंबर|नम्बर|क्रमांक|वाला|वाली|वाले|वाल्या)/)?.[1] ??
    (() => {
      if (/(पता|पत्ता)/.test(t)) return undefined; // "दूसरा पता" is another address
      const word = t.split(" ").find((w) => w in ORDINALS);
      if (!word) return undefined;
      const n = ORDINALS[word];
      return n === -1 ? "last" : String(n);
    })();
  const pickPhrase = num ? (num === "last" ? "the last one" : `number ${num}`) : null;

  const core = withoutPolite(t);
  for (const [pattern, english] of COMMANDS) {
    if (pattern.test(t) || (core && pattern.test(core))) {
      if (english === "__orders__") {
        if (!ADD.test(t) && !/(करो|करा|प्लेस|दे दो|द्या)$/.test(t)) return "my orders";
        continue;
      }
      return english;
    }
  }

  // Price or details of the product, however it's asked.
  if (!ADD.test(t) && !CART.test(t) && !/\d/.test(t)) {
    if (/(किंमत|किमत|कीमत|दाम|कितने का|कितने की|कितना है|किती ला|किती रुपये|किती पैसे|किती आहे|कितने रुपये)/.test(t)) return "how much is it";
    if (/(बद्दल|बारे में|माहिती|जानकारी|विवरण|वर्णन|डिटेल|डिटेल्स|तपशील|फीचर्स)/.test(t)) return "describe it";
  }

  // The cart: remove, add, or what's in it. Remove first: "काढून टाका" ends in "टाका".
  if (REMOVE.test(t)) {
    const rest = translateWords(t.replace(REMOVE, " ").replace(ADD, " ").replace(CART, " ").replace(THIS, " "));
    return rest ? `remove ${rest} from my cart` : "remove it from my cart";
  }
  if (ADD.test(t) && (CART.test(t) || THIS.test(t) || pickPhrase)) {
    if (pickPhrase) return `add ${pickPhrase} to my cart`;
    const pointing = THIS.test(t);
    const rest = translateWords(t.replace(ADD, " ").replace(CART, " ").replace(THIS, " "));
    if (!rest) return "add it to my cart";
    return pointing ? `add this ${rest} to my cart` : `add ${rest} to my cart`;
  }
  if (REMOVE.test(t)) {
    const rest = translateWords(t.replace(REMOVE, " ").replace(CART, " ").replace(THIS, " "));
    return rest ? `remove ${rest} from my cart` : "remove it from my cart";
  }
  if (CART.test(t) && (LOOK.test(t) || t.replace(CART, "").trim().split(" ").length <= 2)) return "what's in my cart";

  if (pickPhrase && t.split(" ").length <= 4) return pickPhrase;

  const english = translateWords(t);
  // A request for things to look at: make it read like one.
  // Answers to questions (payment, address) stay as they are.
  return /^(show|find|i want|do you have|open|search|buy|under|over)\b/.test(english) ||
    /\b(cash|online|upi|new address|yes|no)\b/.test(english) || !english
    ? english
    : `show me ${english}`;
}

function translateWords(text: string): string {
  let t = replaceAll(text, WORDS.filter(([from]) => from.includes(" ")));
  t = t
    .split(" ")
    .map((w) => {
      if (!w || FILLERS.has(w)) return "";
      if (!/[ऀ-ॿ]/.test(w)) return w;
      const found = lookup(w);
      if (found !== null) return found;
      return transliterate(w);
    })
    .filter(Boolean)
    .join(" ");
  // "show me ... show me" from Hindi word order: keep one, at the front.
  const verbs = t.match(/\b(show me|find|i want to buy|i want|do you have|open)\b/g);
  if (verbs) {
    const verb = verbs[0];
    t = `${verb} ${t.replace(/\b(show me|find|i want to buy|i want|do you have|open)\b/g, " ")}`;
  }
  return t.replace(/\s+/g, " ").trim();
}
