import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/admin/action-form";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { env } from "@/lib/env";
import { ISSUE_LABELS, ISSUE_TYPES, isIssueType } from "@/lib/issue-types";
import { requireAdmin } from "@/server/admin/auth";
import * as data from "@/server/admin/data";
import { getDb } from "@/server/db/client";
import {
  authorityAction,
  cancelJobAction,
  reportStatusAction,
  requeueAction,
  retryJobAction,
  settingsAction,
} from "./actions";

export const metadata: Metadata = { title: "Console", robots: { index: false, follow: false } };

export default function AdminPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
      <Console />
    </Suspense>
  );
}

const fmt = (d?: Date | null) => (d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "—");
const label = (t: string | null) => (t && isIssueType(t) ? ISSUE_LABELS[t] : (t ?? "—"));

async function Console() {
  const actor = await requireAdmin();
  await connection();
  const db = await getDb();
  const [rejected, merges, jobs, posts, authorities, open, settings, audit] = await Promise.all([
    data.rejectedReports(db),
    data.recentMerges(db),
    data.jobQueue(db),
    data.recentPosts(db),
    data.allAuthorities(db),
    data.openReports(db),
    data.getSettings(db),
    data.auditTrail(db),
  ]);
  const unverified = authorities.filter((a) => !a.verified).length;

  return (
    <div className="space-y-4" data-testid="admin-console">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-extrabold tracking-tight">Console</h1>
        <Badge variant={env().xEnabled ? "destructive" : "secondary"}>
          {env().xEnabled ? "X: LIVE" : "X: dry-run"}
        </Badge>
        <span className="text-muted-foreground ml-auto text-sm">Signed in as {actor}</span>
      </header>

      <Tabs defaultValue="queue">
        <TabsList className="flex-wrap">
          <TabsTrigger value="queue">Publish queue ({jobs.length})</TabsTrigger>
          <TabsTrigger value="rejected">Auto-rejected ({rejected.length})</TabsTrigger>
          <TabsTrigger value="merges">Duplicate merges</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
          <TabsTrigger value="authorities">Authorities{unverified ? ` (${unverified} to check)` : ""}</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="audit">Audit log</TabsTrigger>
        </TabsList>

        <TabsContent value="queue" className="space-y-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Runs after</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead>Last error / note</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.map((j) => (
                <TableRow key={j._id.toHexString()}>
                  <TableCell>
                    {j.type}
                    {typeof j.payload.report_id === "string" && (
                      <Link className="text-primary ml-1 text-xs underline" href={`/report/${j.payload.report_id}`}>
                        report
                      </Link>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={j.status === "dead" ? "destructive" : "secondary"}>{j.status}</Badge>
                  </TableCell>
                  <TableCell className="text-xs">{fmt(j.run_after)}</TableCell>
                  <TableCell>
                    {j.attempts}/{j.max_attempts}
                  </TableCell>
                  <TableCell className="max-w-xs truncate text-xs" title={j.last_error ?? ""}>
                    {j.last_error ?? ""}
                  </TableCell>
                  <TableCell className="flex gap-1">
                    <ActionForm action={retryJobAction} hidden={{ id: j._id.toHexString() }} submit="Run now" />
                    <ActionForm action={cancelJobAction} hidden={{ id: j._id.toHexString() }} submit="Cancel" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <section className="space-y-2">
            <h2 className="font-bold">Recent posts</h2>
            {posts.map((p) => (
              <div key={p._id.toHexString()} className="bg-card space-y-1 rounded-xl border p-3 text-sm">
                <div className="flex gap-2">
                  <Badge variant={p.x_dry_run ? "secondary" : "default"}>{p.x_dry_run ? "dry-run" : "live"}</Badge>
                  <span className="text-muted-foreground text-xs">{fmt(p.published_at)}</span>
                </div>
                <p className="whitespace-pre-wrap">{p.x_post_text}</p>
                {p.escalation_replies?.map((r) => (
                  <p key={r.level} className="text-muted-foreground border-l-2 pl-2 whitespace-pre-wrap">
                    ↳ [{r.level}] {r.text}
                  </p>
                ))}
              </div>
            ))}
          </section>
        </TabsContent>

        <TabsContent value="rejected">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>Citizen text</TableHead>
                <TableHead>Media</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rejected.map((r) => (
                <TableRow key={r._id.toHexString()}>
                  <TableCell className="text-xs">{fmt(r.created_at)}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{r.reject_code ?? "—"}</Badge>
                    {r.confidence != null && <span className="ml-1 text-xs">{Math.round(r.confidence * 100)}%</span>}
                  </TableCell>
                  <TableCell className="max-w-sm text-sm">
                    {r.raw_description}
                    <div className="text-muted-foreground text-xs">{r.formatted_address}</div>
                  </TableCell>
                  <TableCell className="flex gap-1">
                    {r.media_purged_at
                      ? "purged"
                      : r.media.map((m, i) => (
                          <a
                            key={i}
                            href={m.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary text-xs underline"
                          >
                            {m.type} {i + 1}
                          </a>
                        ))}
                  </TableCell>
                  <TableCell>
                    {!r.media_purged_at && (
                      <ActionForm
                        action={requeueAction}
                        hidden={{ id: r._id.toHexString() }}
                        submit="Override & queue"
                        confirm="Queue this report for posting on X?"
                      />
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>

        <TabsContent value="merges">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Merged into</TableHead>
                <TableHead>Count</TableHead>
                <TableHead>New citizen text</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {merges.map((m) => (
                <TableRow key={m._id.toHexString()}>
                  <TableCell className="text-xs">{fmt(m.created_at)}</TableCell>
                  <TableCell className="max-w-sm text-sm">
                    <Link className="text-primary underline" href={`/report/${m.report_id.toHexString()}`}>
                      {m.report[0]?.summary_en ?? m.report_id.toHexString()}
                    </Link>
                    <div className="text-muted-foreground text-xs">{m.report[0]?.ward_name}</div>
                  </TableCell>
                  <TableCell>{m.report[0]?.confirmation_count ?? "—"}</TableCell>
                  <TableCell className="max-w-sm text-sm">{m.note}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>

        <TabsContent value="reports">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Report</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Reports / fixed</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {open.map((r) => (
                <TableRow key={r._id.toHexString()}>
                  <TableCell className="max-w-md text-sm">
                    <Link className="text-primary underline" href={`/report/${r._id.toHexString()}`}>
                      {label(r.issue_type)}
                    </Link>{" "}
                    {r.summary_en}
                    <div className="text-muted-foreground text-xs">
                      {r.ward_name} · {fmt(r.created_at)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">{r.status}</Badge>
                  </TableCell>
                  <TableCell>
                    {r.confirmation_count} / {r.fixed_count}
                  </TableCell>
                  <TableCell className="flex gap-1">
                    <ActionForm
                      action={reportStatusAction}
                      hidden={{ id: r._id.toHexString(), status: "resolved" }}
                      submit="Resolve"
                    />
                    <ActionForm
                      action={reportStatusAction}
                      hidden={{ id: r._id.toHexString(), status: "rejected" }}
                      submit="Take down"
                      variant="destructive"
                      confirm="Hide this report from the site and cancel any pending post?"
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>

        <TabsContent value="authorities" className="space-y-3">
          <p className="text-muted-foreground text-sm">
            Unverified handles are listed first — check them on X before relying on them. Inactive handles are never
            tagged.
          </p>
          {[...authorities, null].map((a) => (
            <ActionForm
              key={a?.handle ?? "new"}
              action={authorityAction}
              submit={a ? "Save" : "Add authority"}
              className="bg-card grid grid-cols-2 items-end gap-2 rounded-xl border p-3 text-xs md:grid-cols-6"
            >
              <Field label="Handle">
                <Input name="handle" defaultValue={a?.handle ?? ""} readOnly={!!a} placeholder="@Handle" />
              </Field>
              <Field label="Name">
                <Input name="name" defaultValue={a?.name ?? ""} />
              </Field>
              <Field label="Scope">
                <select
                  name="scope_type"
                  defaultValue={a?.scope_type ?? "corporation"}
                  className="bg-background h-9 rounded-md border px-2"
                >
                  {["ward", "corporation", "city", "state"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="Scope id">
                <Input
                  name="scope_id"
                  defaultValue={a?.scope_id ?? ""}
                  placeholder="central / bengaluru / CENTRAL-025"
                />
              </Field>
              <Field label="Department">
                <Input name="department" defaultValue={a?.department ?? ""} />
              </Field>
              <Field label="Tier / priority">
                <div className="flex gap-1">
                  <Input name="tier" type="number" min={1} max={3} defaultValue={a?.tier ?? 1} />
                  <Input name="priority" type="number" min={0} defaultValue={a?.priority ?? 50} />
                </div>
              </Field>
              <Field label="Issue types (comma separated)" wide>
                <Input
                  name="issue_types"
                  defaultValue={a?.issue_types.join(",") ?? ""}
                  placeholder={ISSUE_TYPES.slice(0, 3).join(",")}
                />
              </Field>
              <Field label="Notes" wide>
                <Input name="notes" defaultValue={a?.notes ?? ""} />
              </Field>
              <label className="flex items-center gap-1">
                <input type="checkbox" name="is_active" value="true" defaultChecked={a?.is_active ?? false} /> active
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" name="verified" value="true" defaultChecked={a?.verified ?? false} /> verified
                {a && !a.verified && <Badge variant="destructive">check</Badge>}
              </label>
            </ActionForm>
          ))}
        </TabsContent>

        <TabsContent value="settings">
          <ActionForm action={settingsAction} submit="Save settings" variant="default" className="max-w-3xl space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
              <Field label="Daily post cap">
                <Input name="daily_post_cap" type="number" min={0} defaultValue={settings.daily_post_cap} />
              </Field>
              <Field label="Min AI confidence">
                <Input
                  name="min_confidence"
                  type="number"
                  step="0.01"
                  min={0.3}
                  max={0.99}
                  defaultValue={settings.min_confidence}
                />
              </Field>
              <Field label="Quiet hours start (IST)">
                <Input
                  name="quiet_start"
                  type="number"
                  min={0}
                  max={23}
                  defaultValue={settings.quiet_hours_ist.start}
                />
              </Field>
              <Field label="Quiet hours end (IST)">
                <Input name="quiet_end" type="number" min={0} max={23} defaultValue={settings.quiet_hours_ist.end} />
              </Field>
              <Field label="Jitter min (minutes)">
                <Input name="jitter_min" type="number" min={0} defaultValue={settings.jitter_minutes.min} />
              </Field>
              <Field label="Jitter max (minutes)">
                <Input name="jitter_max" type="number" min={0} defaultValue={settings.jitter_minutes.max} />
              </Field>
              <Field label="Escalate at (counts)">
                <Input name="escalation_thresholds" defaultValue={settings.escalation_thresholds.join(",")} />
              </Field>
              <Field label="Fixed votes to resolve">
                <Input
                  name="fixed_votes_to_resolve"
                  type="number"
                  min={1}
                  defaultValue={settings.fixed_votes_to_resolve}
                />
              </Field>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Dedup rule</TableHead>
                  <TableHead>Radius (m)</TableHead>
                  <TableHead>Window (days)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ISSUE_TYPES.map((t) => (
                  <TableRow key={t}>
                    <TableCell>{ISSUE_LABELS[t]}</TableCell>
                    <TableCell>
                      <Input
                        name={`radius_${t}`}
                        type="number"
                        min={10}
                        defaultValue={settings.dedup_rules[t].radiusM}
                        className="w-24"
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        name={`window_${t}`}
                        type="number"
                        min={1}
                        defaultValue={settings.dedup_rules[t].windowDays}
                        className="w-24"
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ActionForm>
        </TabsContent>

        <TabsContent value="audit">
          <Table>
            <TableBody>
              {audit.map((e) => (
                <TableRow key={e._id!.toHexString()}>
                  <TableCell className="text-xs">{fmt(e.created_at)}</TableCell>
                  <TableCell className="text-xs">{e.actor}</TableCell>
                  <TableCell>{e.action}</TableCell>
                  <TableCell className="text-xs">{e.target}</TableCell>
                  <TableCell className="max-w-md truncate font-mono text-xs">
                    {e.details ? JSON.stringify(e.details) : ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`flex flex-col gap-1 ${wide ? "col-span-2 md:col-span-3" : ""}`}>
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
