import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "./logo";
import { publicNav } from "./site-nav";
import { ThemeToggle } from "./theme-toggle";

export function SiteHeader({ authSlot }: { authSlot?: ReactNode }) {
  return (
    <header className="bg-background/85 supports-[backdrop-filter]:bg-background/70 sticky top-0 z-40 border-b backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-4 px-4">
        <Link href="/" aria-label="Pin2Action home">
          <Logo />
        </Link>
        <nav aria-label="Main" className="ml-auto hidden items-center gap-1 sm:flex">
          {publicNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-foreground/80 hover:bg-accent hover:text-accent-foreground rounded-full px-3 py-1.5 text-sm font-semibold transition-colors"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:ml-0">
          <ThemeToggle />
          {authSlot}
        </div>
      </div>
      <nav aria-label="Mobile" className="flex justify-around border-t sm:hidden">
        {publicNav.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="text-foreground/80 flex-1 py-2 text-center text-sm font-semibold"
          >
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
