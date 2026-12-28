import type { AuditOut, SettingName, SettingOut } from '@pet-tracker/api-client';
import { expect, test } from 'vitest';
import {
  AUDIT_ACTION,
  AUDIT_FILTERS,
  auditDetails,
  isOlderVersion,
  settingsForm,
  settingsRecord,
} from './admin';
import { hintOf, toPatch, toValues } from './forms';

test('versions are compared by numbers', () => {
  expect(isOlderVersion('0.9.1', '0.10.0')).toBe(true);
  expect(isOlderVersion('1.0.0', '1.0.0')).toBe(false);
  expect(isOlderVersion('1.0.0', '0.99.99')).toBe(false);
  expect(isOlderVersion('0.1.0', '0.0.0')).toBe(false);
  // Better an old app than none.
  expect(isOlderVersion('', '1.0.0')).toBe(true);
  expect(isOlderVersion('x', '1.0.0')).toBe(false);
});

const setting = (name: SettingName, value: number | string, extra: Partial<SettingOut> = {}) => ({
  name,
  value,
  default: value,
  minimum: null,
  maximum: null,
  ...extra,
});

test('the settings form sends only what was changed', () => {
  const settings: SettingOut[] = [
    setting('perimeter.suspect_minutes', 3, { minimum: 0, maximum: 60 }),
    setting('escalation.owner_call_minutes', 2.5, { maximum: 60 }),
    setting('app.min_version', '0.0.0'),
  ];
  const form = settingsForm(settings);
  const field = form[1]?.fields[0];
  expect(field && hintOf(field, '')).toContain('Najviše 60. Podrazumevano 2,5.');
  const before = toValues(form, settingsRecord(settings));
  expect(before['escalation.owner_call_minutes']).toBe('2,5');
  const after = { ...before, 'escalation.owner_call_minutes': '3,5', 'app.min_version': '1.0.0' };
  expect(toPatch(form, before, after)).toEqual({
    'escalation.owner_call_minutes': 3.5,
    'app.min_version': '1.0.0',
  });
});

test('every action is in exactly one group', () => {
  const groups: string[] = AUDIT_FILTERS.flatMap((filter) => filter.groups);
  expect(new Set(groups).size).toBe(groups.length);
  for (const action of Object.keys(AUDIT_ACTION)) {
    expect(groups).toContain(action.split('.')[0]);
  }
});

const say = (action: AuditOut['action'], details: AuditOut['details']) =>
  auditDetails({ id: '1', at: '', action, actor: null, ip: null, subjects: [], details });

test('details are told in words', () => {
  expect(say('owner.updated', { fields: ['city', 'address'] })).toMatch(/^Izmenjeno: mesto, /);
  expect(
    say('settings.updated', {
      changes: [{ name: 'perimeter.suspect_minutes', from: 3, to: 4.5 }],
    }),
  ).toBe('Rok za proveru izlaska (min): 3 → 4,5');
  expect(say('auth.login', { client: 'PANEL' })).toBe('Panel');
  expect(say('perimeter.paused', { reason: 'WALK', resume_at: '2026-05-31T10:00:00Z' })).toBe(
    'Šetnja; do 31.05.2026. 12:00',
  );
  expect(say('alarm.acknowledged', { alarm_id: 'abc' })).toBe('');
});
