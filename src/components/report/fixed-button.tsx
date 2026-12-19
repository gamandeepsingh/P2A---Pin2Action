"use client";

import { CheckCheckIcon, Loader2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/location-client";
import { reportApi } from "@/lib/api/report-client";

export function FixedButton({
  reportId,
  initialCount,
  threshold,
}: {
  reportId: string;
  initialCount: number;
  threshold: number;
}) {
  const [count, setCount] = useState(initialCount);
  const [state, setState] = useState<"idle" | "busy" | "voted" | "resolved">("idle");

  async function vote() {
    setState("busy");
    try {
      const r = await reportApi.voteFixed(reportId);
      setCount(r.fixed_count);
      setState(r.resolved ? "resolved" : "voted");
      if (r.resolved) toast.success("Marked as resolved — thanks for checking!");
      else if (r.outcome === "already_voted") toast.info("You've already said this is fixed.");
      else toast.success("Thanks! We'll mark it resolved once a few people confirm.");
    } catch (err) {
      setState("idle");
      toast.error(err instanceof ApiError ? err.message : "Couldn't record that. Please try again.");
    }
  }

  if (state === "resolved") return <p className="text-sm font-semibold">Resolved by citizens ✓</p>;
  return (
    <div className="flex items-center gap-3">
      <Button variant="outline" className="rounded-full" onClick={vote} disabled={state !== "idle"}>
        {state === "busy" ? <Loader2Icon className="animate-spin" /> : <CheckCheckIcon />}
        {state === "voted" ? "Thanks for confirming" : "It’s fixed"}
      </Button>
      <span className="text-muted-foreground text-sm" data-testid="fixed-count">
        {count}/{threshold} say it&rsquo;s fixed
      </span>
    </div>
  );
}
