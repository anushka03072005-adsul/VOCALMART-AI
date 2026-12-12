"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export const SHORTCUTS: { keys: string; description: string }[] = [
  { keys: "/", description: "Jump to product search" },
  { keys: "Alt + C", description: "Go to your cart" },
  { keys: "Alt + V", description: "Start or stop a voice command" },
  { keys: "?", description: "Show keyboard shortcuts" },
  { keys: "Escape", description: "Close this dialog or stop speech" },
];

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

export function KeyboardShortcuts() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && "speechSynthesis" in window) window.speechSynthesis.cancel();
      if (e.altKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        router.push("/cart");
        return;
      }
      if (e.altKey && e.key.toLowerCase() === "v") {
        e.preventDefault();
        document.getElementById("voice-command-button")?.click();
        return;
      }
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        document.getElementById("site-search")?.focus();
      } else if (e.key === "?") {
        e.preventDefault();
        dialog.current?.showModal();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="shortcuts-title"
      className="m-auto rounded-xl border bg-background p-6 text-foreground shadow-xl backdrop:bg-black/50"
    >
      <h2 id="shortcuts-title" className="text-lg font-semibold mb-4">
        Keyboard shortcuts
      </h2>
      <ShortcutTable />
      <form method="dialog" className="mt-6 text-right">
        <button className="h-10 rounded-lg bg-primary px-4 text-primary-foreground" autoFocus>
          Close
        </button>
      </form>
    </dialog>
  );
}

export function ShortcutTable() {
  return (
    <table className="w-full text-left text-sm">
      <caption className="sr-only">Keyboard shortcuts</caption>
      <thead>
        <tr>
          <th scope="col" className="pb-2 pr-6">Keys</th>
          <th scope="col" className="pb-2">Action</th>
        </tr>
      </thead>
      <tbody>
        {SHORTCUTS.map((s) => (
          <tr key={s.keys} className="border-t">
            <td className="py-2 pr-6">
              <kbd className="rounded border px-2 py-0.5 font-mono">{s.keys}</kbd>
            </td>
            <td className="py-2">{s.description}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
