import type { PetOut, VetServiceOut } from '@pet-tracker/api-client';
import { describe, expect, test } from 'vitest';
import {
  CLINIC_FORM,
  CONTACT_FORM,
  dayBounds,
  describePet,
  formatAge,
  formatAgo,
  formatDate,
  formatDateTime,
  formatDuration,
  formatMeters,
  localToday,
  microchipWarning,
  parseDate,
  PET_FORM,
  petBody,
  petValues,
  reminders,
  toBody,
  toPatch,
  toValues,
} from './index';

const TODAY = '2026-06-15';

function hours(date: string) {
  const { from, to } = dayBounds(date);
  return [from, (Date.parse(to) - Date.parse(from)) / 3_600_000];
}

describe('dates', () => {
  test('how long an alarm lasts, and how far the pet is', () => {
    const start = '2026-05-31T10:00:00Z';
    const lasts = (minutes: number) => formatDuration(start, Date.parse(start) + minutes * 60_000);
    expect([0, 12, 60, 185, 3000].map(lasts)).toEqual([
      'manje od minuta',
      '12 min',
      '1 h',
      '3 h 5 min',
      '2 dana',
    ]);
    // The clock of this device may be a little behind.
    expect(lasts(-1)).toBe('manje od minuta');
    expect([62.5, 340, 1000, 1250].map(formatMeters)).toEqual([
      '62,5 m',
      '340 m',
      '1 km',
      '1,3 km',
    ]);
  });

  test('a day in Belgrade as moments, also when the clock changes', () => {
    expect(hours('2026-06-15')).toEqual(['2026-06-14T22:00:00.000Z', 24]);
    expect(hours('2026-12-15')).toEqual(['2026-12-14T23:00:00.000Z', 24]);
    expect(hours('2026-03-29')).toEqual(['2026-03-28T23:00:00.000Z', 23]);
    expect(hours('2026-10-25')).toEqual(['2026-10-24T22:00:00.000Z', 25]);
  });

  test('how long ago', () => {
    const now = Date.parse('2026-06-15T12:00:00Z');
    expect(formatAgo('2026-06-15T12:00:30Z', now)).toBe('upravo sada');
    expect(formatAgo('2026-06-15T11:39:00Z', now)).toBe('pre 21 minut');
    expect(formatAgo('2026-06-15T09:00:00Z', now)).toBe('pre 3 sata');
    expect(formatAgo('2026-06-10T09:00:00Z', now)).toBe('pre 5 dana');
  });

  test('are shown and read the Serbian way', () => {
    expect(formatDate('2026-05-31')).toBe('31.05.2026.');
    expect(formatDate(null)).toBe('–');
    expect(parseDate('31.5.2026.')).toBe('2026-05-31');
    expect(parseDate(' 01. 02. 2026 ')).toBe('2026-02-01');
    expect(parseDate('31052026')).toBe('2026-05-31');
    for (const bad of ['31.02.2026', '5.2026', '2026-05-31', 'juče', '']) {
      expect(parseDate(bad), bad).toBeNull();
    }
  });

  test('moments are in Belgrade time, in summer and winter', () => {
    expect(formatDateTime('2026-07-01T22:30:00Z')).toBe('02.07.2026. 00:30');
    expect(formatDateTime('2026-01-01T22:30:00Z')).toBe('01.01.2026. 23:30');
    expect(localToday(new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02');
  });

  test.each([
    ['2026-06-10', '0 meseci'],
    ['2026-05-15', '1 mesec'],
    ['2026-02-16', '3 meseca'],
    ['2025-06-15', '1 godina'],
    ['2024-01-10', '2 godine i 5 meseci'],
    ['2015-01-10', '11 godina'],
    ['2005-01-10', '21 godina'],
  ])('a pet born on %s is %s old', (birth_date, text) => {
    expect(formatAge({ birth_date, birth_date_is_approximate: false }, TODAY)).toBe(text);
  });

  test('an approximate age says so', () => {
    const pet = { birth_date: '2023-06-01', birth_date_is_approximate: true };
    expect(formatAge(pet, TODAY)).toBe('oko 3 godine');
  });
});

describe('forms', () => {
  const stored = {
    first_name: 'Ana',
    last_name: 'Šarić',
    phone: '+381641234567',
    address: 'Dunavska 1',
    city: 'Novi Sad',
    postal_code: null,
    backup_contact_name: null,
    backup_contact_phone: null,
  };

  test('nothing is sent when nothing changed', () => {
    const values = toValues(CONTACT_FORM, stored);
    expect(toPatch(CONTACT_FORM, values, { ...values })).toEqual({});
  });

  test('only changed fields are sent, and a cleared one becomes null', () => {
    const before = toValues(CONTACT_FORM, { ...stored, postal_code: '21000' });
    const after = { ...before, city: 'Beograd', postal_code: ' ' };
    expect(toPatch(CONTACT_FORM, before, after)).toEqual({ city: 'Beograd', postal_code: null });
  });

  const pet = {
    name: 'Reks',
    species: 'DOG',
    weight_kg: 4.5,
    is_microchipped: true,
    microchip_number: '688000000000001',
    microchipped_at: '2024-01-01',
    birth_date: '2023-12-01',
    birth_date_is_approximate: true,
    is_neutered: false,
    vet_clinic: { id: 'c1' },
  } as PetOut;

  test('numbers use a comma, and yes/no survives the round trip', () => {
    const values = petValues(pet, TODAY);
    expect(values).toMatchObject({ weight_kg: '4,5', is_neutered: 'false', vet_clinic_id: 'c1' });
    const body = toBody(PET_FORM, { ...values, weight_kg: '4,75', neck_cm: 'abc' });
    expect(body).toMatchObject({ weight_kg: 4.75, neck_cm: 'abc', is_neutered: false, sex: null });
  });

  test('saying that there is no chip clears its data', () => {
    const before = petValues(pet, TODAY);
    expect(toPatch(PET_FORM, before, { ...before, is_microchipped: 'false' })).toEqual({
      is_microchipped: false,
      microchip_number: null,
      microchipped_at: null,
    });
  });

  test('an approximate date is edited as an age', () => {
    const before = petValues(pet, TODAY);
    expect(before).toMatchObject({ approximate_age: '2,5', birth_date: '' });
    const patch = (after: object) =>
      petBody(toPatch(PET_FORM, before, { ...before, ...after } as Record<string, string>));
    expect(patch({})).toEqual({});
    expect(patch({ approximate_age: '3' })).toEqual({ approximate_age_months: 36 });
    expect(patch({ approximate_age: '' })).toEqual({ birth_date: null });
    expect(patch({ birth_date: '2023-11-05' })).toEqual({ birth_date: '2023-11-05' });
  });

  test('an exact date can be replaced with an age', () => {
    const before = petValues({ ...pet, birth_date_is_approximate: false }, TODAY);
    const after = { ...before, birth_date: '', approximate_age: '2' };
    expect(petBody(toPatch(PET_FORM, before, after))).toEqual({ approximate_age_months: 24 });
  });

  test('a pet can be read as text, without what is unknown', () => {
    const [basic, ...rest] = describePet({
      ...pet,
      vet_clinic: null,
      birth_date_is_approximate: false,
    });
    expect(basic?.rows).toContainEqual({ label: 'Vrsta', value: 'Pas' });
    expect(basic?.rows.find(({ label }) => label === 'Starost')?.value).toContain('(01.12.2023.)');
    expect(basic?.rows).toContainEqual({ label: 'Sterilisan', value: 'Ne' });
    expect(rest.map(({ title }) => title)).toEqual(['Izgled', 'Identifikacija']);
    expect(rest[0]?.rows).toEqual([{ label: 'Težina (kg)', value: '4,5' }]);
  });

  test('a foreign chip gives a warning, not an error', () => {
    expect(microchipWarning('688000000000001')).toBeUndefined();
    expect(microchipWarning('6880')).toBeUndefined();
    expect(microchipWarning('191000000000001')).toContain('688');
  });
});

const service = (extra: Partial<VetServiceOut>): VetServiceOut => ({
  id: 's1',
  type: 'DEWORMING',
  clinic: null,
  performed_at: '2026-01-01',
  next_due_at: null,
  description: null,
  ...extra,
});

describe('reminders', () => {
  test('cover the coming month and what is late, the most urgent first', () => {
    const found = reminders(
      { rabies_valid_until: '2026-06-16' },
      [
        service({ id: 'late', next_due_at: '2026-06-13' }),
        service({ id: 'far', type: 'CHECKUP', next_due_at: '2026-07-16' }),
        service({ id: 'edge', type: 'FLEA_TICK', next_due_at: '2026-07-15' }),
      ],
      TODAY,
    );
    expect(found.map(({ id, overdue }) => [id, overdue])).toEqual([
      ['late', true],
      ['rabies', false],
      ['edge', false],
    ]);
    expect(found[0]?.text).toBe('Čišćenje od parazita: kasni 2 dana (13.06.2026.)');
    expect(found[1]?.text).toBe('Vakcina protiv besnila: sutra (16.06.2026.)');
  });

  test('a newer service of the same type replaces the old date', () => {
    const services = [
      service({ id: 'old', performed_at: '2025-01-01', next_due_at: '2026-01-01' }),
      service({ id: 'new', performed_at: '2026-06-01', next_due_at: '2027-06-01' }),
    ];
    expect(reminders({ rabies_valid_until: null }, services, TODAY)).toEqual([]);
  });
});

test('a place on the map goes through a form and back', () => {
  const values = toValues(CLINIC_FORM, { name: 'Šapa', location: { lat: 45.25, lon: 19.85 } });
  expect(values.location).toBe('45.25, 19.85');
  expect(toPatch(CLINIC_FORM, values, { ...values })).toEqual({});
  const moved = toPatch(CLINIC_FORM, values, { ...values, location: '45.26,19.85' });
  expect(moved).toEqual({ location: { lat: 45.26, lon: 19.85 } });
  const removed = toPatch(CLINIC_FORM, values, { ...values, location: '' });
  expect(removed).toEqual({ location: null });
});
