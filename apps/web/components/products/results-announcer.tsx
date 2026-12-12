"use client";

import { useEffect } from "react";

import { useAnnouncer } from "@/components/providers/announcer";

/** Announces the result summary whenever the search or filters change. */
export function ResultsAnnouncer({ message }: { message: string }) {
  const { announce } = useAnnouncer();
  useEffect(() => {
    announce(message);
  }, [message, announce]);
  return null;
}
