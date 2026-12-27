/** Calendar dates travel as "2026-05-31" and are shown as "31.05.2026." */
export function formatDate(iso: string | null | undefined): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return parts ? `${parts[3]}.${parts[2]}.${parts[1]}.` : '–';
}

/** Turns "31.5.2026" or "31052026" into "2026-05-31". Returns `null` when it is not a real date. */
export function parseDate(text: string): string | null {
  const parts =
    /^(\d{1,2})[./ -]+(\d{1,2})[./ -]+(\d{4})\.?$/.exec(text.trim()) ??
    /^(\d{2})(\d{2})(\d{4})$/.exec(text.trim());
  if (!parts) return null;
  const iso = `${parts[3]}-${parts[2]?.padStart(2, '0')}-${parts[1]?.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  // JavaScript turns 31.02. into 03.03.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

const instant = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Belgrade',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** A moment, in Belgrade time whatever the computer is set to: "31.05.2026. 18:30". */
export function formatDateTime(iso: string): string {
  const parts = Object.fromEntries(
    instant.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]),
  );
  return `${parts.day}.${parts.month}.${parts.year}. ${parts.hour}:${parts.minute}`;
}

/** Today's date in Belgrade. */
export function localToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(now);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export function monthsBetween(from: string, to: string): number {
  const [y1 = 0, m1 = 0, d1 = 0] = from.split('-').map(Number);
  const [y2 = 0, m2 = 0, d2 = 0] = to.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}

/** Serbian plural: 1 dan, 2 dana, 5 dana; 1 mesec, 2 meseca, 5 meseci. */
export function plural(count: number, one: string, few: string, many: string): string {
  const last = count % 10;
  const teen = Math.floor((count % 100) / 10) === 1;
  if (last === 1 && !teen) return `${count} ${one}`;
  if (last >= 2 && last <= 4 && !teen) return `${count} ${few}`;
  return `${count} ${many}`;
}

export function formatAge(
  pet: { birth_date: string | null; birth_date_is_approximate: boolean },
  today = localToday(),
): string {
  if (!pet.birth_date) return '–';
  const months = Math.max(0, monthsBetween(pet.birth_date, today));
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const text = [
    years > 0 && plural(years, 'godina', 'godine', 'godina'),
    // For an old animal the months say nothing.
    (years === 0 || (rest > 0 && years < 3)) && plural(rest, 'mesec', 'meseca', 'meseci'),
  ]
    .filter(Boolean)
    .join(' i ');
  return pet.birth_date_is_approximate ? `oko ${text}` : text;
}
