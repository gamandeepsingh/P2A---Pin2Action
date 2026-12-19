"use client";

import Link from "next/link";
import { CheckCircle2Icon, MegaphoneIcon, ShieldAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SubmitResult } from "@/lib/report-api";

export function ReportResult({
  result,
  onReset,
  onEdit,
}: {
  result: SubmitResult;
  onReset: () => void;
  onEdit: () => void;
}) {
  if (result.outcome === "queued") {
    return (
      <Panel tone="success" icon={<CheckCircle2Icon className="size-8" />} title="Thanks — your report is queued">
        <p>
          It will be posted on X from our account within about half an hour, tagging{" "}
          <span className="font-semibold">{result.handles.join(", ")}</span>.
        </p>
        <Actions>
          <Button asChild>
            <Link href={`/report/${result.report_id}`}>Track this report</Link>
          </Button>
          <Button variant="outline" onClick={onReset}>
            Report another issue
          </Button>
        </Actions>
      </Panel>
    );
  }
  if (result.outcome === "duplicate") {
    return (
      <Panel
        tone="info"
        icon={<MegaphoneIcon className="size-8" />}
        title="Already reported nearby — we added your voice"
      >
        <p>
          {result.confirmation_count} people have now reported this. At 5 and 10 reports we escalate it to senior
          officials.
        </p>
        <Actions>
          <Button asChild>
            <Link href={`/report/${result.report_id}`}>See the report</Link>
          </Button>
          <Button variant="outline" onClick={onReset}>
            Report something else
          </Button>
        </Actions>
      </Panel>
    );
  }
  return (
    <Panel tone="warn" icon={<ShieldAlertIcon className="size-8" />} title="We couldn't verify this report">
      <p>{result.message}</p>
      <Actions>
        <Button onClick={onEdit}>Edit and try again</Button>
        <Button variant="outline" onClick={onReset}>
          Start over
        </Button>
      </Actions>
    </Panel>
  );
}

const tones = {
  success: "text-emerald-600 dark:text-emerald-400",
  info: "text-primary",
  warn: "text-amber-600 dark:text-amber-400",
} as const;

function Panel({
  tone,
  icon,
  title,
  children,
}: {
  tone: keyof typeof tones;
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div role="status" className="bg-card space-y-3 rounded-2xl border p-6 text-center" data-testid="report-result">
      <div className={`flex justify-center ${tones[tone]}`}>{icon}</div>
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="text-muted-foreground space-y-3">{children}</div>
    </div>
  );
}

function Actions({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col justify-center gap-2 pt-2 sm:flex-row">{children}</div>;
}
