import { ObjectId, type Db } from "mongodb";
import { ISSUE_LABELS } from "@/lib/issue-types";
import { collections } from "@/server/db/collections";
import { getSettings, type Settings } from "@/server/db/settings";
import type { ReportDoc } from "@/server/db/types";
import { routeReport } from "@/server/pipeline/routing";
import type { WriterInput } from "@/server/pipeline/prompts/tweet-writer";
import { composeTweet } from "@/server/pipeline/tweet-guards";
import type { WrittenTweet } from "@/server/pipeline/tweet-writer";
import { privacySafe } from "@/server/reports/public";
import { ClaudeUnavailableError } from "@/server/services/claude/client";
import type { cloudinaryUrls } from "@/server/services/cloudinary/urls";
import { XApiError } from "@/server/services/x/client";
import { UnsafePostError, type Publisher } from "@/server/services/x/publisher";
import type { JobHandler, JobOutcome } from "./runner";
import { inQuietHours, nextIstHour, startOfIstDay } from "./schedule";

export interface HandlerDeps {
  db: Db;
  publisher: Publisher;
  writeTweet: (input: WriterInput, handles: string[]) => Promise<WrittenTweet>;
  urls: ReturnType<typeof cloudinaryUrls>;
  random?: () => number;
}

const RECENT_POSTS = 20;
/** While waiting for the original post, check back for an escalation this often. */
const ESCALATION_WAIT_MS = 30 * 60_000;

const jitterMs = (s: Settings, random: () => number) =>
  (s.jitter_minutes.min + random() * Math.max(0, s.jitter_minutes.max - s.jitter_minutes.min)) * 60_000;

function quietDeferral(s: Settings, now: Date, random: () => number): JobOutcome | null {
  if (!inQuietHours(now, s.quiet_hours_ist)) return null;
  const until = new Date(nextIstHour(now, s.quiet_hours_ist.end).getTime() + jitterMs(s, random));
  return { kind: "deferred", until, note: "quiet hours" };
}

/** X errors: rate limits and outages retry; auth/duplicate/policy errors stop (admin looks at them). */
function failure(err: unknown): JobOutcome {
  if (err instanceof ClaudeUnavailableError) return { kind: "retry", error: err.message };
  if (err instanceof UnsafePostError) return { kind: "dead", error: err.message };
  if (err instanceof XApiError) {
    if (!err.retryable) return { kind: "dead", error: err.message };
    const after = err.retryAfterSec ? new Date(Date.now() + err.retryAfterSec * 1000) : undefined;
    return { kind: "retry", error: err.message, after };
  }
  return { kind: "retry", error: err instanceof Error ? err.message : String(err) };
}

function mediaForX(r: ReportDoc, urls: HandlerDeps["urls"]) {
  return r.media.map((m) => {
    if (!r.privacy_warning) return { url: urls.forX(m.public_id, m.type), kind: m.type };
    // Faces pixelated; flagged videos go out as their pixelated keyframe.
    return { url: privacySafe(urls.forX(m.public_id, "image")), kind: "image" as const };
  });
}

const locality = (r: ReportDoc) =>
  r.formatted_address?.split(",").slice(0, 2).join(",").trim() || r.ward_name || "Bengaluru";

export function publishReportHandler(deps: HandlerDeps): JobHandler {
  const random = deps.random ?? Math.random;
  return async (job, now) => {
    const c = collections(deps.db);
    const id = new ObjectId(String(job.payload.report_id));
    const report = await c.reports.findOne({ _id: id });
    if (!report || report.status !== "queued") return { kind: "done", note: `skipped: ${report?.status ?? "missing"}` };

    const s = await getSettings(deps.db);
    const quiet = quietDeferral(s, now, random);
    if (quiet) return quiet;

    // Daily cap counts every post (dry-run too) so the rhythm matches what live posting would do.
    const today = await c.reports.countDocuments({ published_at: { $gte: startOfIstDay(now) } });
    if (today >= s.daily_post_cap) {
      const until = new Date(nextIstHour(now, s.quiet_hours_ist.end).getTime() + jitterMs(s, random));
      return { kind: "deferred", until, note: `daily cap ${s.daily_post_cap} reached` };
    }

    try {
      const recent = await c.reports
        .find({ x_post_text: { $type: "string" } }, { projection: { x_post_text: 1 } })
        .sort({ published_at: -1 })
        .limit(RECENT_POSTS)
        .toArray();
      const tweet = await deps.writeTweet(
        {
          summary_en: report.summary_en ?? report.raw_description,
          issue_label: report.issue_type ? ISSUE_LABELS[report.issue_type] : "Civic issue",
          locality: locality(report),
          severity: report.severity_score ?? 3,
          description: report.raw_description,
          recentPosts: recent.map((r) => r.x_post_text!),
        },
        report.tagged_handles,
      );

      // Claim the report before posting so a crashed worker's retry can't post it twice.
      const claimed = await c.reports.updateOne(
        { _id: id, status: "queued", x_post_text: null },
        { $set: { x_post_text: tweet.text, updated_at: now } },
      );
      if (claimed.modifiedCount === 0)
        return { kind: "dead", error: "report already has a post in flight — check X manually" };

      let posted: { id: string };
      try {
        posted = await deps.publisher.post({ text: tweet.text, media: mediaForX(report, deps.urls) });
      } catch (err) {
        // Posting definitely failed: release the claim so a retry can try again.
        await c.reports.updateOne({ _id: id }, { $set: { x_post_text: null } });
        throw err;
      }
      await c.reports.updateOne(
        { _id: id },
        {
          $set: {
            status: "published",
            x_tweet_id: posted.id,
            x_dry_run: deps.publisher.dryRun,
            published_at: now,
            updated_at: now,
          },
        },
      );
      return { kind: "done", note: deps.publisher.dryRun ? "dry-run" : `posted ${posted.id}` };
    } catch (err) {
      return failure(err);
    }
  };
}

/** Short, varied, human replies — no AI needed for a two-line nudge. */
export function escalationText(level: number, label: string, place: string, handles: string[], variant: number) {
  const lower = label.toLowerCase();
  const bodies = [
    `${level} people have now reported this ${lower} near ${place}, and it's still there. Could this get some attention please?`,
    `Still unresolved: ${level} residents have flagged this ${lower} near ${place}. Hoping someone can step in.`,
    `Update: ${level} reports now for this ${lower} near ${place}. It keeps coming up — please help get it fixed.`,
  ];
  return composeTweet(bodies[variant % bodies.length], handles);
}

export function escalationReplyHandler(deps: HandlerDeps): JobHandler {
  const random = deps.random ?? Math.random;
  return async (job, now) => {
    const c = collections(deps.db);
    const id = new ObjectId(String(job.payload.report_id));
    const level = Number(job.payload.level);
    const report = await c.reports.findOne({ _id: id });
    if (!report || report.status === "rejected" || report.status === "resolved")
      return { kind: "done", note: `skipped: ${report?.status ?? "missing"}` };
    if (!report.x_tweet_id)
      return {
        kind: "deferred",
        until: new Date(now.getTime() + ESCALATION_WAIT_MS),
        note: "waiting for the original post",
      };

    const s = await getSettings(deps.db);
    const quiet = quietDeferral(s, now, random);
    if (quiet) return quiet;

    try {
      const route = await routeReport(deps.db, {
        issue_type: report.issue_type ?? "other",
        severity: 5,
        corporation: report.corporation,
        ward_id: report.ward_id,
      });
      // Tag Tier 3 plus the local body; keep the 2–4 handle rule.
      const handles = [...new Set([...route.escalation.slice(0, 2), ...report.tagged_handles.slice(0, 1)])].slice(0, 4);
      const label = report.issue_type ? ISSUE_LABELS[report.issue_type] : "issue";
      const text = escalationText(level, label, locality(report), handles, Math.floor(random() * 3));
      // Three cases: dry-run publisher (store only), live reply to a real post, or the original was
      // only ever a dry-run — then there is nothing on X to reply to.
      if (!deps.publisher.dryRun && report.x_dry_run) {
        return { kind: "done", note: "original post was a dry-run; no live reply possible" };
      }
      const posted = await deps.publisher.post({
        text,
        replyTo: deps.publisher.dryRun ? undefined : report.x_tweet_id,
      });
      await c.reports.updateOne(
        { _id: id },
        {
          $set: { status: "escalated", updated_at: now },
          $addToSet: { escalation_levels_sent: level },
          $push: {
            escalation_replies: { level, text, x_tweet_id: posted.id, dry_run: deps.publisher.dryRun, at: now },
          },
        },
      );
      return { kind: "done", note: `escalation ${level} → ${posted.id}` };
    } catch (err) {
      return failure(err);
    }
  };
}
