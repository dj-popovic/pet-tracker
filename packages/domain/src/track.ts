import type { PositionOut } from '@pet-tracker/api-client';

/** Longer than this the collar counts as offline, and nobody knows where the pet went. */
const GAP_MS = 30 * 60_000;

/** The way in parts, without a line over the time when the collar did not report. */
export function trackParts(points: PositionOut[]): PositionOut[][] {
  const parts: PositionOut[][] = [];
  let last: PositionOut | undefined;
  for (const point of points) {
    const part = parts.at(-1);
    if (part && last && Date.parse(point.time) - Date.parse(last.time) <= GAP_MS) part.push(point);
    else parts.push([point]);
    last = point;
  }
  return parts;
}

/** Only GPS places make a way. The others can be a kilometer off. */
export function exactPoints(points: PositionOut[]): PositionOut[] {
  return points.filter(({ is_gps_valid }) => is_gps_valid);
}
