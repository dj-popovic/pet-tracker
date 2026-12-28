/** The report of a lost or stolen pet, for the panel and the mobile app. */
import {
  ApiError,
  type AlarmResolution,
  type LostKind,
  type LostReportClose,
  type LostReportIn,
  type LostReportOut,
} from '@pet-tracker/api-client';
import { localToday, momentOf, parseTime } from './dates';
import type { FormSection, FormValues } from './forms';
import { LOST_KIND, options, resolutions } from './labels';

export const LOST_FORM: FormSection[] = [
  {
    title: 'Prijava',
    fields: [
      {
        key: 'kind',
        label: 'Šta se desilo',
        kind: 'select',
        required: true,
        options: options(LOST_KIND),
      },
      { key: 'last_seen_date', label: 'Poslednji put viđen', kind: 'date' },
      {
        key: 'last_seen_at',
        label: 'U koliko sati',
        kind: 'time',
        hint: 'Može i približno. Ako ne znate, ostavite prazno.',
      },
      {
        key: 'last_seen_note',
        label: 'Gde i kako',
        kind: 'multiline',
        hint: 'Sve što može da pomogne u potrazi.',
      },
    ],
  },
];

export function lostValues(now: number): FormValues {
  const today = localToday(new Date(now));
  return { kind: 'LOST', last_seen_date: today, last_seen_at: '', last_seen_note: '' };
}

export function lostBody(values: FormValues, now: number): LostReportIn {
  const { kind, last_seen_date: date = '', last_seen_at: typed = '', last_seen_note } = values;
  const today = localToday(new Date(now));
  const time = parseTime(typed);
  const fields: Record<string, string> = {};
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) fields.last_seen_date = 'date_invalid';
  // Another day without an hour would be silently lost.
  if (typed.trim() ? !time : date && date !== today) fields.last_seen_at = 'time_invalid';
  if (Object.keys(fields).length > 0) throw new ApiError('validation_error', 422, fields);
  return {
    kind: kind as LostKind,
    last_seen_at: time ? momentOf(date || today, time) : null,
    last_seen_note: last_seen_note?.trim() || null,
  };
}

export const CLOSE_FORM: FormSection[] = [
  {
    title: 'Zatvaranje prijave',
    fields: [
      {
        key: 'resolution',
        label: 'Razlog',
        kind: 'select',
        required: true,
        options: resolutions('PET_REPORTED_LOST'),
        hint: 'Perimetar posle toga ponovo čuva ljubimca. Ako još nije kod kuće, pauzirajte ga da se ne otvori alarm.',
      },
      { key: 'note', label: 'Napomena', kind: 'multiline' },
    ],
  },
];

export const CLOSE_VALUES: FormValues = { resolution: 'FOUND', note: '' };

export function closeBody({ resolution, note }: FormValues): LostReportClose {
  return { resolution: resolution as AlarmResolution, note: note?.trim() || null };
}

const TRACK_DAYS = 7;

/** From when to show the way during a search: a day before the pet was last seen. */
export function searchFrom(report: LostReportOut, now: number): string {
  const seen = Math.min(
    Date.parse(report.reported_at),
    Date.parse(report.last_seen_at ?? report.reported_at),
  );
  return new Date(Math.max(seen - 86_400_000, now - TRACK_DAYS * 86_400_000)).toISOString();
}
