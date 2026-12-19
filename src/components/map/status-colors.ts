import type { MapStatus } from "@/lib/map-api";

/** Twitter-palette colours shared by the map layers and the legend. */
export const STATUS_COLORS: Record<MapStatus, string> = {
  open: "#1D9BF0",
  escalated: "#F4212E",
  resolved: "#00BA7C",
};

export const STATUS_NAMES: Record<MapStatus, string> = {
  open: "Open",
  escalated: "Escalated",
  resolved: "Resolved",
};
