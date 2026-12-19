import { z } from "zod";
import { ISSUE_TYPES, type IssueType } from "./issue-types";

/** Public map statuses: "open" covers queued + published. */
export const MAP_STATUSES = ["open", "escalated", "resolved"] as const;
export type MapStatus = (typeof MAP_STATUSES)[number];

export const MAP_PAGE_SIZE = 500;

const csv = <T extends string>(values: readonly T[]) =>
  z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",").filter(Boolean) : []))
    .pipe(z.array(z.enum(values as unknown as [T, ...T[]])));

export const MapQuerySchema = z.object({
  bbox: z
    .string()
    .transform((s) => s.split(",").map(Number))
    .pipe(
      z.tuple([
        z.number().min(-180).max(180),
        z.number().min(-90).max(90),
        z.number().min(-180).max(180),
        z.number().min(-90).max(90),
      ]),
    )
    .refine(([w, s, e, n]) => w < e && s < n, "bbox must be minLng,minLat,maxLng,maxLat"),
  type: csv(ISSUE_TYPES),
  status: csv(MAP_STATUSES),
  corp: z.enum(["Central", "East", "West", "North", "South"]).optional(),
  cursor: z
    .string()
    .regex(/^[0-9a-f]{24}$/)
    .optional(),
});
export type MapQuery = z.infer<typeof MapQuerySchema>;

export interface PinProps {
  id: string;
  status: MapStatus;
  issue_type: IssueType | null;
  count: number;
}

export interface PinCollection {
  type: "FeatureCollection";
  features: { type: "Feature"; geometry: { type: "Point"; coordinates: [number, number] }; properties: PinProps }[];
  next_cursor: string | null;
}

export interface LeaderboardRow {
  key: string;
  label: string;
  corporation: string;
  open: number;
  resolved: number;
  total: number;
  resolution_rate: number;
}
