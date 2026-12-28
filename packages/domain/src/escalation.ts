/** Alarms and who is told about them, for the panel and the mobile app. */
import type {
  AlarmOut,
  AlarmType,
  Channel,
  DutyLevel,
  MessageStatus,
  ShiftIn,
  ShiftOut,
  StepKind,
  UserOut,
} from '@pet-tracker/api-client';
import { ApiError } from '@pet-tracker/api-client';
import {
  formatDate,
  formatDateTime,
  formatMeters,
  formatTime,
  localToday,
  momentOf,
  parseTime,
} from './dates';
import type { FormSection, FormValues } from './forms';
import { options, type Option } from './labels';

/** The pet is not where it should be, so the owner may take it over or ask for help. */
export function isAway(type: AlarmType): boolean {
  return type === 'PERIMETER_EXIT' || type === 'COLLAR_REMOVED';
}

/** One or two sentences about what is known. */
export function alarmText(alarm: AlarmOut): string {
  switch (alarm.type) {
    case 'WALK_OVERDUE':
      return 'Vreme šetnje je isteklo, a perimetar je i dalje pauziran.';
    case 'DEVICE_OFFLINE':
      return 'Ogrlica se ne javlja. Možda je prazna baterija, ili nema mobilne mreže.';
    case 'LOW_BATTERY':
      return `Baterija ogrlice je na ${alarm.battery_percent ?? '–'}%. Treba je napuniti.`;
    case 'COLLAR_REMOVED':
      return 'Ogrlica javlja da je skinuta. Mapa pokazuje gde je ogrlica, a ne gde je ljubimac.';
    case 'PERIMETER_EXIT':
      break;
    default:
      return '';
  }
  return [
    alarm.distance_m !== null &&
      `Pri otvaranju je bio ${formatMeters(alarm.distance_m)} od perimetra.`,
    !alarm.confirmed &&
      'Izlazak nije potvrđen: javila se samo jedna lokacija napolju, a zatim nijedna.',
    alarm.returned_at && `Vratio se u perimetar ${formatDateTime(alarm.returned_at)}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

export const CHANNEL: Record<Channel, string> = { PUSH: 'Obaveštenje', SMS: 'SMS', CALL: 'Poziv' };

export const MESSAGE_STATUS: Record<MessageStatus, string> = {
  SENT: 'poslato',
  RINGING: 'zvoni',
  CONFIRMED: 'pritisnuto 1',
  VOICEMAIL: 'govorna pošta',
  NO_ANSWER: 'nije se javio',
};

export const STEP: Record<StepKind, string> = {
  FIRST_PUSH: 'Obaveštenje vlasniku i dežurnom',
  PUSH_AGAIN: 'Ponovno obaveštenje vlasniku i dežurnom',
  OWNER_CALL: 'Poziv i SMS vlasniku',
  DUTY_CALL: 'Poziv dežurnom operateru',
  BACKUP_CALL: 'Poziv i SMS rezervnom kontaktu i administratoru',
  REPEAT: 'Ponovni poziv vlasniku i administratoru',
  HELP: 'Poziv dežurnom: vlasnik traži pomoć',
  OFFER_HELP: 'Pitanje vlasniku da li mu treba pomoć',
  HAND_OVER: 'Predaja dežurnom operateru ako vlasnik ne odgovori',
  OWNER_SMS: 'SMS vlasniku',
  LOST_DUTY: 'Obaveštenje i poziv dežurnom operateru',
  LOST_ADMIN: 'Obaveštenje i poziv administratoru',
  BATTERY_LOW: 'Obaveštenje vlasniku',
  BATTERY_EMPTY: 'Obaveštenje i SMS vlasniku',
};

export const DUTY_LEVEL: Record<DutyLevel, string> = { PRIMARY: 'Glavno', BACKUP: 'Rezervno' };

const day = (iso: string) => localToday(new Date(iso));

/** "28.12.2026. od 08:00 do 20:00", or both dates for a night. */
export function shiftText({ starts_at, ends_at }: Pick<ShiftOut, 'starts_at' | 'ends_at'>): string {
  if (day(starts_at) === day(ends_at)) {
    return `${formatDate(day(starts_at))} od ${formatTime(starts_at)} do ${formatTime(ends_at)}`;
  }
  return `${formatDateTime(starts_at)} – ${formatDateTime(ends_at)}`;
}

export function isOnDuty({ starts_at, ends_at }: ShiftOut, now: number): boolean {
  return Date.parse(starts_at) <= now && now < Date.parse(ends_at);
}

export function shiftForm(staff: UserOut[]): FormSection[] {
  const people: Option[] = staff.map(({ id, first_name, last_name }) => ({
    value: id,
    label: `${first_name} ${last_name}`,
  }));
  return [
    {
      title: 'Dežurstvo',
      fields: [
        { key: 'user_id', label: 'Ko dežura', kind: 'select', required: true, options: people },
        {
          key: 'level',
          label: 'Vrsta',
          kind: 'select',
          required: true,
          options: options(DUTY_LEVEL),
          hint: 'Rezervno dežurstvo važi kada nema glavnog.',
        },
        { key: 'start_date', label: 'Početak, datum', kind: 'date', required: true },
        { key: 'starts_at', label: 'Početak, vreme', kind: 'time', required: true },
        { key: 'end_date', label: 'Kraj, datum', kind: 'date', required: true },
        { key: 'ends_at', label: 'Kraj, vreme', kind: 'time', required: true },
      ],
    },
  ];
}

/** `from`: the start of a time that nobody covers. */
export function shiftValues(shift: ShiftOut | null, from: string): FormValues {
  const { starts_at, ends_at } = shift ?? { starts_at: from, ends_at: from };
  return {
    user_id: shift?.user.id ?? '',
    level: shift?.level ?? 'PRIMARY',
    start_date: localToday(new Date(starts_at)),
    starts_at: formatTime(starts_at),
    end_date: localToday(new Date(ends_at)),
    ends_at: shift ? formatTime(ends_at) : '',
  };
}

export function shiftBody(values: FormValues): ShiftIn {
  const fields: Record<string, string> = {};
  const moment = (dateKey: string, timeKey: string) => {
    const date = values[dateKey] ?? '';
    const time = parseTime(values[timeKey] ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fields[dateKey] = 'date_invalid';
    if (!time) fields[timeKey] = 'time_invalid';
    return time && !fields[dateKey] ? momentOf(date, time) : '';
  };
  const body = {
    user_id: values.user_id ?? '',
    level: values.level as DutyLevel,
    starts_at: moment('start_date', 'starts_at'),
    ends_at: moment('end_date', 'ends_at'),
  };
  if (!body.user_id) fields.user_id = 'missing';
  if (!body.level) fields.level = 'missing';
  if (Object.keys(fields).length > 0) throw new ApiError('validation_error', 422, fields);
  return body;
}
