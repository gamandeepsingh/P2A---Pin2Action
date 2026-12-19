import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ExternalLinkIcon, MapPinIcon, UsersIcon } from "lucide-react";
import { Suspense } from "react";
import { FixedButton } from "@/components/report/fixed-button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ISSUE_LABELS } from "@/lib/issue-types";
import { STATUS_LABELS, STATUS_VARIANT } from "@/lib/report-status";
import { getDb } from "@/server/db/client";
import { getSettings } from "@/server/db/settings";
import { getPublicReport } from "@/server/reports/public";

export async function generateMetadata({ params }: PageProps<"/report/[id]">): Promise<Metadata> {
  const { id } = await params;
  await connection(); // database reads are request-time data
  const r = await getPublicReport(await getDb(), id);
  if (!r) return { title: "Report not found", robots: { index: false } };
  const label = r.issue_type ? ISSUE_LABELS[r.issue_type] : "Civic issue";
  return {
    title: `${label}${r.ward_name ? ` in ${r.ward_name}` : ""}`,
    description: r.summary_en ?? undefined,
  };
}

export default function ReportPage({ params }: PageProps<"/report/[id]">) {
  return (
    <Suspense fallback={<ReportSkeleton />}>
      {params.then(({ id }) => (
        <ReportView id={id} />
      ))}
    </Suspense>
  );
}

async function ReportView({ id }: { id: string }) {
  await connection(); // database reads are request-time data
  const db = await getDb();
  const [r, settings] = await Promise.all([getPublicReport(db, id), getSettings(db)]);
  if (!r) notFound();
  const label = r.issue_type ? ISSUE_LABELS[r.issue_type] : "Civic issue";
  const [lng, lat] = r.location;

  return (
    <article className="mx-auto max-w-2xl space-y-6" data-testid="report-page">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={STATUS_VARIANT[r.status]}>{STATUS_LABELS[r.status]}</Badge>
          {r.severity_score != null && <Badge variant="outline">Severity {r.severity_score}/5</Badge>}
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight">{label}</h1>
        {r.summary_en && <p className="text-lg">{r.summary_en}</p>}
        <p className="text-muted-foreground flex items-start gap-1.5 text-sm">
          <MapPinIcon className="mt-0.5 size-4 shrink-0" />
          <span>
            {r.formatted_address ?? `${lat.toFixed(5)}, ${lng.toFixed(5)}`}
            {r.ward_name && ` · Ward: ${r.ward_name}`}
            {r.corporation && ` · ${r.corporation} City Corporation`}
          </span>
        </p>
      </header>

      {r.media.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {r.media.map((m, i) =>
            m.type === "video" ? (
              <video
                key={i}
                src={m.url}
                poster={m.thumb ?? undefined}
                controls
                preload="none"
                className="bg-muted aspect-video w-full rounded-2xl object-cover"
              />
            ) : (
              // Cloudinary already serves f_auto/q_auto resized images.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={i}
                src={m.url}
                alt={`Evidence ${i + 1} for ${label.toLowerCase()}`}
                loading="lazy"
                className="bg-muted aspect-video w-full rounded-2xl object-cover"
              />
            ),
          )}
        </div>
      )}

      <section className="bg-card space-y-3 rounded-2xl border p-4">
        <p className="flex items-center gap-2 text-sm">
          <UsersIcon className="size-4" />
          <span>
            <span className="font-semibold" data-testid="confirmation-count">
              {r.confirmation_count}
            </span>{" "}
            {r.confirmation_count === 1 ? "person has" : "people have"} reported this
          </span>
        </p>
        {r.tagged_handles.length > 0 && (
          <p className="text-muted-foreground text-sm">Tagged: {r.tagged_handles.join(" ")}</p>
        )}
        {r.x_tweet_id && (
          <a
            href={`https://x.com/i/web/status/${r.x_tweet_id}`}
            target="_blank"
            rel="noreferrer"
            className="text-primary inline-flex items-center gap-1 text-sm font-semibold underline-offset-4 hover:underline"
          >
            View the post on X <ExternalLinkIcon className="size-3.5" />
          </a>
        )}
        {r.status !== "resolved" && r.status !== "queued" && (
          <FixedButton reportId={r.id} initialCount={r.fixed_count} threshold={settings.fixed_votes_to_resolve} />
        )}
        {r.status === "resolved" && r.resolved_at && (
          <p className="text-sm font-semibold">Resolved on {new Date(r.resolved_at).toLocaleDateString("en-IN")}</p>
        )}
      </section>

      <p className="text-muted-foreground text-xs">
        Reported {new Date(r.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST ·{" "}
        <Link href="/" className="underline">
          Report another issue
        </Link>
      </p>
    </article>
  );
}

function ReportSkeleton() {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Skeleton className="h-6 w-32" />
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="aspect-video w-full rounded-2xl" />
    </div>
  );
}
