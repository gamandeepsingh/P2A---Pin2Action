"use client";

import { RotateCcwIcon } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[ui] unhandled error", error.digest ?? error.message);
  }, [error]);
  return (
    <div role="alert" className="mx-auto max-w-md space-y-4 py-16 text-center">
      <h1 className="text-2xl font-extrabold">Something went wrong</h1>
      <p className="text-muted-foreground">
        That&rsquo;s on us, not you. Anything you already submitted is safe — please try again.
      </p>
      <Button onClick={reset} className="rounded-full">
        <RotateCcwIcon /> Try again
      </Button>
    </div>
  );
}
