"use client";

import { CheckIcon, Loader2Icon, SendIcon, TriangleAlertIcon } from "lucide-react";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiError, type LocatedValue } from "@/lib/api/location-client";
import { reportApi } from "@/lib/api/report-client";
import type { SubmitResult } from "@/lib/report-api";
import { descriptionError } from "@/lib/report-input";
import type { UploadedMedia } from "@/lib/upload/cloudinary-upload";
import { cn } from "@/lib/utils";
import { DescriptionField } from "./description-field";
import { EvidenceUploader } from "./evidence-uploader";
import { LocationPicker } from "./location-picker";
import { ReportResult } from "./report-result";

/** Location → Evidence → Describe → Submit (PRD §5). All steps stay mounted so nothing is lost going back. */
export function ReportForm() {
  const [formKey, setFormKey] = useState(0);
  const [located, setLocated] = useState<LocatedValue | null>(null);
  const [media, setMedia] = useState<UploadedMedia[]>([]);
  const [uploading, setUploading] = useState(false);
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);
  // One key per attempt: a double tap or a retry after "try again" can never file twice.
  const attemptKey = useRef<string | null>(null);

  const onMedia = useCallback((m: UploadedMedia[], busy: boolean) => {
    setMedia(m);
    setUploading(busy);
    attemptKey.current = null;
  }, []);
  const onLocation = useCallback((v: LocatedValue | null) => {
    setLocated(v);
    attemptKey.current = null;
  }, []);
  const onDescription = (v: string) => {
    setDescription(v);
    attemptKey.current = null;
  };

  const steps = {
    where: located !== null,
    evidence: media.length > 0 && !uploading,
    describe: descriptionError(description) === null,
  };
  const ready = steps.where && steps.evidence && steps.describe;
  const missing = !steps.where
    ? "Pin the location first."
    : !steps.evidence
      ? uploading
        ? "Waiting for your upload to finish…"
        : "Add at least one photo or video."
      : !steps.describe
        ? descriptionError(description)
        : null;

  async function submit() {
    if (!located || !ready || submitting) return;
    attemptKey.current ??= crypto.randomUUID();
    setSubmitting(true);
    setError(null);
    try {
      const [lng, lat] = located.point.coordinates;
      const res = await reportApi.submit({
        idempotency_key: attemptKey.current,
        lng,
        lat,
        media: media.map((m) => ({ public_id: m.public_id, kind: m.kind })),
        description: description.trim(),
      });
      setResult(res);
      if (res.outcome === "rejected") attemptKey.current = null;
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Couldn't reach Pin2Action. Check your connection and try again.",
      );
      // Keep the key on network/AI errors: the retry is the same submission.
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setResult(null);
    setLocated(null);
    setMedia([]);
    setDescription("");
    setError(null);
    attemptKey.current = null;
    setFormKey((k) => k + 1);
  }

  return (
    <div className="mx-auto max-w-xl">
      {result && <ReportResult result={result} onReset={reset} onEdit={() => setResult(null)} />}
      {/* Not a <form>: the location picker has its own link form, and forms can't nest. */}
      <div key={formKey} hidden={result !== null} role="group" aria-label="Report a civic issue" className="space-y-8">
        <Step n={1} id="where" title="Where is the problem?" done={steps.where}>
          <LocationPicker onChange={onLocation} />
        </Step>
        <Step n={2} id="evidence" title="Add a photo or short video" done={steps.evidence}>
          <EvidenceUploader onChange={onMedia} />
        </Step>
        <Step n={3} id="describe" title="Describe it" done={steps.describe}>
          <DescriptionField value={description} onChange={onDescription} />
        </Step>

        <div className="bg-background/90 sticky bottom-0 space-y-2 border-t py-4 backdrop-blur">
          {error && (
            <Alert variant="destructive" data-testid="submit-error">
              <TriangleAlertIcon />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Button
            type="button"
            size="lg"
            className="w-full rounded-full"
            disabled={!ready || submitting}
            onClick={() => void submit()}
          >
            {submitting ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
            {submitting ? "Checking your report…" : error ? "Try again" : "Submit report"}
          </Button>
          {missing && <p className="text-muted-foreground text-center text-sm">{missing}</p>}
        </div>
      </div>
    </div>
  );
}

function Step({
  n,
  id,
  title,
  done,
  children,
}: {
  n: number;
  id: string;
  title: string;
  done: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="flex items-center gap-2 text-lg font-bold">
        <span
          aria-hidden
          className={cn(
            "flex size-7 items-center justify-center rounded-full border text-sm",
            done ? "bg-primary text-primary-foreground border-primary" : "text-muted-foreground",
          )}
        >
          {done ? <CheckIcon className="size-4" /> : n}
        </span>
        <span>
          <span className="sr-only">{n}. </span>
          {title}
        </span>
      </h2>
      {children}
    </section>
  );
}
