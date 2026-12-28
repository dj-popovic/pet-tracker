import type { PositionOut } from '@pet-tracker/api-client';
import { expect, test } from 'vitest';
import { exactPoints, trackParts } from './track';

const at = (minute: number, is_gps_valid = true) =>
  ({
    time: new Date(Date.UTC(2026, 5, 1, 8, minute)).toISOString(),
    is_gps_valid,
  }) as PositionOut;

test('no line is drawn over a time without reports', () => {
  const points = [at(0), at(30), at(61), at(62)];
  expect(trackParts(points)).toEqual([points.slice(0, 2), points.slice(2)]);
  expect(trackParts([])).toEqual([]);
});

test('an approximate place is not a part of the way', () => {
  expect(exactPoints([at(0), at(1, false)])).toEqual([at(0)]);
});
