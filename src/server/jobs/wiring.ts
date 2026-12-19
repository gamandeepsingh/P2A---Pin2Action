import "server-only";
import type { Db } from "mongodb";
import { env } from "@/lib/env";
import { writeTweet } from "@/server/pipeline/tweet-writer";
import { cloudinary } from "@/server/services/cloudinary";
import { createXClient } from "@/server/services/x/client";
import { dryRunPublisher, livePublisher, type Publisher } from "@/server/services/x/publisher";
import { escalationReplyHandler, publishReportHandler, type HandlerDeps } from "./handlers";
import type { JobHandler } from "./runner";

/** Live only with all four OAuth 1.0a keys AND X_PUBLISH_MODE=live; otherwise dry-run. */
export function publisher(): Publisher {
  const e = env();
  if (!e.xEnabled) return dryRunPublisher();
  return livePublisher(
    createXClient({
      consumerKey: e.X_API_KEY!,
      consumerSecret: e.X_API_SECRET!,
      token: e.X_ACCESS_TOKEN!,
      tokenSecret: e.X_ACCESS_TOKEN_SECRET!,
    }),
  );
}

export function jobHandlers(db: Db, overrides: Partial<HandlerDeps> = {}): Record<string, JobHandler> {
  const deps: HandlerDeps = {
    db,
    publisher: publisher(),
    writeTweet: (input, handles) => writeTweet(input, handles),
    urls: cloudinary().urls,
    ...overrides,
  };
  return {
    publish_report: publishReportHandler(deps),
    escalation_reply: escalationReplyHandler(deps),
  };
}
