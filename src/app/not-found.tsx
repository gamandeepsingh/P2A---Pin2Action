import type { Metadata } from "next";
import Link from "next/link";
import { LogoMark } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Not found", robots: { index: false } };

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md space-y-4 py-16 text-center">
      <LogoMark className="mx-auto h-14 opacity-60" />
      <h1 className="text-2xl font-extrabold">This page could not be found</h1>
      <p className="text-muted-foreground">The link may be wrong, or the report may have been removed.</p>
      <div className="flex justify-center gap-2">
        <Button asChild className="rounded-full">
          <Link href="/">Report an issue</Link>
        </Button>
        <Button asChild variant="outline" className="rounded-full">
          <Link href="/map">See the map</Link>
        </Button>
      </div>
    </div>
  );
}
