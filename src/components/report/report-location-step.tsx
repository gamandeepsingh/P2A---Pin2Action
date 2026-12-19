"use client";

import { LocationPicker } from "./location-picker";

/** Temporary wrapper until the full report stepper lands (Phase 7). */
export function ReportLocationStep() {
  return <LocationPicker onChange={() => {}} />;
}
