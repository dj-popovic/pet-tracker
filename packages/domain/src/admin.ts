/** Texts and forms of the admin's pages: settings, the audit log and requests about personal data. */
import type {
  AlarmResolution,
  AuditAction,
  AuditOut,
  DataRequestKind,
  DataRequestStatus,
  LostKind,
  PauseReason,
  SettingName,
  SettingOut,
} from '@pet-tracker/api-client';
import { formatDateTime } from './dates';
import {
  CLINIC_FORM,
  COLLAR_FORM,
  CONTACT_FORM,
  CONTRACT_FORM,
  NEW_DEVICE_FORM,
  PET_FORM,
  STAFF_FORM,
  VET_SERVICE_FORM,
  type FieldSpec,
  type FormSection,
} from './forms';
import { ALARM_RESOLUTION, LOST_KIND, PAUSE_REASON, ROLE } from './labels';

// --- settings --------------------------------------------------------------

type SettingText = { label: string; hint?: string };

const SETTING: Record<SettingName, SettingText> = {
  'perimeter.buffer_m': {
    label: 'Tolerancija oko perimetra (m)',
    hint: 'Predlaže se pri crtanju novog perimetra. Nacrtani zadržavaju svoju.',
  },
  'perimeter.unknown_accuracy_m': {
    label: 'Tačnost kada je ogrlica ne javi (m)',
  },
  'perimeter.max_accuracy_m': {
    label: 'Najveća greška koja se uvažava (m)',
    hint: 'Lošija tačnost od ove ne može da sakrije izlazak.',
  },
  'perimeter.suspect_minutes': {
    label: 'Rok za proveru izlaska (min)',
    hint: 'Posle toga se otvara alarm i bez druge potvrde.',
  },
  'perimeter.close_after_minutes': {
    label: 'Alarm se zatvara posle povratka za (min)',
  },
  'perimeter.fast_interval_s': {
    label: 'Slanje lokacije dok je ljubimac napolju (s)',
    hint: 'Samo za ogrlice koje primaju tu komandu. Češće slanje brže prazni bateriju.',
  },
  'perimeter.overdue_minutes': {
    label: 'Čekanje na odgovor posle šetnje (min)',
    hint: 'Toliko posle isteka pauze otvara se alarm „Šetnja traje predugo“.',
  },
  'escalation.push_again_minutes': { label: 'Drugo obaveštenje vlasniku (min)' },
  'escalation.owner_call_minutes': { label: 'Poziv i SMS vlasniku (min)' },
  'escalation.duty_call_minutes': { label: 'Poziv dežurnom operateru (min)' },
  'escalation.backup_call_minutes': { label: 'Poziv rezervnom kontaktu i adminu (min)' },
  'escalation.repeat_from_minutes': { label: 'Početak ponavljanja poziva (min)' },
  'escalation.repeat_every_minutes': { label: 'Razmak između ponovljenih poziva (min)' },
  'escalation.repeat_for_minutes': { label: 'Koliko dugo se pozivi ponavljaju (min)' },
  'escalation.ring_seconds': { label: 'Koliko dugo zvoni jedan poziv (s)' },
  'escalation.help_after_minutes': {
    label: 'Pitanje „Da li vam treba pomoć“ (min)',
    hint: 'Od trenutka kada je alarm preuzet, ako je ljubimac još napolju.',
  },
  'escalation.help_answer_minutes': {
    label: 'Čekanje na taj odgovor (min)',
    hint: 'Posle toga alarm ide dežurnom operateru.',
  },
  'escalation.offline_sms_minutes': {
    label: 'SMS za ogrlicu bez veze (min)',
    hint: 'Od otvaranja alarma, ako ga niko nije preuzeo.',
  },
  'escalation.lost_admin_minutes': {
    label: 'Poziv adminu kod nestanka (min)',
    hint: 'Od prijave nestanka, ako operater do tada nije preuzeo alarm.',
  },
  'retention.position_days': { label: 'Lokacije (dana)' },
  'retention.linked_position_days': {
    label: 'Lokacije vezane za alarm ili nestanak (dana)',
    hint: 'Kretanje oko alarma i tokom potrage.',
  },
  'app.min_version': {
    label: 'Najstarija dozvoljena verzija',
    hint: 'Starija aplikacija traži ažuriranje i ne prikazuje ništa drugo. 0.0.0 znači bez ograničenja.',
  },
};

const SETTING_SECTIONS: { title: string; prefix: string; note?: string }[] = [
  { title: 'Perimetar', prefix: 'perimeter.' },
  {
    title: 'Obaveštavanje o alarmu',
    prefix: 'escalation.',
    note: 'Vremena se računaju od otvaranja alarma, osim gde piše drugačije. Alarmi koji su već otvoreni zadržavaju svoj raspored.',
  },
  {
    title: 'Čuvanje podataka',
    prefix: 'retention.',
    note: 'Starije se briše jednom dnevno i ne može da se vrati.',
  },
  { title: 'Mobilna aplikacija', prefix: 'app.' },
];

const number = (value: number) => String(value).replace('.', ',');

function limits({ minimum, maximum, default: usual }: SettingOut): string {
  const range =
    maximum === null
      ? ''
      : minimum === null
        ? `Najviše ${number(maximum)}. `
        : `Od ${number(minimum)} do ${number(maximum)}. `;
  return `${range}Podrazumevano ${typeof usual === 'number' ? number(usual) : usual}.`;
}

/** The form lists what the server offers, with the limits that it checks. */
export function settingsForm(settings: SettingOut[]): FormSection[] {
  return SETTING_SECTIONS.map(({ title, prefix, note }) => ({
    title,
    note,
    fields: settings
      .filter(({ name }) => name.startsWith(prefix))
      .map((setting): FieldSpec => {
        const { label, hint } = SETTING[setting.name];
        return {
          key: setting.name,
          label,
          hint: [hint, limits(setting)].filter(Boolean).join(' '),
          // Not marked as required: here every field is.
          kind: typeof setting.default === 'number' ? 'number' : 'text',
        };
      }),
  }));
}

export function settingsRecord(settings: SettingOut[]): Record<string, unknown> {
  return Object.fromEntries(settings.map(({ name, value }) => [name, value]));
}

// --- audit log -------------------------------------------------------------

export const AUDIT_ACTION: Record<AuditAction, string> = {
  'auth.login': 'Prijava',
  'auth.login_failed': 'Neuspešna prijava',
  'auth.logout': 'Odjava',
  'auth.password_refused': 'Pogrešna lozinka pri potvrdi',
  'auth.password_reset': 'Postavljena nova lozinka',
  'auth.password_reset_requested': 'Zatražen kod za novu lozinku',
  'auth.refresh_token_reused': 'Prijava poništena: sumnja na kopiju',
  'auth.totp_enabled': 'Uključena dvostruka prijava',
  'auth.totp_failed': 'Pogrešan kod dvostruke prijave',
  'user.created': 'Dodat zaposleni',
  'user.updated': 'Izmenjen korisnik',
  'user.totp_removed': 'Poništena dvostruka prijava',
  'invitation.sent': 'Poslata pozivnica',
  'invitation.accepted': 'Prihvaćena pozivnica i uslovi',
  'owner.created': 'Dodat vlasnik',
  'owner.updated': 'Izmenjen vlasnik',
  'pet.created': 'Dodat ljubimac',
  'pet.updated': 'Izmenjen ljubimac',
  'photo.added': 'Dodata slika',
  'photo.deleted': 'Obrisana slika',
  'vet_service.created': 'Upisana usluga veterinara',
  'vet_service.updated': 'Izmenjena usluga veterinara',
  'vet_service.deleted': 'Obrisana usluga veterinara',
  'clinic.created': 'Dodata stanica',
  'clinic.updated': 'Izmenjena stanica',
  'clinic.deleted': 'Obrisana stanica',
  'task.completed': 'Završen zadatak',
  'history.viewed': 'Pregledana istorija kretanja',
  'perimeter.changed': 'Izmenjen perimetar',
  'perimeter.paused': 'Pauziran perimetar',
  'perimeter.pause_changed': 'Izmenjena pauza',
  'perimeter.resumed': 'Aktiviran perimetar',
  'alarm.acknowledged': 'Preuzet alarm',
  'alarm.help_needed': 'Zatražena pomoć',
  'alarm.with_owner': 'Ljubimac je sa vlasnikom',
  'alarm.resolved': 'Zatvoren alarm',
  'lost.reported': 'Prijavljen nestanak',
  'lost.closed': 'Zatvorena prijava nestanka',
  'lost.exported': 'Napravljen izveštaj o nestanku',
  'device.created': 'Dodat uređaj',
  'device.updated': 'Izmenjen uređaj',
  'device.deleted': 'Obrisan uređaj',
  'device.assigned': 'Zadužen uređaj',
  'device.returned': 'Vraćen uređaj',
  'collar.created': 'Dodata ogrlica',
  'collar.updated': 'Izmenjena ogrlica',
  'collar.deleted': 'Obrisana ogrlica',
  'contract.created': 'Dodat ugovor',
  'contract.updated': 'Izmenjen ugovor',
  'shift.created': 'Dodato dežurstvo',
  'shift.updated': 'Izmenjeno dežurstvo',
  'shift.deleted': 'Obrisano dežurstvo',
  'settings.updated': 'Izmenjena podešavanja',
  'data.export_requested': 'Zatražen izvoz podataka',
  'data.deletion_requested': 'Zatraženo brisanje podataka',
  'data.exported': 'Preuzeti podaci vlasnika',
  'data.request_closed': 'Zatvoren zahtev vlasnika',
  'data.erased': 'Obrisani podaci vlasnika',
};

type Group<T> = T extends `${infer Name}.${string}` ? Name : never;

/** For the filter. `groups` are the parts of the actions before the dot. */
export const AUDIT_FILTERS: { value: string; label: string; groups: Group<AuditAction>[] }[] = [
  { value: 'prijave', label: 'Prijave i nalozi', groups: ['auth', 'user', 'invitation'] },
  { value: 'kretanje', label: 'Pregled kretanja', groups: ['history', 'lost'] },
  { value: 'alarmi', label: 'Perimetar i alarmi', groups: ['perimeter', 'alarm'] },
  {
    value: 'evidencija',
    label: 'Vlasnici i ljubimci',
    groups: ['owner', 'pet', 'photo', 'vet_service', 'clinic', 'task'],
  },
  { value: 'oprema', label: 'Oprema i ugovori', groups: ['device', 'collar', 'contract'] },
  {
    value: 'sistem',
    label: 'Podešavanja, dežurstva i lični podaci',
    groups: ['settings', 'shift', 'data'],
  },
];

const FIELD_LABEL: Record<string, string> = {
  ...Object.fromEntries(
    [
      PET_FORM,
      CONTACT_FORM,
      STAFF_FORM,
      CLINIC_FORM,
      NEW_DEVICE_FORM,
      COLLAR_FORM,
      CONTRACT_FORM,
      VET_SERVICE_FORM,
    ].flatMap((form) =>
      form.flatMap(({ fields }) => fields.map(({ key, label }) => [key, label] as const)),
    ),
  ),
  is_active: 'Aktivan',
  birth_date_is_approximate: 'Približna starost',
  residence_location: 'Boravak na mapi',
  status: 'Stanje',
  description: 'Opis',
  notes: 'Napomena',
};

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

type Change = { name: SettingName; from: number | string; to: number | string };

/** What else is known about an entry, in words. Ids and unknown keys are left out. */
export function auditDetails({ action, details }: AuditOut): string {
  const parts: string[] = [];
  const text = (key: string) => (typeof details[key] === 'string' ? details[key] : null);
  if (Array.isArray(details.fields)) {
    const names = (details.fields as string[]).map((key) => lower(FIELD_LABEL[key] ?? key));
    parts.push(`Izmenjeno: ${names.join(', ')}`);
  }
  if (Array.isArray(details.changes)) {
    const say = (value: number | string) => (typeof value === 'number' ? number(value) : value);
    for (const { name, from, to } of details.changes as Change[]) {
      parts.push(`${SETTING[name]?.label ?? name}: ${say(from)} → ${say(to)}`);
    }
  }
  const from = text('from') ?? text('starts_at');
  const to = text('to') ?? text('ends_at');
  if (from && to) parts.push(`${formatDateTime(from)} – ${formatDateTime(to)}`);
  const reason = text('reason');
  if (reason) parts.push(PAUSE_REASON[reason as PauseReason] ?? reason);
  const until = text('resume_at');
  if (until) parts.push(`do ${formatDateTime(until)}`);
  const resolution = text('resolution');
  if (resolution) parts.push(ALARM_RESOLUTION[resolution as AlarmResolution] ?? resolution);
  const kind = text('kind');
  if (kind) {
    parts.push(
      action === 'data.request_closed'
        ? DATA_REQUEST_KIND[kind as DataRequestKind]
        : LOST_KIND[kind as LostKind],
    );
  }
  const role = text('role');
  if (role) parts.push(ROLE[role as keyof typeof ROLE]);
  const client = text('client');
  if (client) parts.push(client === 'PANEL' ? 'Panel' : 'Mobilna aplikacija');
  return parts.filter(Boolean).join('; ');
}

// --- personal data ---------------------------------------------------------

export const DATA_REQUEST_KIND: Record<DataRequestKind, string> = {
  EXPORT: 'Izvoz podataka',
  DELETION: 'Brisanje podataka',
};

export const DATA_REQUEST_STATUS: Record<DataRequestStatus, string> = {
  OPEN: 'Čeka',
  DONE: 'Završen',
  CANCELLED: 'Otkazan',
};

/** The law gives one month for an answer. */
export const DATA_REQUEST_DAYS = 30;

// --- the version of the mobile app -----------------------------------------

/** "0.10.0" is newer than "0.9.1". What cannot be read does not block anybody. */
export function isOlderVersion(version: string, minimum: string): boolean {
  const [a, b] = [version, minimum].map((text) => text.split('.').map(Number));
  for (let i = 0; i < 3; i += 1) {
    const difference = (a?.[i] ?? 0) - (b?.[i] ?? 0);
    if (Number.isNaN(difference)) return false;
    if (difference !== 0) return difference < 0;
  }
  return false;
}
