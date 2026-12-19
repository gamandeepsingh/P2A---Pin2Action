"use client";

import { useState } from "react";
import { DescriptionField } from "./description-field";
import { EvidenceUploader } from "./evidence-uploader";
import { LocationPicker } from "./location-picker";

/** Interim composition until the full report stepper + submit lands (Phase 7). */
export function ReportLocationStep() {
  const [description, setDescription] = useState("");
  return (
    <div className="space-y-8">
      <LocationPicker onChange={() => {}} />
      <section aria-labelledby="evidence" className="space-y-3">
        <h2 id="evidence" className="text-lg font-bold">
          2. Add a photo or short video
        </h2>
        <EvidenceUploader onChange={() => {}} />
      </section>
      <section aria-labelledby="describe" className="space-y-3">
        <h2 id="describe" className="sr-only">
          3. Describe it
        </h2>
        <DescriptionField value={description} onChange={setDescription} />
      </section>
    </div>
  );
}
