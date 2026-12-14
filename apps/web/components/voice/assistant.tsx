"use client";

/**
 * The hands-free voice assistant.
 *
 * Once started (one key press or tap, which browsers require before a page may
 * speak), it keeps listening and holds a conversation: it reads results as a
 * numbered list, follows "number two", "next" and "add it to my cart", and runs
 * the whole checkout by voice, including dictating a delivery address.
 *
 * Listening uses the browser's built-in speech recognition where available
 * (Chrome, Edge, Safari). Elsewhere it records from the microphone, detects
 * when you start and stop talking, and sends the audio to the server's Whisper
 * model, so it stays hands-free either way.
 */

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { useAnnouncer } from "@/components/providers/announcer";
import { useAuth } from "@/components/providers/auth";
import { useCart } from "@/components/providers/cart";
import { usePreferences } from "@/components/providers/preferences";
import { api, ApiError, errorMessage, isAbort, isTimeout } from "@/lib/api";
import { getRecognition, normalise, referencedNumber, spokenDigits, yesNo, type Recognition } from "@/lib/speech";
import type { Address, Cart, Order, PaymentMethod, ProductDetail, VoiceProduct, VoiceResponse } from "@/lib/types";
import { bestGuess, languageRequest, speechLang, toCommand, wantsLanguageMenu, type Lang } from "@/lib/voice-language";
import { ADDRESS_LABELS, messages, sayPrice } from "@/lib/voice-messages";
import { toWav16k } from "@/lib/wav";

export type AssistantStatus = "off" | "starting" | "listening" | "sleeping" | "thinking" | "speaking";

export interface LogEntry {
  id: number;
  who: "you" | "assistant";
  text: string;
}

interface Ctx {
  status: AssistantStatus;
  engine: "browser" | "server" | null;
  interim: string;
  log: LogEntry[];
  /** 0–1 microphone level, for the visual indicator. */
  level: React.RefObject<number>;
  /** Start voice shopping; with a language, skip asking which one. */
  start: (lang?: Lang) => void;
  stop: () => void;
  toggleSleep: () => void;
  submit: (text: string) => void;
}

const AssistantContext = createContext<Ctx | null>(null);

const READ_AT_ONCE = 3;

const WAKE =
  /\b(hey|hi|hello|ok|okay)?\s*(voca ?mart|vocal ?mart|voca)\b|\b(wake up|start listening|resume|i'?m back)\b|वोका|वोकामार्ट|वोकमार्ट|सुनो|सुनिए|ऐका|उठो/;
// "Stop" while the assistant is talking, in any of the three languages.
const BARGE_IN = /^\s*(stop|quiet|cancel|enough|shut up|okay stop|ok stop|wait|रुको|रुकिए|बस|चुप|थांबा|थांब|पुरे)/i;

/** A dialog step that gets first refusal on whatever the user says next. */
interface Dialog {
  name: string;
  help: string;
  handle: (t: string, raw: string) => Promise<boolean> | boolean;
}

function spell(code: string) {
  return code.split("").join(" ");
}

function shortAddress(a: Pick<Address, "label" | "address_line1" | "city">) {
  return `${a.label}: ${a.address_line1}, ${a.city}`;
}

type PageSpeech = "pageAccount" | "pageSignIn" | "pageRegister" | "pageSettings" | "pageAll";

const PAGES: { words: string; url: string; speech: PageSpeech; needsAccount?: boolean }[] = [
  { words: "account|my account|profile|my profile|my details|settings for my account", url: "/account", speech: "pageAccount", needsAccount: true },
  { words: "sign in|signin|log in|login|sign in page|login page", url: "/login", speech: "pageSignIn" },
  { words: "register|sign up|signup|create (an )?account|join", url: "/register", speech: "pageRegister" },
  { words: "accessibility|accessibility settings|settings|voice settings|preferences|voice commands|commands page|help page", url: "/accessibility", speech: "pageSettings" },
  { words: "all products|everything|the store|the shop|shop|store|catalog|catalogue", url: "/products", speech: "pageAll" },
];

/** A page named on its own, with or without "go to", "open", "the" or "page". */
function pageTarget(t: string) {
  const m = t.match(/^(?:(?:please )?(?:go to|open|open up|take me to|bring me to|show me|show|visit|navigate to|switch to|i want to (?:go to|see))\s+)?(?:the |my )?(.+?)(?:\s+(?:page|section|screen|tab))?(?: please)?$/);
  if (!m) return null;
  const rest = m[1];
  return PAGES.find((p) => new RegExp(`^(?:${p.words})$`).test(rest)) ?? null;
}

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const { refresh: refreshCart } = useCart();
  const { prefs, setPref } = usePreferences();
  const { speak, stopSpeaking, setAssistantSink } = useAnnouncer();
  // The language in use, updated at once when the shopper switches.
  const langRef = useRef<Lang>(prefs.language);
  const m = useCallback(() => messages(langRef.current), []);
  const money = useCallback((amount: string | number) => sayPrice(amount, langRef.current), []);
  // The command handler, for dialogs defined before it.
  const understandRef = useRef<(raw: string, spoken?: string) => Promise<void>>(async () => {});
  // Set when the browser can't listen in the chosen language and we listen in another.
  const fallbackFrom = useRef<Lang | null>(null);
  // Shop words from the catalog, for choosing between the recogniser's guesses.
  const vocabulary = useRef<Set<string>>(new Set());

  const [status, setStatusState] = useState<AssistantStatus>("off");
  const [engine, setEngine] = useState<"browser" | "server" | null>(null);
  const [interim, setInterim] = useState("");
  const [log, setLog] = useState<LogEntry[]>([]);
  const [srMessage, setSrMessage] = useState("");

  // Everything the event handlers need, kept in refs so long-lived recognition
  // callbacks always see the current values.
  const statusRef = useRef<AssistantStatus>("off");
  const deps = useRef({ router, pathname, user, logout, refreshCart, prefs });
  const recognition = useRef<Recognition | null>(null);
  const media = useRef<{ stream: MediaStream; ctx: AudioContext; timer: ReturnType<typeof setInterval> } | null>(null);
  const level = useRef(0);
  const wantListening = useRef(false);
  const speaking = useRef(false);
  const ignoreUntil = useRef(0);
  const lastReply = useRef("");
  const dialog = useRef<Dialog | null>(null);
  const results = useRef<VoiceProduct[]>([]);
  const offset = useRef(0);
  const currentIndex = useRef(-1);
  const quietPageUntil = useRef(0);
  const logId = useRef(0);
  const busy = useRef(false);
  // The command being worked on; a newer one cancels it instead of being ignored.
  const inFlight = useRef<AbortController | null>(null);
  const spokeAt = useRef(0);
  // Late-bound callbacks, for handlers defined before the functions they call.
  const startServerEngineRef = useRef<() => Promise<void>>(async () => {});
  const stopRef = useRef<() => void>(() => {});
  const srToggle = useRef(false);

  useEffect(() => {
    deps.current = { router, pathname, user, logout, refreshCart, prefs };
    langRef.current = prefs.language;
    const rec = recognition.current;
    if (rec && fallbackFrom.current === null && rec.lang !== speechLang(prefs.language)) {
      rec.lang = speechLang(prefs.language);
      try {
        rec.abort(); // restarts in the new language
      } catch {
        /* not running */
      }
    }
  }, [router, pathname, user, logout, refreshCart, prefs]);

  const setStatus = useCallback((s: AssistantStatus) => {
    statusRef.current = s;
    setStatusState(s);
  }, []);

  const addLog = useCallback((who: LogEntry["who"], text: string) => {
    logId.current += 1;
    const entry = { id: logId.current, who, text };
    setLog((prev) => [...prev.slice(-11), entry]);
  }, []);

  // ---------------------------------------------------------------- speaking

  const resting = useCallback((): AssistantStatus => {
    if (!wantListening.current) return "off";
    return statusRef.current === "sleeping" ? "sleeping" : "listening";
  }, []);

  const say = useCallback(
    (text: string, opts: { keepStatus?: boolean; transient?: boolean } = {}) => {
      if (!opts.transient) {
        lastReply.current = text;
        addLog("assistant", text);
      }
      const afterwards = opts.keepStatus ? statusRef.current : resting();
      if (deps.current.prefs.replyVia === "screen-reader") {
        // Let the user's screen reader voice it; estimate how long that takes so
        // we don't transcribe it back as a command.
        srToggle.current = !srToggle.current;
        setSrMessage(text + (srToggle.current ? "​" : ""));
        ignoreUntil.current = Date.now() + Math.min(12000, 600 + text.split(" ").length * 330);
        setStatus(afterwards === "off" ? "off" : afterwards);
        return;
      }
      speaking.current = true;
      setStatus("speaking");
      speak(text, {
        lang: langRef.current,
        onEnd: () => {
          speaking.current = false;
          spokeAt.current = Date.now();
          // A little grace period: recognition can deliver the tail of our own voice late.
          ignoreUntil.current = Date.now() + 500;
          if (statusRef.current === "speaking") setStatus(afterwards === "speaking" ? resting() : afterwards);
        },
      });
    },
    [addLog, resting, setStatus, speak],
  );

  const interrupt = useCallback(() => {
    stopSpeaking();
    speaking.current = false;
    ignoreUntil.current = Date.now() + 300;
    if (statusRef.current === "speaking") setStatus(resting());
  }, [resting, setStatus, stopSpeaking]);

  /** Navigate without the destination page's own announcement talking over us. */
  const go = useCallback((url: string) => {
    quietPageUntil.current = Date.now() + 4000;
    deps.current.router.push(url);
  }, []);

  // ---------------------------------------------------------------- results

  /** Products on screen, in order, falling back to the last spoken search. */
  const currentList = useCallback((): VoiceProduct[] => {
    const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-product-slug]"));
    if (cards.length) {
      return cards.map((el) => ({
        slug: el.dataset.productSlug!,
        name: el.dataset.productName ?? "",
        price: el.dataset.productPrice ?? "0",
        spoken_price: sayPrice(el.dataset.productPrice ?? "0", langRef.current),
        in_stock: el.dataset.productInStock === "true",
      }));
    }
    return results.current;
  }, []);

  const readResults = useCallback(
    (from: number) => {
      const list = currentList();
      const msg = m();
      if (!list.length) {
        say(msg.noList);
        return;
      }
      if (from >= list.length) {
        say(msg.allRead(list.length));
        return;
      }
      const chunk = list.slice(from, from + READ_AT_ONCE);
      offset.current = from + chunk.length;
      const lines = chunk.map((p, i) => `${from + i + 1}: ${p.name}, ${p.spoken_price}${p.in_stock ? "" : `, ${msg.outOfStockShort}`}.`);
      const more = offset.current < list.length ? msg.sayNextForMore : msg.lastOfThem;
      say(`${lines.join(" ")} ${msg.pickNumber} ${more}`);
    },
    [currentList, m, say],
  );

  /** A product described in the shopper's language (the server writes it). */
  /** The product and its description in the shopper's language, fetched together. */
  const fetchProduct = useCallback(async (slug: string): Promise<{ p: ProductDetail; text: string }> => {
    const product = api<ProductDetail>(`/products/${slug}`);
    if (langRef.current === "en") {
      const p = await product;
      return { p, text: p.accessible_description };
    }
    const spoken = api<VoiceResponse>("/voice/text", {
      body: { text: "describe it", path: `/products/${slug}`, product_slug: slug, lang: langRef.current },
      timeoutMs: 8000,
    }).catch(() => null);
    const [p, res] = await Promise.all([product, spoken]);
    return { p, text: res?.speech || p.accessible_description };
  }, []);

  const openProduct = useCallback(
    async (slug: string, index: number) => {
      currentIndex.current = index;
      go(`/products/${slug}`);
      setStatus("thinking");
      try {
        const { p, text } = await fetchProduct(slug);
        say(`${text} ${m().productAction(p.in_stock)}`);
      } catch (err) {
        say(errorMessage(err));
      }
    },
    [fetchProduct, go, m, say, setStatus],
  );

  // ---------------------------------------------------------------- server

  const startCheckoutRef = useRef<() => Promise<void>>(async () => {});

  const askServer = useCallback(
    async (text: string, productSlug?: string) => {
      setStatus("thinking");
      const { pathname: path } = deps.current;
      const slug = productSlug ?? (path.startsWith("/products/") ? path.split("/")[2] : undefined);
      // Never leave someone in silence: if the server is slow, say so.
      const cue = setTimeout(() => {
        if (statusRef.current === "thinking") say(m().oneMoment, { transient: true, keepStatus: true });
      }, 1500);
      let res: VoiceResponse;
      try {
        res = await api<VoiceResponse>("/voice/text", {
          body: { text, path, product_slug: slug, lang: langRef.current },
          signal: inFlight.current?.signal,
          timeoutMs: 15000,
        });
      } finally {
        clearTimeout(cue);
      }
      if (res.cart_updated) await deps.current.refreshCart();
      if (res.products.length) {
        results.current = res.products;
        offset.current = Math.min(READ_AT_ONCE, res.products.length);
        currentIndex.current = -1;
      }
      if (res.intent === "checkout" && deps.current.user && res.action.url === "/checkout") {
        await startCheckoutRef.current();
        return;
      }
      const url = res.action.type === "navigate" ? res.action.url : null;
      if (url && url !== path) go(url === "/login" ? `/login?next=${encodeURIComponent(path)}` : url);
      say(res.speech);
    },
    [go, m, say, setStatus],
  );

  // ---------------------------------------------------------------- checkout

  const startCheckout = useCallback(async () => {
    const { user: u, pathname: path } = deps.current;
    const msg = m();
    if (!u) {
      go(`/login?next=${encodeURIComponent("/checkout")}`);
      say(msg.checkoutSignIn);
      return;
    }
    setStatus("thinking");
    const [cart, addresses] = await Promise.all([api<Cart>("/cart"), api<Address[]>("/users/me/addresses")]);
    if (!cart.items.length) {
      say(msg.cartEmptyCheckout);
      return;
    }
    if (path !== "/checkout") go("/checkout");

    const items =
      cart.items.length <= 3
        ? cart.items.map((i) => `${i.quantity} ${i.product.name}`).join(", ")
        : msg.items(cart.item_count);
    const shipping = Number(cart.shipping_fee) === 0 ? msg.freeDelivery : msg.deliveryFee(money(cart.shipping_fee));
    const summary = msg.summary(items, money(cart.total), shipping);

    let address: Address | null = addresses.find((a) => a.is_default) ?? addresses[0] ?? null;
    let method: PaymentMethod = "COD";

    const confirm = () => {
      const how = method === "COD" ? msg.payCod : msg.payOnline;
      dialog.current = {
        name: "confirm",
        help: msg.confirmHelp,
        handle: async (t) => {
          const answer = yesNo(t);
          if (answer === "no") {
            dialog.current = null;
            say(msg.notPlaced);
            return true;
          }
          if (answer !== "yes") return false;
          dialog.current = null;
          setStatus("thinking");
          try {
            const order = await api<Order>("/orders/checkout", {
              body: { address_id: address!.id, payment_method: method },
            });
            await deps.current.refreshCart();
            go(`/orders/${order.order_number}`);
            const ref = spell(order.order_number.slice(-6));
            say(method === "COD" ? msg.placedCod(ref, money(order.total)) : msg.placedOnline(ref));
          } catch (err) {
            say(msg.orderFailed(errorMessage(err)));
          }
          return true;
        },
      };
      say(msg.confirm(items, money(cart.total), how, shortAddress(address!)));
    };

    const askPayment = (intro = "") => {
      dialog.current = {
        name: "payment",
        help: msg.paymentHelp,
        handle: (t) => {
          if (/\b(new|different|another|change)\b.*\baddress\b/.test(t)) {
            askAddress(() => askPayment());
            return true;
          }
          const other = addresses.find((a) => t.includes(a.label.toLowerCase()));
          if (other && !/\b(cash|online)\b/.test(t)) {
            address = other;
            askPayment(msg.deliveringTo(shortAddress(other)));
            return true;
          }
          if (/\b(cash|cod|c o d|on delivery|when it arrives)\b/.test(t)) method = "COD";
          else if (/\b(online|card|upi|razorpay|net ?banking|wallet|pay now)\b/.test(t)) method = "ONLINE";
          else return false;
          confirm();
          return true;
        },
      };
      const others = addresses.length > 1 ? msg.otherAddress(addresses.find((a) => a.id !== address!.id)!.label) : "";
      say(`${intro} ${intro ? "" : summary} ${msg.askPayment(shortAddress(address!), others)}`.trim());
    };

    const askAddress = (then: () => void, intro = "") => {
      const names = ADDRESS_LABELS[langRef.current];
      // Each part can be named in English (what Hindi and Marathi turn into) or in the shopper's language.
      const fields: { key: keyof Address; label: string; words: RegExp; q: string; parse?: (s: string) => string; check?: (v: string) => string | null }[] = [
        { key: "address_line1", label: names.street, words: /\b(street|road|house)\b|गली|सड़क|रस्ता|मकान/, q: msg.askStreet },
        { key: "city", label: names.city, words: /\bcity\b|शहर/, q: msg.askCity },
        { key: "state", label: names.state, words: /\bstate\b|राज्य/, q: msg.askState },
        {
          key: "postal_code", label: names.pin, words: /\bpin\b|postal|zip|पिन/, q: msg.askPin,
          parse: spokenDigits, check: (v) => (/^\d{6}$/.test(v) ? null : msg.pinProblem),
        },
        {
          key: "phone", label: names.phone, words: /\b(phone|mobile)\b|फ़ोन|फोन|मोबाइल|मोबाईल/, q: msg.askPhone,
          parse: spokenDigits, check: (v) => (/^\d{10,12}$/.test(v) ? null : msg.phoneProblem),
        },
      ];
      const draft: Record<string, string> = {};
      let i = 0;
      let fixing = false;
      const tidy = (s: string) => s.replace(/^(it'?s|it is|my \w+ is|the \w+ is)\s+/i, "").replace(/[.]+$/, "").trim();

      const readBack = () => {
        dialog.current = {
          name: "address-confirm",
          help: msg.addressHelp,
          handle: async (t, raw) => {
            const field = fields.findIndex((f) => f.words.test(t) || f.words.test(raw));
            if (field >= 0) {
              i = field;
              fixing = true;
              ask();
              return true;
            }
            const answer = yesNo(t);
            if (answer === "no") {
              say(msg.whichPart);
              return true;
            }
            if (answer !== "yes") return false;
            setStatus("thinking");
            try {
              const saved = await api<Address>("/users/me/addresses", {
                body: {
                  label: addresses.length ? `Address ${addresses.length + 1}` : "Home",
                  full_name: deps.current.user?.full_name ?? "Customer",
                  country: "India",
                  is_default: addresses.length === 0,
                  ...draft,
                },
              });
              addresses.push(saved);
              address = saved;
              then();
            } catch (err) {
              say(msg.addressFailed(errorMessage(err)));
              i = 0;
              ask();
            }
            return true;
          },
        };
        say(msg.readBack(draft.address_line1, draft.city, draft.state, spell(draft.postal_code), spell(draft.phone)));
      };

      const ask = (prefix = "") => {
        const f = fields[i];
        dialog.current = {
          name: "address",
          help: msg.askingFor(f.label, f.q),
          handle: (_t, raw) => {
            const value = f.parse ? f.parse(raw) : tidy(raw);
            const problem = f.check?.(value) ?? (value ? null : msg.didntCatch);
            if (problem) {
              say(msg.heard(problem, value ? spell(value) : "", f.q));
              return true;
            }
            draft[f.key] = value;
            if (fixing || i === fields.length - 1) readBack();
            else {
              i += 1;
              ask();
            }
            return true;
          },
        };
        say(prefix ? `${prefix} ${f.q}` : f.q);
      };
      ask(intro);
    };

    if (!address) {
      askAddress(() => askPayment(), `${summary} ${msg.needAddress}`);
      return;
    }
    askPayment();
  }, [go, m, money, say, setStatus]);

  useEffect(() => {
    startCheckoutRef.current = startCheckout;
  }, [startCheckout]);

  // ---------------------------------------------------------------- understanding

  const describePage = useCallback((): string => {
    const path = deps.current.pathname;
    const h1 = document.querySelector("main h1")?.textContent?.trim();
    const msg = m();
    if (path === "/") return msg.whereHome;
    if (path === "/products") return msg.whereResults(h1 ?? "products", document.querySelectorAll("[data-product-slug]").length);
    if (path.startsWith("/products/")) return msg.whereProduct(h1 ?? "");
    if (path === "/cart") return msg.whereCart;
    if (path === "/checkout") return msg.whereCheckout;
    if (path.startsWith("/orders")) return msg.whereOrders;
    if (path === "/login" || path === "/register") return msg.whereSignIn;
    return msg.whereOther(h1 ?? "current");
  }, [m]);

  const readOrders = useCallback(async () => {
    const msg = m();
    if (!deps.current.user) {
      go("/login?next=%2Forders");
      say(msg.signInFirst);
      return;
    }
    setStatus("thinking");
    const orders = await api<Order[]>("/orders");
    go("/orders");
    if (!orders.length) {
      say(msg.noOrders);
      return;
    }
    const lines = orders.slice(0, 3).map((o) => {
      const what = o.items.length === 1 ? o.items[0].product_name : msg.items(o.items.length);
      return `${what}, ${money(o.total)}, ${msg.status(o.status)}.`;
    });
    say(msg.ordersSummary(orders.length, lines.join(" ")));
  }, [go, m, money, say, setStatus]);

  // ---------------------------------------------------------------- language

  /** Switch the language the assistant listens and replies in. */
  const setLanguage = useCallback(
    (lang: Lang) => {
      langRef.current = lang;
      fallbackFrom.current = null;
      setPref("language", lang);
      setPref("languageChosen", true);
      const rec = recognition.current;
      if (rec) {
        rec.lang = speechLang(lang);
        try {
          rec.abort(); // restarts in the new language
        } catch {
          /* not running */
        }
      }
      say(messages(lang).languageSet);
    },
    [say, setPref],
  );

  /** Ask which language to use; the next answer picks it. */
  const askLanguage = useCallback(
    (first: boolean) => {
      dialog.current = {
        name: "language",
        help: messages(langRef.current).languageMenu,
        handle: async (t, raw) => {
          dialog.current = null;
          const lang = languageRequest(raw) ?? languageRequest(t);
          if (lang) setLanguage(lang);
          // Not a language: they've started shopping, so carry on in the current one.
          else await understandRef.current(t, raw);
          return true;
        },
      };
      say(first ? messages("en").chooseLanguage : m().languageMenu);
    },
    [m, say, setLanguage],
  );

  const understand = useCallback(
    // raw: the command in English; spoken: exactly what was heard (for dictation).
    async (raw: string, spoken: string = raw) => {
      const t = normalise(raw);
      const path = deps.current.pathname;
      const onProduct = path.startsWith("/products/");
      const msg = m();

      // Languages: "switch to Hindi", "मराठी में बोलो", "change language".
      const lang = dialog.current?.name === "language" ? null : languageRequest(spoken);
      if (lang) {
        dialog.current = null;
        setLanguage(lang);
        return;
      }
      if (wantsLanguageMenu(spoken) || wantsLanguageMenu(t)) {
        askLanguage(false);
        return;
      }

      // Always available.
      if (/^(stop listening|go to sleep|sleep|pause|pause listening|take a break|be quiet for now)$/.test(t)) {
        dialog.current = null;
        setStatus("sleeping");
        say(msg.sleep, { keepStatus: true });
        return;
      }
      if (/^(turn off voice|switch off voice|voice off|exit voice mode|stop voice shopping)$/.test(t)) {
        say(msg.voiceOff);
        setTimeout(() => stopRef.current(), 3500);
        return;
      }
      if (/^(stop|quiet|cancel|never mind|nevermind|forget it|enough)$/.test(t)) {
        const hadDialog = !!dialog.current;
        dialog.current = null;
        say(hadDialog ? msg.cancelled : msg.okay);
        return;
      }
      if (/^(repeat|repeat that|say that again|again|what did you say|pardon|come again|sorry)$/.test(t)) {
        say(lastReply.current || msg.nothingSaid);
        return;
      }
      if (/^(help|what can i say|what can you do|commands|options|how does this work)\b/.test(t)) {
        say(dialog.current ? msg.orCancel(dialog.current.help) : msg.help);
        return;
      }
      if (/^(where am i|what page is this|what('s| is) on (the )?screen|what am i looking at)$/.test(t)) {
        say(describePage());
        return;
      }

      // An open question gets the next answer.
      if (dialog.current) {
        const handled = await dialog.current.handle(t, spoken);
        if (handled) return;
        say(msg.didntGet(dialog.current.help));
        return;
      }

      if (/^(go back|back|previous page)$/.test(t)) {
        deps.current.router.back();
        say(msg.goingBack);
        return;
      }
      if (/^(sign out|log out|logout|signout)$/.test(t)) {
        await deps.current.logout();
        go("/");
        say(msg.signedOut);
        return;
      }
      if (/^((go|take me|bring me) (back )?(to )?(the )?)?(home|home page|homepage|main page|start)$|^start over$/.test(t)) {
        go("/");
        say(msg.home);
        return;
      }

      // Going to a page by name: "open my account", "take me to the sign in page".
      const target = pageTarget(t);
      if (target) {
        const signedIn = !!deps.current.user;
        if (target.needsAccount && !signedIn) {
          go(`/login?next=${encodeURIComponent(target.url)}`);
          say(msg.signInFirst);
        } else if ((target.url === "/login" || target.url === "/register") && signedIn) {
          say(msg.alreadySignedIn);
        } else {
          go(target.url);
          say(msg[target.speech]);
        }
        return;
      }

      // Moving through results.
      if (/^(next|next one|next product|more|show more|more results|continue|keep going|go on)$/.test(t)) {
        const list = currentList();
        if (onProduct && results.current.length) {
          const next = currentIndex.current + 1;
          if (next < results.current.length) await openProduct(results.current[next].slug, next);
          else say(msg.lastResult);
          return;
        }
        if (!list.length) {
          say(msg.nothingToGoThrough);
          return;
        }
        readResults(offset.current);
        return;
      }
      if (/^(previous|previous one|last one|before that)$/.test(t) && onProduct && currentIndex.current > 0) {
        const prev = currentIndex.current - 1;
        await openProduct(results.current[prev].slug, prev);
        return;
      }
      if (/^(read (the )?(list|results)|list|results|read them( again)?|start from the (top|beginning))$/.test(t)) {
        readResults(0);
        return;
      }

      const n = referencedNumber(raw);
      if (n !== null) {
        const list = onProduct && results.current.length ? results.current : currentList();
        const index = n === -1 ? list.length - 1 : n - 1;
        const product = list[index];
        if (!product) {
          say(list.length ? msg.onlyNResults(list.length) : msg.searchFirst);
          return;
        }
        if (list !== results.current) results.current = list;
        if (/\b(add|put|buy|order)\b/.test(t)) {
          const rest = raw.replace(/\b(number|no\.?|option|item|result|product)\s+\w+|\bthe\s+\w+\s+(one|product|item|result)\b/i, "this");
          await askServer(/\bcart\b/i.test(rest) ? rest : `${rest} to my cart`, product.slug);
          return;
        }
        await openProduct(product.slug, index);
        return;
      }

      if (/^(check ?out|checkout now|place (the |my )?order|buy (it |this |them )?now|order (it |this )?now|proceed to (check ?out|payment)|pay( now)?|i('m| am) done( shopping)?|complete (my )?(order|purchase))$/.test(t)) {
        await startCheckout();
        return;
      }
      if (/^((show |read |what are )?my orders|order history|track (my )?orders?|where('s| is) my order)$/.test(t)) {
        await readOrders();
        return;
      }

      if (onProduct) {
        const slug = path.split("/")[2];
        if (/^(how much|what('s| is) the price|price|cost|how much (is it|does it cost)|what does it cost)\b/.test(t)) {
          const p = await api<ProductDetail>(`/products/${slug}`);
          say(msg.costs(p.name, money(p.price), p.in_stock));
          return;
        }
        if (/^(describe( it| this)?|details|more details|tell me (more|about it)|what is (it|this)|read (it|the description|description)|description)$/.test(t)) {
          say((await fetchProduct(slug)).text);
          return;
        }
      }

      await askServer(raw);
    },
    [askLanguage, askServer, currentList, describePage, fetchProduct, go, m, money, openProduct, readOrders, readResults, say, setLanguage, setStatus, startCheckout],
  );

  useEffect(() => {
    understandRef.current = understand;
  }, [understand]);

  const heard = useCallback(
    async (raw: string, typed = false) => {
      const text = raw.trim();
      if (!text) return;
      const t = normalise(text);

      // Typed commands can't be our own voice coming back, so skip these checks.
      if (!typed) {
        // While we're talking, only listen for "stop" (barge-in); anything else is
        // most likely our own voice coming back through the speakers.
        if (speaking.current) {
          if (BARGE_IN.test(t)) interrupt();
          return;
        }
        if (Date.now() < ignoreUntil.current) return;
        // Our own voice, picked up late: a long phrase we said a moment ago.
        const recentlySpoke = Date.now() - spokeAt.current < 3000;
        if (recentlySpoke && t.split(" ").length >= 5 && normalise(lastReply.current).includes(t)) return;

        if (statusRef.current === "sleeping") {
          if (WAKE.test(t)) {
            setStatus("listening");
            say(m().listening);
          }
          return;
        }
      }
      // A new command replaces one still waiting for the server.
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;
      busy.current = true;
      setInterim("");
      // Mishearings fixed ("my car" -> "my cart"); Hindi and Marathi turned into commands.
      const command = toCommand(text, langRef.current);
      // Show what was understood too, so a wrong turn is easy to spot.
      addLog("you", normalise(command) === normalise(text) ? text : `${text}  →  ${command}`);
      const msg = m();
      try {
        await understand(command, text);
      } catch (err) {
        if (controller.signal.aborted || isAbort(err)) {
          // Replaced by a newer command; that one does the talking.
        } else if (isTimeout(err)) {
          say(msg.tooSlow);
        } else if (err instanceof ApiError && err.status === 401) {
          go(`/login?next=${encodeURIComponent(deps.current.pathname)}`);
          say(msg.signInFirst);
        } else if (err instanceof ApiError && err.status === 429) {
          say(msg.tooFast);
        } else if (err instanceof ApiError && err.status >= 500) {
          say(msg.serverDown);
        } else if (err instanceof TypeError) {
          say(msg.offline);
        } else {
          say(msg.wentWrong(errorMessage(err)));
        }
      } finally {
        if (inFlight.current === controller) {
          inFlight.current = null;
          busy.current = false;
          if (statusRef.current === "thinking") setStatus(resting());
        }
      }
    },
    [addLog, go, interrupt, m, resting, say, setStatus, understand],
  );

  // ---------------------------------------------------------------- listening engines

  const startMeter = useCallback(async (onFrame?: (rms: number) => void) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      level.current = Math.min(1, rms * 8);
      onFrame?.(rms);
    }, 50);
    media.current = { stream, ctx, timer };
    return stream;
  }, []);

  const startBrowserEngine = useCallback(
    (Ctor: new () => Recognition) => {
      const rec = new Ctor();
      rec.lang = speechLang(langRef.current);
      rec.continuous = true;
      rec.interimResults = true;
      // Several guesses, so "cart" can win over "car" when it makes more sense in a shop.
      rec.maxAlternatives = 5;
      // Chrome waits a second or more of silence before it calls a phrase final.
      // If the words haven't changed for a short pause, act on them straight away,
      // then restart recognition so the same phrase isn't delivered again.
      let settle: ReturnType<typeof setTimeout> | undefined;
      rec.onresult = (e) => {
        let partial = "";
        clearTimeout(settle);
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) {
            const guesses = Array.from({ length: r.length || 1 }, (_, k) => r[k]?.transcript ?? "").filter(Boolean);
            void heard(langRef.current === "en" ? bestGuess(guesses, vocabulary.current) : guesses[0]);
          }
          else partial += r[0].transcript;
        }
        if (partial.trim() && !speaking.current) {
          settle = setTimeout(() => {
            if (recognition.current !== rec || speaking.current) return;
            void heard(partial);
            setInterim("");
            try {
              rec.abort(); // onend restarts it
            } catch {
              /* not running */
            }
          }, 900);
        }
        if (!speaking.current && statusRef.current !== "sleeping") setInterim(partial);
        // Barge-in on interim results, so "stop" works without waiting for a pause.
        if (speaking.current && BARGE_IN.test(partial)) interrupt();
      };
      rec.onerror = (e) => {
        if (e.error === "language-not-supported" && rec.lang !== "en-IN") {
          // No Marathi recognition: Hindi recognition writes Marathi in the same script.
          // No Hindi either: English recognition, which writes Hindi in English letters (understood too).
          fallbackFrom.current = langRef.current;
          rec.lang = rec.lang === "mr-IN" ? "hi-IN" : "en-IN";
          const lang = langRef.current;
          say(
            lang === "en"
              ? m().wentWrong("")
              : lang === "mr"
                ? "हा ब्राउझर मराठी ऐकू शकत नाही, म्हणून मी दुसऱ्या भाषेत ऐकत आहे. सर्वोत्तम अनुभवासाठी Google Chrome वापरा."
                : "यह ब्राउज़र हिंदी नहीं सुन सकता, इसलिए मैं दूसरी तरह सुन रहा हूँ। सबसे अच्छे अनुभव के लिए Google Chrome इस्तेमाल कीजिए।",
          );
          return; // onend restarts it in the fallback language
        }
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          wantListening.current = false;
          say(m().micBlocked);
        } else if (e.error === "network") {
          // The browser's recognition service is unreachable: switch to the server.
          rec.onend = null;
          recognition.current = null;
          void startServerEngineRef.current();
        }
      };
      // Chrome ends recognition after a while even in continuous mode; keep it going.
      rec.onend = () => {
        if (!wantListening.current) return;
        setTimeout(() => {
          if (!wantListening.current || recognition.current !== rec) return;
          try {
            rec.start();
          } catch {
            /* already started */
          }
        }, 250);
      };
      recognition.current = rec;
      rec.start();
      setEngine("browser");
    },
    [heard, interrupt, m, say],
  );

  const startServerEngine = useCallback(async () => {
    setEngine("server");
    if (typeof MediaRecorder === "undefined") {
      say(m().noRecorder);
      return;
    }
    let recorder: MediaRecorder | null = null;
    let chunks: Blob[] = [];
    let loudFrames = 0;
    let lastLoud = 0;
    let startedAt = 0;

    const send = async (blob: Blob, duration: number) => {
      if (duration < 500) return; // a click or a cough
      setStatus("thinking");
      setInterim("Recognising…");
      try {
        const form = new FormData();
        form.append("audio", await toWav16k(blob), "speech.wav");
        form.append("lang", langRef.current);
        const { transcript } = await api<{ transcript: string }>("/voice/transcribe", { form });
        setInterim("");
        if (transcript.trim()) await heard(transcript);
        else if (statusRef.current === "thinking") setStatus(resting());
      } catch (err) {
        setInterim("");
        say(err instanceof ApiError && err.status === 503 ? m().noServerSpeech : errorMessage(err));
      }
    };

    const stream = await startMeter((rms) => {
      const now = Date.now();
      const quiet = speaking.current || statusRef.current === "thinking" || now < ignoreUntil.current;
      if (!recorder) {
        loudFrames = !quiet && rms > 0.02 ? loudFrames + 1 : 0;
        if (loudFrames >= 3) {
          chunks = [];
          recorder = new MediaRecorder(stream);
          recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
          const rec = recorder;
          rec.onstop = () => void send(new Blob(chunks, { type: rec.mimeType }), Date.now() - startedAt);
          rec.start();
          startedAt = lastLoud = now;
          if (statusRef.current !== "sleeping") setInterim("Hearing you…");
        }
        return;
      }
      if (rms > 0.012) lastLoud = now;
      if (now - lastLoud > 900 || now - startedAt > 8000) {
        recorder.stop();
        recorder = null;
        loudFrames = 0;
      }
    });
  }, [heard, m, resting, say, setStatus, startMeter]);

  useEffect(() => {
    startServerEngineRef.current = startServerEngine;
  }, [startServerEngine]);

  // ---------------------------------------------------------------- lifecycle

  const stop = useCallback(() => {
    wantListening.current = false;
    dialog.current = null;
    const rec = recognition.current;
    recognition.current = null;
    if (rec) {
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        /* not running */
      }
    }
    if (media.current) {
      clearInterval(media.current.timer);
      media.current.stream.getTracks().forEach((track) => track.stop());
      void media.current.ctx.close();
      media.current = null;
    }
    level.current = 0;
    stopSpeaking();
    speaking.current = false;
    setInterim("");
    setEngine(null);
    setStatus("off");
    setAssistantSink(null);
  }, [setAssistantSink, setStatus, stopSpeaking]);

  useEffect(() => {
    stopRef.current = stop;
  }, [stop]);

  const start = useCallback((chosen?: Lang) => {
    if (wantListening.current) return;
    // (Also used directly as a click handler, which passes an event.)
    const lang = typeof chosen === "string" ? chosen : null;
    if (lang) {
      langRef.current = lang;
      setPref("language", lang);
      setPref("languageChosen", true);
    }
    wantListening.current = true;
    setStatus("starting");
    // Pages announce things (results counts, "added to cart"): while the
    // assistant runs, it voices them itself unless it's busy or just navigated.
    setAssistantSink((message) => {
      if (speaking.current || busy.current || Date.now() < quietPageUntil.current) return;
      say(message);
    });
    const name = deps.current.user?.full_name.split(" ")[0] ?? null;
    // Shop words for choosing between recognition guesses (fetched once).
    if (!vocabulary.current.size) {
      void api<string[]>("/voice/vocabulary")
        .then((words) => {
          vocabulary.current = new Set(words);
        })
        .catch(() => undefined);
    }

    const Ctor = getRecognition();
    const begin = async () => {
      try {
        if (Ctor && deps.current.prefs.recognition !== "server") {
          // The meter only drives the on-screen level; recognition has its own microphone.
          await startMeter().catch(() => undefined);
          startBrowserEngine(Ctor);
        } else {
          await startServerEngine();
        }
        // Ask which language to talk in, once per visit, unless it was just picked
        // on the welcome screen.
        const asked = sessionStorage.getItem("vocamart:language-asked") === "1";
        sessionStorage.setItem("vocamart:language-asked", "1");
        if (lang || asked) say(m().greeting(name));
        else askLanguage(true);
      } catch {
        wantListening.current = false;
        setStatus("off");
        say(m().micFailed);
      }
    };
    void begin();
  }, [askLanguage, m, say, setAssistantSink, setPref, setStatus, startBrowserEngine, startMeter, startServerEngine]);

  const toggleSleep = useCallback(() => {
    if (!wantListening.current) {
      start();
      return;
    }
    if (statusRef.current === "sleeping") {
      setStatus("listening");
      say(m().listening);
    } else {
      interrupt();
      setStatus("sleeping");
      setInterim("");
    }
  }, [interrupt, m, say, setStatus, start]);

  const submit = useCallback(
    (text: string) => {
      interrupt();
      if (statusRef.current === "sleeping") setStatus(wantListening.current ? "listening" : "off");
      void heard(text, true);
    },
    [heard, interrupt, setStatus],
  );

  useEffect(() => () => stopRef.current(), []);

  return (
    <AssistantContext value={{ status, engine, interim, log, level, start, stop, toggleSleep, submit }}>
      {children}
      {/* Replies for screen reader users who prefer their own voice. */}
      <div className="sr-only" role="log" aria-live="assertive" aria-atomic="true">
        {srMessage}
      </div>
    </AssistantContext>
  );
}

export function useAssistant() {
  const ctx = useContext(AssistantContext);
  if (!ctx) throw new Error("useAssistant must be used inside AssistantProvider");
  return ctx;
}
