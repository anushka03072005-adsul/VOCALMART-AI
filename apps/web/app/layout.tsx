import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { KeyboardShortcuts } from "@/components/a11y/keyboard-shortcuts";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Providers } from "@/components/providers";

import "./globals.css";

const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "VocaMart", template: "%s · VocaMart" },
  description: "An accessible, voice-enabled online store.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <Providers>
          <a href="#main-content" className="skip-link">
            Skip to main content
          </a>
          <SiteHeader />
          <main id="main-content" tabIndex={-1} className="flex-1 w-full max-w-6xl mx-auto px-4 py-8 outline-none">
            {children}
          </main>
          <SiteFooter />
          <KeyboardShortcuts />
        </Providers>
      </body>
    </html>
  );
}
