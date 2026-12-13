"use client";

import { useState } from "react";

import type { ProductImage } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Big product photo with thumbnails to switch between views. */
export function Gallery({ images, name }: { images: ProductImage[]; name: string }) {
  const [active, setActive] = useState(0);
  if (!images.length) {
    return <div className="sticker grid aspect-square place-items-center text-muted-foreground">No images available.</div>;
  }
  const current = images[Math.min(active, images.length - 1)];
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row">
      {images.length > 1 && (
        <ul className="flex gap-2 sm:flex-col" aria-label="More photos">
          {images.map((img, i) => (
            <li key={img.id}>
              <button
                type="button"
                onClick={() => setActive(i)}
                onMouseEnter={() => setActive(i)}
                aria-pressed={i === active}
                className={cn(
                  "grid size-16 place-items-center overflow-hidden rounded-lg border bg-white p-1",
                  i === active ? "border-[#e77600] ring-2 ring-[#e77600]/40" : "border-border hover:border-[#e77600]",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.image_url} alt="" className="max-h-full max-w-full object-contain" />
                <span className="sr-only">Show photo {i + 1} of {images.length}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="sticker grid aspect-square flex-1 place-items-center bg-white p-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={current.image_url}
          alt={current.alt_text || name}
          fetchPriority="high"
          className="max-h-full max-w-full object-contain"
        />
      </div>
    </div>
  );
}
