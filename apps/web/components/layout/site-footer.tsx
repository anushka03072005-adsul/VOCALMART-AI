import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t mt-8">
      <div className="max-w-6xl mx-auto px-4 py-6 flex flex-wrap gap-4 text-sm text-muted-foreground">
        <p>© {new Date().getFullYear()} VocaMart</p>
        <nav aria-label="Footer">
          <ul className="flex gap-4">
            <li>
              <Link href="/accessibility" className="underline underline-offset-4">
                Accessibility and keyboard shortcuts
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
