"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { Button, buttonVariants } from "@/components/ui/button";

/** Shown when a page fails to render, most often because the API is unreachable. */
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    console.error(error);
    // Move focus here so screen reader users learn the page failed.
    heading.current?.focus();
  }, [error]);

  return (
    <div className="sticker max-w-xl space-y-4 bg-blush p-6">
      <h1 ref={heading} tabIndex={-1} className="text-4xl font-extrabold outline-none">
        The store is temporarily unavailable
      </h1>
      <p>
        We couldn’t load this page. This usually means the store’s server isn’t running or can’t be reached. Please try
        again in a moment.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <Link href="/accessibility" className={buttonVariants({ variant: "outline" })}>
          Accessibility help
        </Link>
      </div>
      {error.digest && <p className="text-sm text-muted-foreground">Error reference: {error.digest}</p>}
    </div>
  );
}
