"use client";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DESCRIPTION_LIMITS } from "@/lib/report-input";
import { cn } from "@/lib/utils";

export function DescriptionField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const len = value.trim().length;
  const over = value.length > DESCRIPTION_LIMITS.max;
  return (
    <div className="space-y-2">
      <Label htmlFor="description">What&rsquo;s wrong?</Label>
      <Textarea
        id="description"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={4}
        maxLength={DESCRIPTION_LIMITS.max + 50}
        placeholder="e.g. Deep pothole near the bus stop on 100 Feet Road, bikes swerving into traffic. / ಬಸ್ ನಿಲ್ದಾಣದ ಬಳಿ ದೊಡ್ಡ ಗುಂಡಿ…"
        aria-describedby="description-help"
      />
      <div id="description-help" className="text-muted-foreground flex justify-between text-xs">
        <span>
          English, ಕನ್ನಡ, हिंदी, Hinglish or Kanglish — all fine. Please don&rsquo;t include names or phone numbers.
        </span>
        <span className={cn("tabular-nums", (over || (len > 0 && len < DESCRIPTION_LIMITS.min)) && "text-destructive")}>
          {value.length}/{DESCRIPTION_LIMITS.max}
        </span>
      </div>
    </div>
  );
}
