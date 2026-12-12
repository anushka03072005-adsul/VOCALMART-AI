"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { useCart } from "@/components/providers/cart";
import { api, errorMessage } from "@/lib/api";
import { toWav16k } from "@/lib/wav";

type State = "idle" | "listening" | "thinking";

interface VoiceResponse {
  transcript: string;
  intent: string;
  confidence: number;
  speech: string;
  action: { type: string; url?: string | null };
  cart_updated: boolean;
}

const MAX_RECORDING_MS = 10_000;

export function VoiceButton() {
  const router = useRouter();
  const pathname = usePathname();
  const { announce, stopSpeaking } = useAnnouncer();
  const { refresh } = useCart();
  const [state, setState] = useState<State>("idle");
  const [lastHeard, setLastHeard] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textInput = useRef<HTMLInputElement>(null);

  const productSlug = pathname.startsWith("/products/") ? pathname.split("/")[2] : undefined;

  useEffect(() => () => recorder.current?.stream.getTracks().forEach((t) => t.stop()), []);
  useEffect(() => {
    if (typing) textInput.current?.focus();
  }, [typing]);

  async function handle(res: VoiceResponse) {
    setLastHeard(res.transcript);
    announce(res.speech, { forceSpeak: true });
    if (res.cart_updated) await refresh();
    if (res.action.type === "navigate" && res.action.url) router.push(res.action.url);
  }

  async function start() {
    stopSpeaking();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      announce("Voice input isn't supported in this browser. You can type a command instead.", { politeness: "assertive" });
      setTyping(true);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const rec = new MediaRecorder(stream);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = () => void send(new Blob(chunks.current, { type: rec.mimeType }));
      rec.start();
      recorder.current = rec;
      setState("listening");
      announce("Listening. Press the button again or Alt V when you're done.", { politeness: "assertive" });
      timer.current = setTimeout(stop, MAX_RECORDING_MS);
    } catch {
      announce("Microphone access was blocked. Allow the microphone, or type a command instead.", { politeness: "assertive" });
      setTyping(true);
    }
  }

  function stop() {
    if (timer.current) clearTimeout(timer.current);
    const rec = recorder.current;
    if (rec && rec.state !== "inactive") {
      rec.stop();
      rec.stream.getTracks().forEach((t) => t.stop());
    }
  }

  async function send(recording: Blob) {
    setState("thinking");
    announce("Processing your command.");
    try {
      const form = new FormData();
      form.append("audio", await toWav16k(recording), "command.wav");
      form.append("path", pathname);
      if (productSlug) form.append("product_slug", productSlug);
      await handle(await api<VoiceResponse>("/voice/command", { form }));
    } catch (err) {
      announce(errorMessage(err), { politeness: "assertive", forceSpeak: true });
    } finally {
      setState("idle");
    }
  }

  async function sendText(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setState("thinking");
    try {
      await handle(await api<VoiceResponse>("/voice/text", { body: { text, path: pathname, product_slug: productSlug } }));
      setText("");
    } catch (err) {
      announce(errorMessage(err), { politeness: "assertive" });
    } finally {
      setState("idle");
    }
  }

  const label = state === "listening" ? "Stop listening" : state === "thinking" ? "Working…" : "Voice command";

  return (
    <div className="relative flex items-center gap-1">
      <Button
        id="voice-command-button"
        type="button"
        variant={state === "listening" ? "destructive" : "outline"}
        aria-pressed={state === "listening"}
        aria-keyshortcuts="Alt+V"
        disabled={state === "thinking"}
        onClick={() => (state === "listening" ? stop() : start())}
      >
        <MicIcon />
        <span>{label}</span>
      </Button>
      <Button type="button" variant="ghost" size="sm" aria-expanded={typing} aria-controls="typed-command"
        onClick={() => setTyping((v) => !v)}>
        Type<span className="sr-only"> a command</span>
      </Button>
      {typing && (
        <form id="typed-command" onSubmit={sendText}
          className="absolute right-0 top-12 z-20 w-80 rounded-xl border bg-background p-3 shadow-lg space-y-2"
          onKeyDown={(e) => e.key === "Escape" && setTyping(false)}>
          <label htmlFor="typed-command-input" className="block text-sm font-medium">Type a command</label>
          <input id="typed-command-input" ref={textInput} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="e.g. show me shoes under 3000" className="h-10 w-full rounded-lg border border-input bg-background px-2" />
          <Button type="submit" size="sm" disabled={state === "thinking"}>Go</Button>
          {lastHeard && <p className="text-sm text-muted-foreground">Last command: “{lastHeard}”</p>}
        </form>
      )}
    </div>
  );
}

function MicIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0M12 17v5" />
    </svg>
  );
}
