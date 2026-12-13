import type { Metadata } from "next";
import { preconnect } from "react-dom";
import { Atkinson_Hyperlegible, Bricolage_Grotesque, Geist_Mono } from "next/font/google";

import { KeyboardShortcuts } from "@/components/a11y/keyboard-shortcuts";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Providers } from "@/components/providers";
import { VoiceDock } from "@/components/voice/voice-dock";
import { VoiceGate } from "@/components/voice/voice-gate";

import "./globals.css";

// Atkinson Hyperlegible was designed by the Braille Institute for low-vision
// readers: every letter is shaped to be hard to mistake for another.
const body = Atkinson_Hyperlegible({ variable: "--font-sans", subsets: ["latin"], weight: ["400", "700"] });
const display = Bricolage_Grotesque({ variable: "--font-display", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "VocaMart · Shop with your voice", template: "%s · VocaMart" },
  description: "An online store you can use entirely by voice, built for blind and low-vision shoppers.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // Product photos come from this CDN; open the connection early.
  preconnect("https://cdn.dummyjson.com");
  return (
    <html lang="en" className={`${body.variable} ${display.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <Providers>
          <a href="#main-content" className="skip-link">
            Skip to main content
          </a>
          <SiteHeader />
          <main id="main-content" tabIndex={-1} className="flex-1 w-full max-w-7xl mx-auto px-4 pt-6 pb-16 outline-none">
            {children}
          </main>
          <SiteFooter />
          <VoiceDock />
          <VoiceGate />
          <KeyboardShortcuts />
        </Providers>
      </body>
    </html>
  );
}
