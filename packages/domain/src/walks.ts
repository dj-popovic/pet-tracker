/** Pausing the perimeter for a walk, for the panel and the mobile app. */
import { ApiError, type PauseIn, type PauseOut, type PauseReason } from '@pet-tracker/api-client';
import { addDays, formatTime, localToday, momentOf, parseTime } from './dates';
import type { FieldSpec, FormSection, FormValues } from './forms';
import { options, PAUSE_REASON } from './labels';

const EXACT = 'EXACT';

/** The first time after `now` when the clock in Belgrade shows this. */
export function nextTime(text: string, now: number): string | null {
  const time = parseTime(text);
  if (!time) return null;
  const today = localToday(new Date(now));
  const moment = momentOf(today, time);
  return Date.parse(moment) > now ? moment : momentOf(addDays(today, 1), time);
}

function timeFields(label: string, now: number): FieldSpec[] {
  return [
    {
      key: 'duration',
      label,
      kind: 'select',
      required: true,
      options: [
        { value: '30', label: '30 min' },
        { value: '60', label: '1 h' },
        { value: '120', label: '2 h' },
        { value: EXACT, label: 'Tačno vreme' },
      ],
    },
    {
      key: 'resume_at',
      label: 'Do kada',
      kind: 'time',
      required: true,
      visible: ({ duration }) => duration === EXACT,
      hint: (value) => {
        const moment = nextTime(value, now);
        if (!moment) return 'Najviše 12 sati od početka.';
        const isToday = localToday(new Date(moment)) === localToday(new Date(now));
        return `${isToday ? 'Danas' : 'Sutra'} u ${formatTime(moment)}`;
      },
    },
  ];
}

/** `others`: how many more pets could go to the same walk. */
export function pauseForm(now: number, others = 0): FormSection[] {
  const all: FieldSpec = { key: 'all', label: 'Za sve ljubimce', kind: 'yesNo', required: true };
  return [
    {
      title: 'Pauza perimetra',
      fields: [
        {
          key: 'reason',
          label: 'Razlog',
          kind: 'select',
          required: true,
          options: options(PAUSE_REASON),
        },
        ...timeFields('Koliko dugo', now),
        ...(others > 0 ? [all] : []),
      ],
    },
  ];
}

/** The reason stays, only the end moves. */
export function extendForm(now: number): FormSection[] {
  return [{ title: 'Produženje pauze', fields: timeFields('Produži za', now) }];
}

export const PAUSE_VALUES: FormValues = {
  reason: 'WALK',
  duration: '60',
  resume_at: '',
  all: 'false',
};

/** What to send. `running`: the pause that is being extended. */
export function pauseBody(values: FormValues, now: number, running?: PauseOut | null): PauseIn {
  const reason = (running?.reason ?? values.reason) as PauseReason;
  if (values.duration === EXACT) {
    const moment = nextTime(values.resume_at ?? '', now);
    if (!moment) throw new ApiError('validation_error', 422, { resume_at: 'time_invalid' });
    return { reason, resume_at: moment };
  }
  // A walk that is over its time is extended from now.
  const from = Math.max(now, running ? Date.parse(running.until) : 0);
  const resumeAt = new Date(from + Number(values.duration) * 60_000);
  return { reason, resume_at: resumeAt.toISOString() };
}

/** Says clearly that the perimeter is as it was. */
export function walkError(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  if (error.code === 'network') return new ApiError('perimeter_not_changed');
  const code = error.fields.resume_at;
  return code && code !== 'time_invalid' ? new ApiError(code, error.status, error.fields) : error;
}

/** The server wants to hear that the user knows where the pet is. */
export function mustConfirm(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === 'resume_outside' || error.code === 'resume_unknown')
  );
}

export const RESUME_QUESTION = {
  title: 'Aktivirati perimetar?',
  text: 'Ako ljubimac nije u perimetru, za nekoliko minuta se otvara alarm.',
  confirm: 'Aktiviraj ipak',
};
