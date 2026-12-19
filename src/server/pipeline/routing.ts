import type { Db } from "mongodb";
import type { IssueType } from "@/lib/issue-types";
import { collections } from "@/server/db/collections";
import type { AuthorityDoc, Corporation } from "@/server/db/types";

/** PRD FR-3: cap @mentions at 2–4 per post to avoid X spam penalties. */
export const MIN_HANDLES = 2;
export const MAX_HANDLES = 4;
/** Tier 3 joins the first post when severity is at least this. */
export const TIER3_SEVERITY = 4;

export interface RouteInput {
  issue_type: IssueType;
  severity: number;
  corporation: Corporation | null;
  ward_id: string | null;
}

export interface Route {
  /** Handles for the post, in order: local body first, escalation last. */
  handles: string[];
  /** Tier 3 handles for later escalation replies (not necessarily in `handles`). */
  escalation: string[];
  /** Handles used here that an admin hasn't verified yet. */
  unverified: string[];
}

export type RouteAuthority = Pick<
  AuthorityDoc,
  "handle" | "tier" | "department" | "priority" | "verified" | "issue_types" | "scope_type" | "scope_id"
>;

const byPriority = (a: RouteAuthority, b: RouteAuthority) =>
  a.priority - b.priority || a.handle.localeCompare(b.handle);

/** Pure selection logic — exported for table tests. */
export function selectHandles(authorities: RouteAuthority[], input: RouteInput): Route {
  const corp = input.corporation?.toLowerCase() ?? null;
  const local = (a: RouteAuthority) =>
    (a.scope_type === "ward" && a.scope_id === input.ward_id) ||
    (a.scope_type === "corporation" && a.scope_id === corp);
  const handles = (a: RouteAuthority) => a.issue_types.includes(input.issue_type);

  const tier1 = authorities.filter((a) => a.tier === 1 && local(a) && handles(a)).sort(byPriority);
  const tier2 = authorities.filter((a) => a.tier === 2 && handles(a)).sort(byPriority);
  const tier3 = authorities.filter((a) => a.tier === 3 && handles(a)).sort(byPriority);

  const chosen: RouteAuthority[] = [];
  const add = (a: RouteAuthority | undefined) => {
    if (a && chosen.length < MAX_HANDLES && !chosen.some((c) => c.handle === a.handle)) chosen.push(a);
  };
  const distinctDepartments = (list: RouteAuthority[], n: number) => {
    const seen = new Set<string>();
    return list.filter((a) => !seen.has(a.department) && seen.add(a.department)).slice(0, n);
  };

  // Tier 1: the local body plus, if relevant, one other local department (e.g. zonal traffic police).
  const t1 = distinctDepartments(tier1, 2);
  // Tier 2: city-wide owner, preferring the same department as the local handle so the chain is coherent.
  const primaryDept = t1[0]?.department;
  const t2Sorted = [...tier2].sort(
    (a, b) => Number(a.department !== primaryDept) - Number(b.department !== primaryDept) || byPriority(a, b),
  );
  const t2 = distinctDepartments(t2Sorted, t1.length ? 1 : 2);
  const t3 = severityNeedsTier3(input.severity) ? tier3.slice(0, 1) : [];

  // Reserve room for the escalation handle before filling the second Tier 1 slot.
  t1.slice(0, 1).forEach(add);
  t2.forEach(add);
  t3.forEach(add);
  t1.slice(1).forEach(add);

  // Never post with fewer than 2 handles: fall back to the corporation's general civic handle, then the city's.
  if (chosen.length < MIN_HANDLES) {
    const general = (a: RouteAuthority) => a.issue_types.includes("other");
    add(authorities.filter((a) => a.tier === 1 && local(a) && general(a)).sort(byPriority)[0]);
    add(authorities.filter((a) => a.tier === 2 && general(a)).sort(byPriority)[0]);
  }

  // Post order: local → city → escalation.
  const ordered = [...chosen].sort((a, b) => a.tier - b.tier);
  return {
    handles: ordered.map((a) => a.handle),
    escalation: tier3.slice(0, 2).map((a) => a.handle),
    unverified: ordered.filter((a) => !a.verified).map((a) => a.handle),
  };
}

export const severityNeedsTier3 = (severity: number) => severity >= TIER3_SEVERITY;

export async function routeReport(db: Db, input: RouteInput): Promise<Route> {
  const authorities = await collections(db)
    .authorities.find(
      { is_active: true },
      {
        projection: {
          _id: 0,
          handle: 1,
          tier: 1,
          department: 1,
          priority: 1,
          verified: 1,
          issue_types: 1,
          scope_type: 1,
          scope_id: 1,
        },
      },
    )
    .toArray();
  return selectHandles(authorities, input);
}
