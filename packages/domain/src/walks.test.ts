import { ApiError, errorText, fieldErrors, type LostReportOut } from '@pet-tracker/api-client';
import { expect, test } from 'vitest';
import { formatUntil, momentOf, parseTime } from './dates';
import { resolutions } from './labels';
import { lostBody, lostValues, searchFrom } from './lost';
import { mustConfirm, nextTime, PAUSE_VALUES, pauseBody, pauseForm, walkError } from './walks';

/** 18:00 in Belgrade, in summer. */
const NOW = Date.parse('2026-05-31T16:00:00Z');

test('a time of day, however it is typed', () => {
  expect(['18:30', '18.30', '1830', '8', '08:05', ' 0:00 '].map(parseTime)).toEqual([
    '18:30',
    '18:30',
    '18:30',
    '08:00',
    '08:05',
    '00:00',
  ]);
  expect(['', '24:00', '18:60', '185', 'sutra'].map(parseTime)).toEqual([
    null,
    null,
    null,
    // 1:85 does not exist, and nobody can know what else was meant.
    null,
    null,
  ]);
});

test('a time in Belgrade as a moment, in summer and in winter', () => {
  expect(momentOf('2026-05-31', '18:30')).toBe('2026-05-31T16:30:00.000Z');
  expect(momentOf('2026-12-31', '18:30')).toBe('2026-12-31T17:30:00.000Z');
  expect(momentOf('2026-12-31', '00:30')).toBe('2026-12-30T23:30:00.000Z');
  // The day when the clock goes forward.
  expect(momentOf('2026-03-29', '01:59')).toBe('2026-03-29T00:59:00.000Z');
  expect(momentOf('2026-03-29', '03:00')).toBe('2026-03-29T01:00:00.000Z');
});

test('the end of a walk is the next time the clock shows it', () => {
  expect(nextTime('18:30', NOW)).toBe('2026-05-31T16:30:00.000Z');
  expect(nextTime('2:00', NOW)).toBe('2026-06-01T00:00:00.000Z');
  expect(nextTime('18:00', NOW)).toBe('2026-06-01T16:00:00.000Z');
  expect(nextTime('x', NOW)).toBeNull();
  expect(formatUntil('2026-05-31T16:30:00Z', NOW)).toBe('18:30');
  expect(formatUntil('2026-06-01T00:00:00Z', NOW)).toBe('01.06.2026. 02:00');

  const hint = pauseForm(NOW)[0]?.fields.find(({ key }) => key === 'resume_at')?.hint;
  expect(typeof hint === 'function' && [hint('1830'), hint('2'), hint('')]).toEqual([
    'Danas u 18:30',
    'Sutra u 02:00',
    'Najviše 12 sati od početka.',
  ]);
});

test('a pause lasts an hour unless something else is chosen', () => {
  expect(pauseBody(PAUSE_VALUES, NOW)).toEqual({
    reason: 'WALK',
    resume_at: '2026-05-31T17:00:00.000Z',
  });
  const exact = { ...PAUSE_VALUES, reason: 'VET', duration: 'EXACT', resume_at: '20.15' };
  expect(pauseBody(exact, NOW)).toEqual({ reason: 'VET', resume_at: '2026-05-31T18:15:00.000Z' });
  expect(() => pauseBody({ ...exact, resume_at: 'x' }, NOW)).toThrow(ApiError);
});

test('an extension starts at the end of the pause, or now when it is over', () => {
  const since = '2026-05-31T15:00:00Z';
  const until = (time: string) =>
    pauseBody({ duration: '30' }, NOW, { reason: 'TRANSPORT', since, until: time });
  expect(until('2026-05-31T16:10:00Z')).toEqual({
    reason: 'TRANSPORT',
    resume_at: '2026-05-31T16:40:00.000Z',
  });
  expect(until('2026-05-31T15:30:00Z').resume_at).toBe('2026-05-31T16:30:00.000Z');
});

test('without internet it is clear that the perimeter is as it was', () => {
  expect(errorText(walkError(new ApiError('network')))).toContain('perimetar nije promenjen');
  const tooLong = walkError(new ApiError('validation_error', 422, { resume_at: 'pause_too_long' }));
  expect(errorText(tooLong)).toContain('12 sati');
  expect(fieldErrors(tooLong).resume_at).toContain('12 sati');
  expect(mustConfirm(new ApiError('resume_outside', 409))).toBe(true);
  expect(mustConfirm(new ApiError('network'))).toBe(false);
});

test('the report of a lost pet', () => {
  const values = lostValues(NOW);
  expect(lostBody(values, NOW)).toEqual({ kind: 'LOST', last_seen_at: null, last_seen_note: null });
  const full = { ...values, kind: 'STOLEN', last_seen_at: '1715', last_seen_note: ' Kej ' };
  expect(lostBody(full, NOW)).toEqual({
    kind: 'STOLEN',
    last_seen_at: '2026-05-31T15:15:00.000Z',
    last_seen_note: 'Kej',
  });
  const errors = (change: object) => {
    try {
      lostBody({ ...values, ...change }, NOW);
    } catch (error) {
      return Object.keys(fieldErrors(error));
    }
    return [];
  };
  expect(errors({ last_seen_at: 'uveče' })).toEqual(['last_seen_at']);
  expect(errors({ last_seen_date: '2026-05-30' })).toEqual(['last_seen_at']);
  expect(errors({ last_seen_date: '32.5.' })).toEqual(['last_seen_date', 'last_seen_at']);
  expect(errors({ last_seen_date: '' })).toEqual([]);
});

test('a lost pet is closed only as found, a false alarm, or something else', () => {
  const reasons = resolutions('PET_REPORTED_LOST').map(({ value }) => value);
  expect(reasons).toEqual(['FOUND', 'FALSE_ALARM', 'OTHER']);
  expect(resolutions('PERIMETER_EXIT').length).toBeGreaterThan(3);
});

test('the search shows the way from a day before, but at most a week', () => {
  const report = { reported_at: '2026-05-31T15:00:00Z', last_seen_at: '2026-05-31T14:00:00Z' };
  expect(searchFrom(report as LostReportOut, NOW)).toBe('2026-05-30T14:00:00.000Z');
  const old = { reported_at: '2026-05-01T15:00:00Z', last_seen_at: null };
  expect(searchFrom(old as LostReportOut, NOW)).toBe('2026-05-24T16:00:00.000Z');
});
