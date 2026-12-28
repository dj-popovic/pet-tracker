import type { ShiftOut } from '@pet-tracker/api-client';
import { describe, expect, it } from 'vitest';
import { isOnDuty, shiftBody, shiftText, shiftValues } from './escalation';

const shift = {
  id: 's',
  user: { id: 'u' },
  level: 'BACKUP',
  starts_at: '2026-12-28T07:00:00Z',
  ends_at: '2026-12-28T19:00:00Z',
} as ShiftOut;

describe('shifts', () => {
  it('are told in Belgrade time', () => {
    expect(shiftText(shift)).toBe('28.12.2026. od 08:00 do 20:00');
    expect(shiftText({ ...shift, ends_at: '2026-12-29T07:00:00Z' })).toBe(
      '28.12.2026. 08:00 – 29.12.2026. 08:00',
    );
  });

  it('end at the moment of their end', () => {
    expect(isOnDuty(shift, Date.parse(shift.starts_at))).toBe(true);
    expect(isOnDuty(shift, Date.parse(shift.ends_at))).toBe(false);
  });

  it('come back from the form as they were', () => {
    expect(shiftBody(shiftValues(shift, ''))).toEqual({
      user_id: 'u',
      level: 'BACKUP',
      starts_at: '2026-12-28T07:00:00.000Z',
      ends_at: '2026-12-28T19:00:00.000Z',
    });
  });

  it('name every field that is missing', () => {
    const values = { ...shiftValues(null, shift.starts_at), starts_at: '8 sati' };
    expect(() => shiftBody(values)).toThrow(
      expect.objectContaining({
        fields: { starts_at: 'time_invalid', ends_at: 'time_invalid', user_id: 'missing' },
      }),
    );
  });
});
