"use client";

import { AnnouncerProvider } from "./announcer";
import { AuthProvider } from "./auth";
import { CartProvider } from "./cart";
import { PreferencesProvider } from "./preferences";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <PreferencesProvider>
      <AnnouncerProvider>
        <AuthProvider>
          <CartProvider>{children}</CartProvider>
        </AuthProvider>
      </AnnouncerProvider>
    </PreferencesProvider>
  );
}
