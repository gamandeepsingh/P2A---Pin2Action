/** Strip contact details from citizen text before it reaches Claude or X (PRD §4 Step 3). */
// Mobile: 10 digits starting 6–9, any spacing/dash grouping (98450 12345, 984-501-2345), optional +91/0 prefix.
const PHONE = /(?<!\d)(?:\+?91[\s-]?)?(?:0[\s-]?)?[6-9](?:[\s-]?\d){9}(?!\d)|(?<!\d)0\d{2,4}[\s-]?\d{6,8}(?!\d)/g;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const AADHAAR = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;

export function scrubPii(text: string): string {
  return text
    .replace(EMAIL, "[email removed]")
    .replace(AADHAAR, "[number removed]")
    .replace(PHONE, "[phone removed]")
    .trim();
}
