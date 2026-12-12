import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

export function Pagination({ page, pages, params }: { page: number; pages: number; params: URLSearchParams }) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(p));
    return `/products?${next.toString()}`;
  };
  return (
    <nav aria-label="Pagination" className="mt-8">
      <ul className="flex flex-wrap gap-2">
        {page > 1 && (
          <li>
            <Link href={href(page - 1)} className={buttonVariants({ variant: "outline" })}>
              Previous<span className="sr-only"> page</span>
            </Link>
          </li>
        )}
        {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
          <li key={p}>
            <Link
              href={href(p)}
              aria-current={p === page ? "page" : undefined}
              className={buttonVariants({ variant: p === page ? "default" : "outline" })}
            >
              <span className="sr-only">Page </span>
              {p}
            </Link>
          </li>
        ))}
        {page < pages && (
          <li>
            <Link href={href(page + 1)} className={buttonVariants({ variant: "outline" })}>
              Next<span className="sr-only"> page</span>
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}
