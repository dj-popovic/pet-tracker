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
  const [day, month, year, hour, minute] = instant.format(new Date(iso)).match(/\d+/g) ?? [];
  return `${day}.${month}.${year}. ${hour}:${minute}`;
}

/** The hour alone, for a moment within a known day: "18:30". */
export function formatTime(iso: string): string {
  return formatDateTime(iso).slice(-5);
}

/** Turns "18:30", "18.30", "1830" or "8" into "18:30". Returns `null` when it is not a time. */
export function parseTime(text: string): string | null {
  const parts = /^(\d{1,2})(?:[:. ]?([0-5]\d))?$/.exec(text.trim());
  if (!parts || Number(parts[1]) > 23) return null;
  return `${parts[1]?.padStart(2, '0')}:${parts[2] ?? '00'}`;
}

/** A time of a day in Belgrade as a moment: ("2026-05-31", "18:30"). */
export function momentOf(date: string, time: string): string {
  // Belgrade is one or two hours ahead of UTC.
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  const wanted = `${formatDate(date)} ${time}`;
  const two = new Date(asUtc - 2 * 3_600_000).toISOString();
  return formatDateTime(two) === wanted ? two : new Date(asUtc - 3_600_000).toISOString();
}

/** The hour, with the date when it is not today: "18:30" or "01.06.2026. 02:00". */
export function formatUntil(iso: string, now: number): string {
  const isToday = localToday(new Date(iso)) === localToday(new Date(now));
  return isToday ? formatTime(iso) : formatDateTime(iso);
}

/** How long ago, for a place on the map: "pre 5 minuta". The exact time is always next to it. */
export function formatAgo(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'upravo sada';
  if (minutes < 60) return `pre ${plural(minutes, 'minut', 'minuta', 'minuta')}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `pre ${plural(hours, 'sat', 'sata', 'sati')}`;
  return `pre ${plural(Math.floor(hours / 24), 'dan', 'dana', 'dana')}`;
}

/** The start and the end of a day in Belgrade, as moments. Some days have 23 or 25 hours. */
export function dayBounds(date: string): { from: string; to: string } {
  return { from: momentOf(date, '00:00'), to: momentOf(addDays(date, 1), '00:00') };
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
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

/** "12 min", "3 h 5 min". For how long an alarm is open. */
export function formatDuration(from: string, to: number): string {
  const minutes = Math.max(0, Math.floor((to - Date.parse(from)) / 60_000));
  if (minutes < 1) return 'manje od minuta';
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min`;
  if (hours >= 48) return plural(Math.floor(hours / 24), 'dan', 'dana', 'dana');
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}

export function formatMeters(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1).replace('.', ',').replace(',0', '')} km`;
  return `${String(Math.round(meters * 10) / 10).replace('.', ',')} m`;
}
