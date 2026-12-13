import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Percentage off the list price, or null when there's no real discount. */
export function discountPercent(price: string, mrp: string | null): number | null {
  if (!mrp) return null;
  const off = Math.round((1 - Number(price) / Number(mrp)) * 100);
  return off >= 3 ? off : null;
}

/** Price, with the list price struck through and the saving when discounted. */
export function Price({
  price,
  mrp,
  size = "md",
}: {
  price: string;
  mrp: string | null;
  size?: "md" | "lg";
}) {
  const off = discountPercent(price, mrp);
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      {off !== null && (
        <span className={cn("font-medium text-deal", size === "lg" ? "text-2xl" : "text-lg")}>-{off}%</span>
      )}
      <span className={cn("font-bold tracking-tight", size === "lg" ? "text-4xl" : "text-2xl")}>
        {formatPrice(price)}
      </span>
      {off !== null && mrp && (
        <span className="text-sm text-muted-foreground">
          M.R.P.: <s>{formatPrice(mrp)}</s>
          <span className="sr-only">, you save {off} percent</span>
        </span>
      )}
    </div>
  );
}

/** Star rating, e.g. 4.3 out of 5 from 12 ratings. */
export function Rating({ rating, count, className }: { rating: string | null; count: number; className?: string }) {
  if (!rating) return null;
  const value = Number(rating);
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <p className={cn("flex items-center gap-1.5 text-sm", className)}>
      <span className="font-semibold">{value.toFixed(1)}</span>
      <span aria-hidden="true" className="relative inline-block text-base leading-none tracking-[0.06em]">
        <span className="text-[#d0d4da]">★★★★★</span>
        <span className="absolute inset-0 overflow-hidden whitespace-nowrap text-star" style={{ width: `${pct}%` }}>
          ★★★★★
        </span>
      </span>
      {count > 0 && <span className="text-[#0a58b3]">({count})</span>}
      <span className="sr-only">
        Rated {value.toFixed(1)} out of 5{count > 0 ? ` from ${count} ${count === 1 ? "rating" : "ratings"}` : ""}.
      </span>
    </p>
  );
}
