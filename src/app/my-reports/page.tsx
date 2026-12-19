import type { Metadata } from "next";
import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ISSUE_LABELS } from "@/lib/issue-types";
import { STATUS_LABELS, STATUS_VARIANT } from "@/lib/report-status";
import { getDb } from "@/server/db/client";
import { listOwnReports } from "@/server/reports/public";

export const metadata: Metadata = { title: "My Reports", robots: { index: false } };

export default function MyReportsPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-extrabold tracking-tight">My Reports</h1>
      <Suspense fallback={<ListSkeleton />}>
        <MyReports />
      </Suspense>
    </div>
  );
}

async function MyReports() {
  const { userId } = await auth();
  if (!userId) {
    return (
      <div className="bg-card space-y-3 rounded-2xl border p-6 text-center">
        <p>Sign in to see the reports you&rsquo;ve filed and follow their progress.</p>
        <p className="text-muted-foreground text-sm">
          Signing in is optional — you can always report without an account.
        </p>
        <SignInButton mode="modal">
          <Button className="rounded-full">Sign in</Button>
        </SignInButton>
      </div>
    );
  }

  await connection();
  const reports = await listOwnReports(await getDb(), userId);
  if (reports.length === 0) {
    return (
      <div className="bg-card space-y-3 rounded-2xl border p-6 text-center">
        <p>You haven&rsquo;t reported anything while signed in yet.</p>
        <Button asChild className="rounded-full">
          <Link href="/">Report an issue</Link>
        </Button>
      </div>
    );
  }

  return (
    <ul className="space-y-3" aria-label="Your reports">
      {reports.map((r) => {
        const body = (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={STATUS_VARIANT[r.status]}>{STATUS_LABELS[r.status]}</Badge>
              <span className="font-semibold">{r.issue_type ? ISSUE_LABELS[r.issue_type] : "Report"}</span>
              <span className="text-muted-foreground ml-auto text-xs">
                {new Date(r.created_at).toLocaleDateString("en-IN")}
              </span>
            </div>
            {r.summary_en && <p className="text-sm">{r.summary_en}</p>}
            {r.formatted_address && <p className="text-muted-foreground text-xs">{r.formatted_address}</p>}
            {r.status === "rejected" && r.reject_reason && (
              <p className="text-muted-foreground text-sm">{r.reject_reason}</p>
            )}
            {r.status !== "rejected" && r.confirmation_count > 1 && (
              <p className="text-muted-foreground text-xs">{r.confirmation_count} people reported this</p>
            )}
          </>
        );
        return (
          <li key={r.id}>
            {r.status === "rejected" ? (
              <div className="bg-card space-y-1.5 rounded-2xl border p-4 opacity-80">{body}</div>
            ) : (
              <Link
                href={`/report/${r.id}`}
                className="bg-card hover:bg-accent block space-y-1.5 rounded-2xl border p-4"
              >
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-20 w-full rounded-2xl" />
      ))}
    </div>
  );
}
