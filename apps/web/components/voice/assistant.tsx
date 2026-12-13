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
import { spokenPrice } from "@/lib/format";
import { getRecognition, normalise, referencedNumber, spokenDigits, yesNo, type Recognition } from "@/lib/speech";
import type { Address, Cart, Order, PaymentMethod, ProductDetail, VoiceProduct, VoiceResponse } from "@/lib/types";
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
  start: () => void;
  stop: () => void;
  toggleSleep: () => void;
  submit: (text: string) => void;
}

const AssistantContext = createContext<Ctx | null>(null);

const READ_AT_ONCE = 3;

const HELP =
  "You can say things like: show me shoes under 3000. Number two. Next. Add it to my cart. " +
  "What's in my cart. Checkout. My orders. Where am I. Repeat. Go back. " +
  "Say stop to interrupt me, and stop listening when you want a break.";

const WAKE = /\b(hey|hi|hello|ok|okay)?\s*(voca ?mart|vocal ?mart|voca)\b|\b(wake up|start listening|resume|i'?m back)\b/;

/** A dialog step that gets first refusal on whatever the user says next. */
interface Dialog {
  name: string;
  help: string;
  handle: (t: string, raw: string) => Promise<boolean> | boolean;
}

function spell(code: string) {
  return code.split("").join(" ");
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function shortAddress(a: Pick<Address, "label" | "address_line1" | "city">) {
  return `${a.label}: ${a.address_line1}, ${a.city}`;
}

const SIGN_IN_HELP = "Type your email and password, then press Enter.";

const PAGES: { words: string; url: string; speech: string; needsAccount?: boolean }[] = [
  { words: "account|my account|profile|my profile|my details|settings for my account", url: "/account", speech: "Your account page.", needsAccount: true },
  { words: "sign in|signin|log in|login|sign in page|login page", url: "/login", speech: `Sign in page. ${SIGN_IN_HELP}` },
  { words: "register|sign up|signup|create (an )?account|join", url: "/register", speech: "Create account page. Fill in your name, email and password." },
  { words: "accessibility|accessibility settings|settings|voice settings|preferences|voice commands|commands page|help page", url: "/accessibility", speech: "Accessibility and voice settings. Say help to hear what you can say." },
  { words: "all products|everything|the store|the shop|shop|store|catalog|catalogue", url: "/products", speech: "All products. Tell me what you're looking for, or say read the list." },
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
  const { prefs } = usePreferences();
  const { speak, stopSpeaking, setAssistantSink } = useAnnouncer();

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
        spoken_price: spokenPrice(el.dataset.productPrice ?? "0"),
        in_stock: el.dataset.productInStock === "true",
      }));
    }
    return results.current;
  }, []);

  const readResults = useCallback(
    (from: number) => {
      const list = currentList();
      if (!list.length) {
        say("There's no list to read yet. Tell me what you're looking for, like show me running shoes.");
        return;
      }
      if (from >= list.length) {
        say(`That's all ${plural(list.length, "result")}. Say a number to hear about one, or search for something else.`);
        return;
      }
      const chunk = list.slice(from, from + READ_AT_ONCE);
      offset.current = from + chunk.length;
      const lines = chunk.map((p, i) => `${from + i + 1}: ${p.name}, ${p.spoken_price}${p.in_stock ? "" : ", out of stock"}.`);
      const more = offset.current < list.length ? " Say next for more." : " That's the last of them.";
      say(`${lines.join(" ")} Say a number to hear about one.${more}`);
    },
    [currentList, say],
  );

  const openProduct = useCallback(
    async (slug: string, index: number) => {
      currentIndex.current = index;
      go(`/products/${slug}`);
      setStatus("thinking");
      try {
        const p = await api<ProductDetail>(`/products/${slug}`);
        const action = p.in_stock ? "Say add to cart to buy it" : "It's out of stock";
        say(`${p.accessible_description} ${action}, or say next to hear the next product.`);
      } catch (err) {
        say(errorMessage(err));
      }
    },
    [go, say, setStatus],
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
        if (statusRef.current === "thinking") say("One moment.", { transient: true, keepStatus: true });
      }, 1500);
      let res: VoiceResponse;
      try {
        res = await api<VoiceResponse>("/voice/text", {
          body: { text, path, product_slug: slug },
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
    [go, say, setStatus],
  );

  // ---------------------------------------------------------------- checkout

  const startCheckout = useCallback(async () => {
    const { user: u, pathname: path } = deps.current;
    if (!u) {
      go(`/login?next=${encodeURIComponent("/checkout")}`);
      say(
        "You need to be signed in to check out. I've opened the sign in page. " +
          "Once you're signed in, say checkout again.",
      );
      return;
    }
    setStatus("thinking");
    const [cart, addresses] = await Promise.all([api<Cart>("/cart"), api<Address[]>("/users/me/addresses")]);
    if (!cart.items.length) {
      say("Your cart is empty, so there's nothing to check out yet. Tell me what you'd like to buy.");
      return;
    }
    if (path !== "/checkout") go("/checkout");

    const items =
      cart.items.length <= 3
        ? cart.items.map((i) => `${i.quantity} ${i.product.name}`).join(", ")
        : plural(cart.item_count, "item");
    const shipping = Number(cart.shipping_fee) === 0 ? "with free delivery" : `including ${spokenPrice(cart.shipping_fee)} delivery`;
    const summary = `You're buying ${items}. The total is ${spokenPrice(cart.total)}, ${shipping}.`;

    let address: Address | null = addresses.find((a) => a.is_default) ?? addresses[0] ?? null;
    let method: PaymentMethod = "COD";

    const confirm = () => {
      const how = method === "COD" ? "paying cash on delivery" : "paying online";
      dialog.current = {
        name: "confirm",
        help: "Say yes to place the order, or no to cancel.",
        handle: async (t) => {
          const answer = yesNo(t);
          if (answer === "no") {
            dialog.current = null;
            say("Okay, I haven't placed the order. Your cart is saved.");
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
            say(
              method === "COD"
                ? `Your order is placed! The order number ends in ${ref}. Please keep ${spokenPrice(order.total)} ready to pay in cash when it arrives. Say my orders any time to hear about it.`
                : `Your order is placed, and your items are reserved for 30 minutes. The order number ends in ${ref}. ` +
                    "Online payment opens Razorpay's secure window, which isn't voice controlled, so use the Pay button with your screen reader or ask someone to help.",
            );
          } catch (err) {
            say(`I couldn't place the order. ${errorMessage(err)}`);
          }
          return true;
        },
      };
      say(`To confirm: ${items}, ${spokenPrice(cart.total)}, ${how}, delivered to ${shortAddress(address!)}. Shall I place the order? Say yes or no.`);
    };

    const askPayment = (intro = "") => {
      dialog.current = {
        name: "payment",
        help: "Say cash on delivery, or pay online. You can also say new address.",
        handle: (t) => {
          if (/\b(new|different|another|change)\b.*\baddress\b/.test(t)) {
            askAddress(() => askPayment());
            return true;
          }
          const other = addresses.find((a) => t.includes(a.label.toLowerCase()));
          if (other && !/\b(cash|online)\b/.test(t)) {
            address = other;
            askPayment(`Okay, delivering to ${shortAddress(other)}.`);
            return true;
          }
          if (/\b(cash|cod|c o d|on delivery|when it arrives)\b/.test(t)) method = "COD";
          else if (/\b(online|card|upi|razorpay|net ?banking|wallet|pay now)\b/.test(t)) method = "ONLINE";
          else return false;
          confirm();
          return true;
        },
      };
      const others = addresses.length > 1 ? ` Or say the name of another saved address, like ${addresses.find((a) => a.id !== address!.id)!.label}.` : "";
      say(
        `${intro} ${intro ? "" : summary} Delivering to ${shortAddress(address!)}. ` +
          `How would you like to pay: cash on delivery, or online?${others}`,
      );
    };

    const askAddress = (then: () => void, intro = "") => {
      const fields: { key: keyof Address; label: string; q: string; parse?: (s: string) => string; check?: (v: string) => string | null }[] = [
        { key: "address_line1", label: "street", q: "What's the house number and street?" },
        { key: "city", label: "city", q: "Which city?" },
        { key: "state", label: "state", q: "Which state?" },
        {
          key: "postal_code", label: "PIN code", q: "What's the PIN code? Say the six digits one by one.",
          parse: spokenDigits, check: (v) => (/^\d{6}$/.test(v) ? null : "A PIN code has six digits."),
        },
        {
          key: "phone", label: "phone", q: "And a phone number for the delivery person? Say the digits one by one.",
          parse: spokenDigits, check: (v) => (/^\d{10,12}$/.test(v) ? null : "A phone number has ten digits."),
        },
      ];
      const draft: Record<string, string> = {};
      let i = 0;
      let fixing = false;
      const tidy = (s: string) => s.replace(/^(it'?s|it is|my \w+ is|the \w+ is)\s+/i, "").replace(/[.]+$/, "").trim();

      const readBack = () => {
        dialog.current = {
          name: "address-confirm",
          help: "Say yes if the address is right. Or say street, city, state, PIN code or phone to change that part.",
          handle: async (t) => {
            const field = fields.findIndex((f) => t.includes(f.label.toLowerCase()) || (f.key === "postal_code" && /\bpin\b|postal|zip/.test(t)));
            if (field >= 0) {
              i = field;
              fixing = true;
              ask();
              return true;
            }
            const answer = yesNo(t);
            if (answer === "no") {
              say("Which part is wrong? Say street, city, state, PIN code or phone.");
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
              say(`I couldn't save that address. ${errorMessage(err)} Let's try again.`);
              i = 0;
              ask();
            }
            return true;
          },
        };
        say(
          `I have: ${draft.address_line1}, ${draft.city}, ${draft.state}, PIN ${spell(draft.postal_code)}, phone ${spell(draft.phone)}. Is that right?`,
        );
      };

      const ask = (prefix = "") => {
        const f = fields[i];
        dialog.current = {
          name: "address",
          help: `I'm asking for your ${f.label}. ${f.q} Say cancel to stop.`,
          handle: (_t, raw) => {
            const value = f.parse ? f.parse(raw) : tidy(raw);
            const problem = f.check?.(value) ?? (value ? null : "I didn't catch that.");
            if (problem) {
              say(`${problem} I heard ${value ? spell(value) : "nothing"}. ${f.q}`);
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
      askAddress(() => askPayment(), `${summary} I need a delivery address first. I'll ask for it one part at a time.`);
      return;
    }
    askPayment();
  }, [go, say, setStatus]);

  useEffect(() => {
    startCheckoutRef.current = startCheckout;
  }, [startCheckout]);

  // ---------------------------------------------------------------- understanding

  const describePage = useCallback((): string => {
    const path = deps.current.pathname;
    const h1 = document.querySelector("main h1")?.textContent?.trim();
    if (path === "/") return "You're on the home page. Tell me what you're looking for.";
    if (path === "/products") {
      const n = document.querySelectorAll("[data-product-slug]").length;
      return `You're on the results page: ${h1 ?? "products"}, showing ${plural(n, "product")}. Say read the list, or a number.`;
    }
    if (path.startsWith("/products/")) return `You're on the page for ${h1}. Say describe it, price, or add to cart.`;
    if (path === "/cart") return "You're in your cart. Say what's in my cart, or checkout.";
    if (path === "/checkout") return "You're on the checkout page. Say checkout and I'll walk you through it.";
    if (path.startsWith("/orders")) return "You're on your orders. Say my orders to hear them.";
    if (path === "/login" || path === "/register")
      return "You're on the sign in page. Signing in by voice isn't available yet, so please use the form, or ask someone to help. Your browser may fill in saved details.";
    return `You're on the ${h1 ?? "current"} page.`;
  }, []);

  const readOrders = useCallback(async () => {
    if (!deps.current.user) {
      go("/login?next=%2Forders");
      say("Please sign in first. I've opened the sign in page.");
      return;
    }
    setStatus("thinking");
    const orders = await api<Order[]>("/orders");
    go("/orders");
    if (!orders.length) {
      say("You haven't placed any orders yet.");
      return;
    }
    const label: Record<string, string> = {
      PENDING_PAYMENT: "waiting for payment", PAID: "paid", PROCESSING: "being prepared", SHIPPED: "shipped",
      DELIVERED: "delivered", CANCELLED: "cancelled", PAYMENT_FAILED: "payment failed",
    };
    const lines = orders.slice(0, 3).map((o) => {
      const what = o.items.length === 1 ? o.items[0].product_name : plural(o.items.length, "item");
      return `${what}, ${spokenPrice(o.total)}, ${label[o.status] ?? o.status}.`;
    });
    say(`You have ${plural(orders.length, "order")}. The latest: ${lines.join(" ")}`);
  }, [go, say, setStatus]);

  const understand = useCallback(
    async (raw: string) => {
      const t = normalise(raw);
      const path = deps.current.pathname;
      const onProduct = path.startsWith("/products/");

      // Always available.
      if (/^(stop listening|go to sleep|sleep|pause|pause listening|take a break|be quiet for now)$/.test(t)) {
        dialog.current = null;
        setStatus("sleeping");
        say("Okay, I'll stop listening. Say hey VocaMart when you need me.", { keepStatus: true });
        return;
      }
      if (/^(turn off voice|switch off voice|voice off|exit voice mode|stop voice shopping)$/.test(t)) {
        say("Turning voice shopping off. Press Alt V to turn it back on.");
        setTimeout(() => stopRef.current(), 3500);
        return;
      }
      if (/^(stop|quiet|cancel|never mind|nevermind|forget it|enough)$/.test(t)) {
        const hadDialog = !!dialog.current;
        dialog.current = null;
        say(hadDialog ? "Okay, cancelled." : "Okay.");
        return;
      }
      if (/^(repeat|repeat that|say that again|again|what did you say|pardon|come again|sorry)$/.test(t)) {
        say(lastReply.current || "I haven't said anything yet.");
        return;
      }
      if (/^(help|what can i say|what can you do|commands|options|how does this work)\b/.test(t)) {
        say(dialog.current ? `${dialog.current.help} Or say cancel.` : HELP);
        return;
      }
      if (/^(where am i|what page is this|what('s| is) on (the )?screen|what am i looking at)$/.test(t)) {
        say(describePage());
        return;
      }

      // An open question gets the next answer.
      if (dialog.current) {
        const handled = await dialog.current.handle(t, raw);
        if (handled) return;
        say(`Sorry, I didn't get that. ${dialog.current.help}`);
        return;
      }

      if (/^(go back|back|previous page)$/.test(t)) {
        deps.current.router.back();
        say("Going back.");
        return;
      }
      if (/^(sign out|log out|logout|signout)$/.test(t)) {
        await deps.current.logout();
        go("/");
        say("You've signed out.");
        return;
      }
      if (/^((go|take me|bring me) (back )?(to )?(the )?)?(home|home page|homepage|main page|start)$|^start over$/.test(t)) {
        go("/");
        say("Home page. Tell me what you're looking for.");
        return;
      }

      // Going to a page by name: "open my account", "take me to the sign in page".
      const target = pageTarget(t);
      if (target) {
        const signedIn = !!deps.current.user;
        if (target.needsAccount && !signedIn) {
          go(`/login?next=${encodeURIComponent(target.url)}`);
          say(`Please sign in first. I've opened the sign in page. ${SIGN_IN_HELP}`);
        } else if ((target.url === "/login" || target.url === "/register") && signedIn) {
          say("You're already signed in.");
        } else {
          go(target.url);
          say(target.speech);
        }
        return;
      }

      // Moving through results.
      if (/^(next|next one|next product|more|show more|more results|continue|keep going|go on)$/.test(t)) {
        const list = currentList();
        if (onProduct && results.current.length) {
          const next = currentIndex.current + 1;
          if (next < results.current.length) await openProduct(results.current[next].slug, next);
          else say("That was the last result. Say read the list to hear them again.");
          return;
        }
        if (!list.length) {
          say("There's nothing to go through yet. Tell me what you're looking for.");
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
          say(list.length ? `There are only ${plural(list.length, "result")}. Pick a number from 1 to ${list.length}.` : "Search for something first, then pick a number.");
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
          say(`${p.name} costs ${spokenPrice(p.price)}. ${p.in_stock ? "It's in stock." : "It's out of stock."}`);
          return;
        }
        if (/^(describe( it| this)?|details|more details|tell me (more|about it)|what is (it|this)|read (it|the description|description)|description)$/.test(t)) {
          const p = await api<ProductDetail>(`/products/${slug}`);
          say(p.accessible_description);
          return;
        }
      }

      await askServer(raw);
    },
    [askServer, currentList, describePage, go, openProduct, readOrders, readResults, say, setStatus, startCheckout],
  );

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
          if (/^(stop|quiet|cancel|enough|shut up|okay stop|ok stop|wait)\b/.test(t)) interrupt();
          return;
        }
        if (Date.now() < ignoreUntil.current) return;
        // Our own voice, picked up late: a long phrase we said a moment ago.
        const recentlySpoke = Date.now() - spokeAt.current < 3000;
        if (recentlySpoke && t.split(" ").length >= 5 && normalise(lastReply.current).includes(t)) return;

        if (statusRef.current === "sleeping") {
          if (WAKE.test(t)) {
            setStatus("listening");
            say("I'm listening.");
          }
          return;
        }
      }
      // A new command replaces one still waiting for the server.
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;
      busy.current = true;
      addLog("you", text);
      setInterim("");
      try {
        await understand(text);
      } catch (err) {
        if (controller.signal.aborted || isAbort(err)) {
          // Replaced by a newer command; that one does the talking.
        } else if (isTimeout(err)) {
          say("Sorry, the store is taking too long to answer. Please say that again.");
        } else if (err instanceof ApiError && err.status === 401) {
          go(`/login?next=${encodeURIComponent(deps.current.pathname)}`);
          say("Please sign in first. I've opened the sign in page.");
        } else if (err instanceof ApiError && err.status === 429) {
          say("You're going a little fast for me. Please wait a few seconds and try again.");
        } else if (err instanceof ApiError && err.status >= 500) {
          say("Sorry, the store's server didn't answer in time. Please say that again.");
        } else if (err instanceof TypeError) {
          say("I can't reach the store right now. Check your internet connection and try again.");
        } else {
          say(`Sorry, something went wrong. ${errorMessage(err)}`);
        }
      } finally {
        if (inFlight.current === controller) {
          inFlight.current = null;
          busy.current = false;
          if (statusRef.current === "thinking") setStatus(resting());
        }
      }
    },
    [addLog, go, interrupt, resting, say, setStatus, understand],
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
      rec.lang = "en-IN";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      // Chrome waits a second or more of silence before it calls a phrase final.
      // If the words haven't changed for a short pause, act on them straight away,
      // then restart recognition so the same phrase isn't delivered again.
      let settle: ReturnType<typeof setTimeout> | undefined;
      rec.onresult = (e) => {
        let partial = "";
        clearTimeout(settle);
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) void heard(r[0].transcript);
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
        if (speaking.current && /^\s*(stop|quiet|enough|wait)\b/i.test(partial)) interrupt();
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          wantListening.current = false;
          say("I can't use the microphone because access was blocked. Allow the microphone in your browser's address bar, then press Alt V.");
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
    [heard, interrupt, say],
  );

  const startServerEngine = useCallback(async () => {
    setEngine("server");
    if (typeof MediaRecorder === "undefined") {
      say("This browser can't record audio. You can type commands in the box at the bottom of the screen instead.");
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
        const { transcript } = await api<{ transcript: string }>("/voice/transcribe", { form });
        setInterim("");
        if (transcript.trim()) await heard(transcript);
        else if (statusRef.current === "thinking") setStatus(resting());
      } catch (err) {
        setInterim("");
        say(err instanceof ApiError && err.status === 503 ? "Speech recognition isn't available on the server right now. You can type commands instead." : errorMessage(err));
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
  }, [heard, resting, say, setStatus, startMeter]);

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

  const start = useCallback(() => {
    if (wantListening.current) return;
    wantListening.current = true;
    setStatus("starting");
    // Pages announce things (results counts, "added to cart"): while the
    // assistant runs, it voices them itself unless it's busy or just navigated.
    setAssistantSink((message) => {
      if (speaking.current || busy.current || Date.now() < quietPageUntil.current) return;
      say(message);
    });
    const name = deps.current.user?.full_name.split(" ")[0];
    const greeting =
      `${name ? `Welcome back, ${name}.` : "Welcome to VocaMart."} I'm listening. ` +
      "Tell me what you're looking for, like: show me shoes under 3000. Say help any time to hear what you can say.";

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
        say(greeting);
      } catch {
        wantListening.current = false;
        setStatus("off");
        say("I couldn't use the microphone. Allow microphone access in your browser, then press Alt V. You can also type commands.");
      }
    };
    void begin();
  }, [say, setAssistantSink, setStatus, startBrowserEngine, startMeter, startServerEngine]);

  const toggleSleep = useCallback(() => {
    if (!wantListening.current) {
      start();
      return;
    }
    if (statusRef.current === "sleeping") {
      setStatus("listening");
      say("I'm listening.");
    } else {
      interrupt();
      setStatus("sleeping");
      setInterim("");
    }
  }, [interrupt, say, setStatus, start]);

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
