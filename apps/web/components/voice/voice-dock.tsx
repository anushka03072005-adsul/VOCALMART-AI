"use client";

import { useEffect, useRef, useState } from "react";

import { useAssistant, type AssistantStatus } from "./assistant";

const STATUS_TEXT: Record<AssistantStatus, string> = {
  off: "Voice is off",
  starting: "Starting…",
  listening: "Listening",
  sleeping: "Paused. Say “Hey VocaMart”",
  thinking: "Thinking…",
  speaking: "Speaking. Say “stop” to interrupt",
};

/** The always-present voice assistant bar at the bottom of every page. */
export function VoiceDock() {
  const { status, interim, log, level, start, stop, toggleSleep, submit, engine } = useAssistant();
  const [typing, setTyping] = useState(false);
  const [history, setHistory] = useState(false);
  const [text, setText] = useState("");
  const orb = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // Drive the orb's glow from the microphone level without re-rendering React.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      orb.current?.style.setProperty("--level", String(status === "listening" ? level.current : 0));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [level, status]);

  useEffect(() => {
    if (typing) input.current?.focus();
  }, [typing]);

  const lastYou = [...log].reverse().find((e) => e.who === "you");
  const lastReply = [...log].reverse().find((e) => e.who === "assistant");
  const active = status !== "off";

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    submit(text.trim());
    setText("");
  }

  return (
    <section
      aria-label="Voice assistant"
      className="fixed inset-x-0 bottom-0 z-40 px-3 pb-3 pointer-events-none"
    >
      <div className="pointer-events-auto mx-auto max-w-4xl rounded-[1.75rem] border-2 border-ink bg-ink text-paper shadow-[0_-2px_0_var(--ink),5px_5px_0_var(--violet)]">
        <div className="flex items-center gap-3 p-3 sm:gap-4">
          <button
            type="button"
            id="voice-command-button"
            onClick={() => (active ? toggleSleep() : start())}
            aria-keyshortcuts="Alt+V"
            aria-pressed={status === "listening" || status === "speaking"}
            className="relative grid size-14 shrink-0 place-items-center rounded-full focus-visible:outline-offset-4"
          >
            <span ref={orb} data-status={status} className="orb absolute inset-0" aria-hidden="true" />
            <MicIcon className="relative size-6 text-ink" />
            <span className="sr-only">
              {!active ? "Start voice shopping" : status === "sleeping" ? "Resume listening" : "Pause listening"}
            </span>
          </button>

          <div className="min-w-0 flex-1" aria-live="off">
            <p className="eyebrow flex items-center gap-2 text-marigold">
              {status === "listening" && (
                <span className="soundbars" aria-hidden="true"><span /><span /><span /><span /><span /></span>
              )}
              {STATUS_TEXT[status]}
              {engine === "server" && active && <span className="font-normal normal-case tracking-normal text-paper/70">· Whisper</span>}
            </p>
            {interim ? (
              <p className="truncate text-lg italic text-paper/90">“{interim}”</p>
            ) : lastReply && active ? (
              <p className="line-clamp-3 text-[0.95rem] leading-snug text-paper">
                {lastYou && <span className="text-paper/70">You: “{lastYou.text}” · </span>}
                {lastReply.text}
              </p>
            ) : (
              <p className="truncate text-paper/85">
                {active ? "Try “show me shoes under 3000”" : "Shop hands-free: press Alt + V or tap the orb"}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {log.length > 0 && (
              <button
                type="button"
                aria-expanded={history}
                aria-controls="voice-history"
                onClick={() => setHistory((v) => !v)}
                className="hidden h-11 rounded-full border-2 border-paper/40 px-4 font-bold hover:border-paper md:block"
              >
                Conversation
              </button>
            )}
            <button
              type="button"
              aria-expanded={typing}
              aria-controls="voice-type-form"
              onClick={() => setTyping((v) => !v)}
              className="h-11 rounded-full border-2 border-paper px-4 font-bold hover:bg-paper hover:text-ink"
            >
              Type<span className="sr-only"> a command</span>
            </button>
            {active && (
              <button
                type="button"
                onClick={stop}
                className="hidden h-11 rounded-full border-2 border-paper/40 px-4 font-bold text-paper/90 hover:border-paper sm:block"
              >
                Turn off<span className="sr-only"> voice shopping</span>
              </button>
            )}
          </div>
        </div>

        {history && (
          <ol
            id="voice-history"
            aria-label="Conversation so far"
            className="max-h-72 space-y-2 overflow-y-auto border-t-2 border-paper/20 p-4"
          >
            {log.map((e) => (
              <li key={e.id} className={e.who === "you" ? "text-right" : ""}>
                <span
                  className={
                    e.who === "you"
                      ? "inline-block max-w-[85%] rounded-2xl rounded-br-sm bg-marigold px-3 py-2 text-left text-ink"
                      : "inline-block max-w-[85%] rounded-2xl rounded-bl-sm bg-paper/12 px-3 py-2"
                  }
                >
                  <span className="sr-only">{e.who === "you" ? "You said: " : "VocaMart said: "}</span>
                  {e.text}
                </span>
              </li>
            ))}
          </ol>
        )}

        {typing && (
          <form
            id="voice-type-form"
            onSubmit={onSubmit}
            onKeyDown={(e) => e.key === "Escape" && setTyping(false)}
            className="flex gap-2 border-t-2 border-paper/20 p-3"
          >
            <label htmlFor="voice-type-input" className="sr-only">Type a command</label>
            <input
              id="voice-type-input"
              ref={input}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. show me running shoes"
              autoComplete="off"
              className="h-12 min-w-0 flex-1 rounded-full border-2 border-paper bg-paper px-5 text-lg text-ink placeholder:text-ink/55"
            />
            <button type="submit" className="h-12 rounded-full border-2 border-paper bg-marigold px-6 font-bold text-ink">
              Send
            </button>
          </form>
        )}
      </div>
    </section>
  );
}

export function MicIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className={className}>
      <rect x="9" y="2.5" width="6" height="11.5" rx="3" />
      <path d="M5 10.5a7 7 0 0 0 14 0M12 17.5V21.5" />
    </svg>
  );
}
