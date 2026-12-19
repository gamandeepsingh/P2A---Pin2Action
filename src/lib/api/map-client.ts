import type { IssueType } from "@/lib/issue-types";
import type { MapStatus, PinCollection } from "@/lib/map-api";
import type { PublicReport } from "@/server/reports/public";
import { handle } from "./location-client";

export interface MapFilters {
  type: IssueType | null;
  corp: string | null;
  statuses: MapStatus[];
}

const MAX_PAGES = 4;

/** All pins in the bbox (up to MAX_PAGES pages), following the cursor. */
export async function fetchPins(
  bbox: [number, number, number, number],
  f: MapFilters,
  signal?: AbortSignal,
): Promise<PinCollection["features"]> {
  const features: PinCollection["features"] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const qs = new URLSearchParams({ bbox: bbox.map((n) => n.toFixed(5)).join(",") });
    if (f.type) qs.set("type", f.type);
    if (f.corp) qs.set("corp", f.corp);
    if (f.statuses.length) qs.set("status", f.statuses.join(","));
    if (cursor) qs.set("cursor", cursor);
    const res: PinCollection = await fetch(`/api/map/reports?${qs}`, { signal }).then(handle<PinCollection>);
    features.push(...res.features);
    cursor = res.next_cursor;
    if (!cursor) break;
  }
  return features;
}

export const fetchReport = (id: string, signal?: AbortSignal) =>
  fetch(`/api/reports/${id}`, { signal }).then(handle<PublicReport>);
