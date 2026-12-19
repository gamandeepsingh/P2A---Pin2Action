export const DESCRIPTION_LIMITS = { min: 10, max: 1000 } as const;

export function descriptionError(text: string): string | null {
  const t = text.trim();
  if (t.length < DESCRIPTION_LIMITS.min)
    return `Please describe the problem in at least ${DESCRIPTION_LIMITS.min} characters.`;
  if (t.length > DESCRIPTION_LIMITS.max) return `Please keep it under ${DESCRIPTION_LIMITS.max} characters.`;
  return null;
}
