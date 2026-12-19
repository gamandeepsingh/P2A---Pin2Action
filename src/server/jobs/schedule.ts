/** Time rules in India Standard Time (UTC+5:30, no DST). */
const IST_OFFSET_MS = 330 * 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const istHour = (d: Date) => new Date(d.getTime() + IST_OFFSET_MS).getUTCHours();

/** Quiet hours may wrap midnight, e.g. {start: 23, end: 7}. */
export function inQuietHours(d: Date, q: { start: number; end: number }): boolean {
  const h = istHour(d);
  return q.start === q.end ? false : q.start < q.end ? h >= q.start && h < q.end : h >= q.start || h < q.end;
}

/** Start of the IST calendar day containing `d`, as a UTC instant. */
export function startOfIstDay(d: Date): Date {
  const shifted = d.getTime() + IST_OFFSET_MS;
  return new Date(shifted - (shifted % DAY) - IST_OFFSET_MS);
}

/** The next instant (strictly after `d`) when the IST clock reads `hour`:00. */
export function nextIstHour(d: Date, hour: number): Date {
  let t = startOfIstDay(d).getTime() + hour * HOUR;
  while (t <= d.getTime()) t += DAY;
  return new Date(t);
}
