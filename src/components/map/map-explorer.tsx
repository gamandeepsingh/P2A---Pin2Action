"use client";

import dynamic from "next/dynamic";
import { TriangleAlertIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { MapFilters } from "@/lib/api/map-client";
import { ISSUE_LABELS, ISSUE_TYPES, type IssueType } from "@/lib/issue-types";
import { MAP_STATUSES, type MapStatus } from "@/lib/map-api";
import { cn } from "@/lib/utils";
import { STATUS_COLORS, STATUS_NAMES } from "./status-colors";

const ReportsMap = dynamic(() => import("./reports-map"), {
  ssr: false,
  loading: () => <Skeleton className="h-[60vh] min-h-80 w-full rounded-2xl" />,
});

const CORPS = ["Central", "East", "West", "North", "South"] as const;
const ALL = "all";

export function MapExplorer() {
  const [type, setType] = useState<IssueType | null>(null);
  const [corp, setCorp] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<MapStatus[]>([...MAP_STATUSES]);
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filters = useMemo<MapFilters>(() => ({ type, corp, statuses }), [type, corp, statuses]);

  const toggle = (s: MapStatus) =>
    setStatuses((cur) => (cur.includes(s) ? (cur.length > 1 ? cur.filter((x) => x !== s) : cur) : [...cur, s]));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Map filters">
        <Select value={type ?? ALL} onValueChange={(v) => setType(v === ALL ? null : (v as IssueType))}>
          <SelectTrigger className="w-44" aria-label="Issue type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All issues</SelectItem>
            {ISSUE_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {ISSUE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={corp ?? ALL} onValueChange={(v) => setCorp(v === ALL ? null : v)}>
          <SelectTrigger className="w-44" aria-label="Corporation">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All corporations</SelectItem>
            {CORPS.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex gap-1" aria-label="Status">
          {MAP_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={statuses.includes(s)}
              onClick={() => toggle(s)}
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold transition-opacity",
                !statuses.includes(s) && "opacity-45",
              )}
            >
              <span aria-hidden className="size-2.5 rounded-full" style={{ background: STATUS_COLORS[s] }} />
              {STATUS_NAMES[s]}
            </button>
          ))}
        </div>
        <span className="text-muted-foreground ml-auto text-sm" aria-live="polite" data-testid="pin-count">
          {count === null ? "" : `${count} ${count === 1 ? "report" : "reports"} in view`}
        </span>
      </div>
      {error && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <ReportsMap filters={filters} onPins={setCount} onError={setError} />
    </div>
  );
}
