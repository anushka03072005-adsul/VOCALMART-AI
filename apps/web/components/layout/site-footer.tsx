import Link from "next/link";

import { Logo } from "./site-header";

export function SiteFooter() {
  return (
    <footer className="border-t-2 border-ink bg-ink text-paper">
      <div className="mx-auto flex max-w-6xl flex-wrap items-start justify-between gap-6 px-4 pb-36 pt-10">
        <div className="max-w-sm space-y-2">
          <Logo className="[&>span:first-child]:border-paper" />
          <p className="text-paper/80">
            A store you can use entirely by voice. Built for blind and low-vision shoppers, and nicer for everyone.
          </p>
        </div>
        <nav aria-label="Footer">
          <ul className="space-y-2 font-bold">
            <li><Link href="/accessibility" className="underline">Accessibility, voice commands and shortcuts</Link></li>
            <li><Link href="/products" className="underline">Browse everything</Link></li>
          </ul>
        </nav>
        <p className="w-full text-sm text-paper/70">© {new Date().getFullYear()} VocaMart</p>
      </div>
    </footer>
  );
}
