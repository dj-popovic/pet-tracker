import type { PetOut, VetServiceOut } from '@pet-tracker/api-client';
import { daysBetween, formatDate, localToday, plural } from './dates';
import { VET_SERVICE } from './labels';

const NOTICE_DAYS = 30;

export type Reminder = { id: string; text: string; dueOn: string; overdue: boolean };

/** What is due within a month or already late, the most urgent first. */
export function reminders(
  pet: Pick<PetOut, 'rabies_valid_until'>,
  services: VetServiceOut[],
  today = localToday(),
): Reminder[] {
  const due: { id: string; label: string; dueOn: string }[] = [];
  if (pet.rabies_valid_until) {
    due.push({ id: 'rabies', label: 'Vakcina protiv besnila', dueOn: pet.rabies_valid_until });
  }
  // A newer service of the same type replaces the older one's date.
  const latest = new Map<string, VetServiceOut>();
  for (const service of services) {
    const known = latest.get(service.type);
    if (!known || service.performed_at > known.performed_at) latest.set(service.type, service);
  }
  for (const { id, type, next_due_at } of latest.values()) {
    if (next_due_at) due.push({ id, label: VET_SERVICE[type], dueOn: next_due_at });
  }
  return due
    .map(({ id, label, dueOn }) => ({ id, label, dueOn, days: daysBetween(today, dueOn) }))
    .filter(({ days }) => days <= NOTICE_DAYS)
    .toSorted((a, b) => a.days - b.days)
    .map(({ id, label, dueOn, days }) => ({
      id,
      dueOn,
      overdue: days < 0,
      text: `${label}: ${when(days)} (${formatDate(dueOn)})`,
    }));
}

function when(days: number): string {
  if (days === 0) return 'danas';
  if (days === 1) return 'sutra';
  const count = plural(Math.abs(days), 'dan', 'dana', 'dana');
  return days < 0 ? `kasni ${count}` : `za ${count}`;
}
