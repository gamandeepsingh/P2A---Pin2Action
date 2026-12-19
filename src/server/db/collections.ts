import type { Db } from "mongodb";
import type {
  AuditLogDoc,
  AuthorityDoc,
  ConfirmationDoc,
  CorporationDoc,
  JobDoc,
  RateLimitDoc,
  ReportDoc,
  SettingsDoc,
  WardDoc,
} from "./types";

export const COLLECTIONS = {
  wards: "bengaluru_wards",
  corporations: "bengaluru_corporations",
  authorities: "authorities",
  reports: "reports",
  confirmations: "confirmations",
  jobs: "jobs",
  rateLimits: "rate_limits",
  settings: "settings",
  auditLog: "audit_log",
} as const;

export function collections(db: Db) {
  return {
    wards: db.collection<WardDoc>(COLLECTIONS.wards),
    corporations: db.collection<CorporationDoc>(COLLECTIONS.corporations),
    authorities: db.collection<AuthorityDoc>(COLLECTIONS.authorities),
    reports: db.collection<ReportDoc>(COLLECTIONS.reports),
    confirmations: db.collection<ConfirmationDoc>(COLLECTIONS.confirmations),
    jobs: db.collection<JobDoc>(COLLECTIONS.jobs),
    rateLimits: db.collection<RateLimitDoc>(COLLECTIONS.rateLimits),
    settings: db.collection<SettingsDoc>(COLLECTIONS.settings),
    auditLog: db.collection<AuditLogDoc>(COLLECTIONS.auditLog),
  };
}

export type Collections = ReturnType<typeof collections>;
