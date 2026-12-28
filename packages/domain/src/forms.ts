/**
 * The forms of the panel and the mobile app, described once. Each app draws them with its own
 * components. While editing, every value is a string: "" is empty, "true"/"false" are yes and no,
 * dates are ISO.
 */
import type { PetOut, Point } from '@pet-tracker/api-client';
import { formatAge, formatDate, localToday, monthsBetween } from './dates';
import {
  COLLAR_TYPE,
  CONTRACT_STATUS,
  EQUIPMENT_STATUS,
  options,
  RESIDENCE,
  SEX,
  SPECIES,
  VET_SERVICE,
  yesNo,
  type Option,
} from './labels';

export type FieldKind =
  | 'text'
  | 'multiline'
  | 'email'
  | 'phone'
  | 'number'
  | 'date'
  /** The time of a day, as typed. */
  | 'time'
  | 'select'
  /** A question that must be answered. */
  | 'yesNo'
  /** Yes, no or unknown. */
  | 'maybe'
  /** The choices are loaded from the server. */
  | 'clinic'
  /** A point on the map, as "45.2571,19.8479". Only the panel has it. */
  | 'place';

export type FormValues = Record<string, string>;

export type FieldSpec = {
  key: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  /** It may depend on what is typed. */
  hint?: string | ((value: string) => string | undefined);
  options?: Option[];
  /** A hidden field is saved as empty. */
  visible?: (values: FormValues) => boolean;
  /** Advice that does not stop saving. */
  warning?: (value: string) => string | undefined;
};

export function hintOf({ hint }: FieldSpec, value: string): string | undefined {
  return typeof hint === 'function' ? hint(value) : hint;
}

export type FormSection = {
  title: string;
  /** Shown under the title. */
  note?: string;
  fields: FieldSpec[];
};

const isChipped = (values: FormValues) => values.is_microchipped === 'true';

export const PET_FORM: FormSection[] = [
  {
    title: 'Osnovno',
    fields: [
      { key: 'name', label: 'Ime', kind: 'text', required: true },
      { key: 'species', label: 'Vrsta', kind: 'select', required: true, options: options(SPECIES) },
      { key: 'breed', label: 'Rasa', kind: 'text' },
      { key: 'sex', label: 'Pol', kind: 'select', options: options(SEX) },
      { key: 'birth_date', label: 'Datum rođenja', kind: 'date' },
      {
        key: 'approximate_age',
        label: 'Približna starost u godinama',
        hint: 'Samo ako datum rođenja nije poznat. Na primer 0,5 ili 3.',
        kind: 'number',
        visible: (values) => !values.birth_date,
      },
      { key: 'is_neutered', label: 'Sterilisan', kind: 'maybe' },
    ],
  },
  {
    title: 'Izgled',
    fields: [
      { key: 'weight_kg', label: 'Težina (kg)', kind: 'number', required: true },
      { key: 'neck_cm', label: 'Obim vrata (cm)', kind: 'number' },
      { key: 'color', label: 'Boja', kind: 'text', required: true },
      {
        key: 'distinctive_marks',
        label: 'Posebna obeležja',
        hint: 'Po čemu bi ga neko prepoznao na ulici.',
        kind: 'multiline',
      },
    ],
  },
  {
    title: 'Identifikacija',
    fields: [
      { key: 'is_microchipped', label: 'Ima mikročip', kind: 'yesNo', required: true },
      {
        key: 'microchip_number',
        label: 'Broj mikročipa',
        hint: '15 cifara.',
        kind: 'text',
        required: true,
        visible: isChipped,
        warning: microchipWarning,
      },
      { key: 'microchipped_at', label: 'Datum čipovanja', kind: 'date', visible: isChipped },
      { key: 'passport_number', label: 'Broj pasoša', kind: 'text' },
    ],
  },
  {
    title: 'Boravak',
    fields: [
      {
        key: 'residence_address',
        label: 'Adresa na kojoj boravi',
        hint: 'Promena adrese ne pomera perimetar. Operater dobija zadatak da ga proveri.',
        kind: 'text',
        required: true,
      },
      {
        key: 'residence_type',
        label: 'Vrsta prostora',
        kind: 'select',
        options: options(RESIDENCE),
      },
    ],
  },
  {
    title: 'Zdravlje',
    fields: [
      { key: 'allergies', label: 'Alergije', kind: 'multiline' },
      { key: 'chronic_conditions', label: 'Hronične bolesti', kind: 'multiline' },
      { key: 'medications', label: 'Lekovi', kind: 'multiline' },
      { key: 'rabies_vaccinated_at', label: 'Vakcinisan protiv besnila', kind: 'date' },
      { key: 'rabies_valid_until', label: 'Vakcina važi do', kind: 'date' },
      { key: 'vet_clinic_id', label: 'Veterinarska stanica', kind: 'clinic' },
    ],
  },
  {
    title: 'Ponašanje',
    fields: [
      { key: 'temperament', label: 'Narav', kind: 'multiline' },
      { key: 'is_aggressive', label: 'Može da ujede', kind: 'maybe' },
      { key: 'approaches_strangers', label: 'Prilazi nepoznatim ljudima', kind: 'maybe' },
      {
        key: 'recall_notes',
        label: 'Kako ga pozvati',
        hint: 'Na šta se odaziva, omiljena poslastica.',
        kind: 'multiline',
      },
    ],
  },
  { title: 'Ostalo', fields: [{ key: 'notes', label: 'Napomena', kind: 'multiline' }] },
];

const EMAIL: FieldSpec = { key: 'email', label: 'Email', kind: 'email', required: true };
const PERSON: FieldSpec[] = [
  { key: 'first_name', label: 'Ime', kind: 'text', required: true },
  { key: 'last_name', label: 'Prezime', kind: 'text', required: true },
  {
    key: 'phone',
    label: 'Telefon',
    hint: 'Na ovaj broj sistem zove kada se digne alarm.',
    kind: 'phone',
    required: true,
  },
];

/** What owners edit themselves. */
export const CONTACT_FORM: FormSection[] = [
  { title: 'Kontakt', fields: PERSON },
  {
    title: 'Adresa',
    fields: [
      {
        key: 'address',
        label: 'Ulica i broj',
        hint: 'Promena adrese ne pomera perimetar. Operater dobija zadatak da ga proveri.',
        kind: 'text',
        required: true,
      },
      { key: 'city', label: 'Mesto', kind: 'text', required: true },
      { key: 'postal_code', label: 'Poštanski broj', kind: 'text' },
    ],
  },
  {
    title: 'Rezervni kontakt',
    fields: [
      {
        key: 'backup_contact_name',
        label: 'Ime i prezime rezervnog kontakta',
        hint: 'Osoba koju zovemo ako se vlasnik ne javi na alarm.',
        kind: 'text',
      },
      { key: 'backup_contact_phone', label: 'Telefon rezervnog kontakta', kind: 'phone' },
    ],
  },
];

export const OWNER_FORM: FormSection[] = [
  {
    title: 'Kontakt',
    fields: [...PERSON, { ...EMAIL, hint: 'Vlasnik se prijavljuje ovim emailom.' }],
  },
  ...CONTACT_FORM.slice(1),
  {
    title: 'Interna napomena',
    fields: [{ key: 'notes', label: 'Napomena', hint: 'Vlasnik je ne vidi.', kind: 'multiline' }],
  },
];

export const STAFF_FORM: FormSection[] = [
  {
    title: 'Korisnik',
    fields: [
      ...PERSON,
      EMAIL,
      {
        key: 'role',
        label: 'Uloga',
        kind: 'select',
        required: true,
        options: options({ OPERATOR: 'Operater', ADMIN: 'Administrator' }),
      },
    ],
  },
];

export const CLINIC_FORM: FormSection[] = [
  {
    title: 'Veterinarska stanica',
    fields: [
      { key: 'name', label: 'Naziv', kind: 'text', required: true },
      { key: 'address', label: 'Ulica i broj', kind: 'text' },
      { key: 'city', label: 'Mesto', kind: 'text' },
      { key: 'phone', label: 'Telefon', kind: 'phone' },
      { key: 'emergency_phone', label: 'Telefon za hitne slučajeve', kind: 'phone' },
      { key: 'email', label: 'Email', kind: 'email' },
    ],
  },
  {
    title: 'Mesto na mapi',
    fields: [{ key: 'location', label: 'Mesto stanice', kind: 'place' }],
  },
];

const DEVICE_FIELDS: FieldSpec[] = [
  { key: 'model', label: 'Model', kind: 'text', required: true },
  {
    key: 'tracker_id',
    label: 'Broj koji ogrlica šalje',
    hint: 'Samo ako se razlikuje od IMEI broja. Neke ogrlice šalju kraći.',
    kind: 'text',
  },
  { key: 'firmware', label: 'Verzija softvera', kind: 'text' },
  {
    key: 'report_interval_s',
    label: 'Šalje lokaciju na svakih (sekundi)',
    hint: 'Od ovoga zavisi kada se lokacija smatra starom. Prazno znači 60.',
    kind: 'number',
  },
  {
    key: 'supports_interval_command',
    label: 'Prima komandu za novu lokaciju',
    hint: 'Od ovoga zavisi dugme „Osveži lokaciju“.',
    kind: 'yesNo',
    required: true,
  },
  {
    key: 'supports_tamper_alarm',
    label: 'Javlja kada se ogrlica skine',
    kind: 'yesNo',
    required: true,
  },
];

const SIM_SECTION: FormSection = {
  title: 'SIM kartica',
  fields: [
    { key: 'sim_phone', label: 'Broj telefona kartice', kind: 'phone' },
    { key: 'sim_operator', label: 'Mreža', kind: 'text' },
    { key: 'sim_iccid', label: 'ICCID', hint: 'Broj odštampan na kartici.', kind: 'text' },
  ],
};

export const NEW_DEVICE_FORM: FormSection[] = [
  {
    title: 'Uređaj',
    fields: [
      {
        key: 'imei',
        label: 'IMEI',
        hint: '15 cifara, piše na uređaju. Kasnije ne može da se menja.',
        kind: 'text',
        required: true,
      },
      ...DEVICE_FIELDS,
    ],
  },
  SIM_SECTION,
];

export const DEVICE_FORM: FormSection[] = [{ title: 'Uređaj', fields: DEVICE_FIELDS }, SIM_SECTION];

export const COLLAR_FORM: FormSection[] = [
  {
    title: 'Ogrlica',
    fields: [
      { key: 'inventory_code', label: 'Inventarski broj', kind: 'text', required: true },
      {
        key: 'type',
        label: 'Vrsta',
        kind: 'select',
        required: true,
        options: options(COLLAR_TYPE),
      },
      { key: 'size', label: 'Veličina', kind: 'text' },
      {
        key: 'total_weight_g',
        label: 'Težina sa uređajem (g)',
        hint: 'Za mačke je važno da bude što lakša.',
        kind: 'number',
      },
    ],
  },
];

/** ASSIGNED comes only from handing the equipment out. */
export const FREE_STATUSES = options(EQUIPMENT_STATUS).filter(({ value }) => value !== 'ASSIGNED');

export const EQUIPMENT_STATUS_SECTION: FormSection = {
  title: 'Stanje',
  fields: [
    { key: 'status', label: 'Stanje', kind: 'select', required: true, options: FREE_STATUSES },
  ],
};

export const RETURN_FORM: FormSection[] = [
  {
    title: 'Povraćaj',
    fields: [
      {
        key: 'status',
        label: 'Gde ide oprema',
        kind: 'select',
        required: true,
        options: FREE_STATUSES,
      },
      { key: 'condition_in', label: 'Stanje pri povraćaju', kind: 'multiline' },
    ],
  },
];

export const CONTRACT_FORM: FormSection[] = [
  {
    title: 'Ugovor',
    fields: [
      { key: 'starts_on', label: 'Počinje', kind: 'date', required: true },
      { key: 'ends_on', label: 'Ističe', kind: 'date', hint: 'Prazno znači bez roka.' },
      {
        key: 'status',
        label: 'Status',
        kind: 'select',
        required: true,
        options: options(CONTRACT_STATUS),
      },
    ],
  },
];

/** Where the pet lives, on the map. The staff set it, because the perimeter depends on it. */
export const RESIDENCE_PLACE_SECTION: FormSection = {
  title: 'Boravak na mapi',
  fields: [{ key: 'residence_location', label: 'Mesto boravka', kind: 'place' }],
};

export const VET_SERVICE_FORM: FormSection[] = [
  {
    title: 'Usluga',
    fields: [
      {
        key: 'type',
        label: 'Vrsta usluge',
        kind: 'select',
        required: true,
        options: options(VET_SERVICE),
      },
      { key: 'performed_at', label: 'Datum', kind: 'date', required: true },
      {
        key: 'next_due_at',
        label: 'Sledeći put',
        hint: 'Podsećamo mesec dana ranije.',
        kind: 'date',
      },
      { key: 'vet_clinic_id', label: 'Veterinarska stanica', kind: 'clinic' },
      { key: 'description', label: 'Opis', kind: 'multiline' },
    ],
  },
];

export function microchipWarning(value: string): string | undefined {
  return /^\d{15}$/.test(value) && !value.startsWith('688')
    ? 'Srpski čipovi počinju sa 688. Ako je životinja uvezena, broj je u redu.'
    : undefined;
}

export function visibleFields(form: FormSection[], values: FormValues): FieldSpec[] {
  return form.flatMap(({ fields }) => fields.filter((f) => f.visible?.(values) ?? true));
}

function asString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return isPoint(value) ? `${value.lat}, ${value.lon}` : String(value);
}

function isPoint(value: unknown): value is Point {
  return typeof value === 'object' && value !== null && 'lat' in value && 'lon' in value;
}

export function parsePoint(text: string): Point | null {
  const parts = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  return parts && { lat: Number(parts[1]), lon: Number(parts[2]) };
}

/** Stored data as form values. Numbers get a decimal comma. */
export function toValues(form: FormSection[], record: object | null): FormValues {
  const source = (record ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    form.flatMap(({ fields }) =>
      fields.map(({ key, kind }) => {
        const text = asString(source[key]);
        return [key, kind === 'number' ? text.replace('.', ',') : text];
      }),
    ),
  );
}

function parse(kind: FieldKind, text: string): unknown {
  const value = text.trim();
  if (value === '') return null;
  // The server refuses what is not a place and names the field.
  if (kind === 'place') return parsePoint(value) ?? value;
  if (kind === 'yesNo' || kind === 'maybe') return value === 'true';
  if (kind === 'number') {
    const number = Number(value.replace(',', '.'));
    // The server refuses the text and names the field.
    return Number.isNaN(number) ? value : number;
  }
  return value;
}

/** Everything that was entered, for creating a record. */
export function toBody(form: FormSection[], values: FormValues): Record<string, unknown> {
  const shown = new Set(visibleFields(form, values).map(({ key }) => key));
  return Object.fromEntries(
    form.flatMap(({ fields }) =>
      fields.map(({ key, kind }) => [key, shown.has(key) ? parse(kind, values[key] ?? '') : null]),
    ),
  );
}

/** Only what was changed, so that two people editing the same record do not undo each other. */
export function toPatch(
  form: FormSection[],
  before: FormValues,
  after: FormValues,
): Record<string, unknown> {
  const old = toBody(form, before);
  return Object.fromEntries(
    Object.entries(toBody(form, after)).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(old[key]),
    ),
  );
}

/** Like `toValues`, but an approximate date is shown as an age. */
export function petValues(pet: PetOut | null, today = localToday()): FormValues {
  const values = toValues(PET_FORM, pet && { ...pet, vet_clinic_id: pet.vet_clinic?.id });
  if (pet?.birth_date && pet.birth_date_is_approximate) {
    const years = Math.round((monthsBetween(pet.birth_date, today) / 12) * 10) / 10;
    values.approximate_age = String(years).replace('.', ',');
    values.birth_date = '';
  }
  return values;
}

/** `approximate_age` is in years here and in months on the server. */
export function petBody(body: Record<string, unknown>): Record<string, unknown> {
  const { approximate_age: age, ...rest } = body;
  if (age === undefined) return rest;
  if (age === null) {
    // Cleared, and no date was entered in its place.
    return 'birth_date' in rest ? rest : { ...rest, birth_date: null };
  }
  const months = typeof age === 'number' ? Math.round(age * 12) : age;
  // A date that was just cleared must not travel together with the age.
  const { birth_date: _, ...others } = rest;
  return { ...others, approximate_age_months: months };
}

export type Description = { title: string; rows: { label: string; value: string }[] };

/** The same data for reading. What was not entered is left out. */
export function describePet(pet: PetOut): Description[] {
  const record = pet as unknown as Record<string, unknown>;
  return PET_FORM.map(({ title, fields }) => ({
    title,
    rows: fields.flatMap((field) => {
      if (field.key === 'birth_date') {
        if (!pet.birth_date) return [];
        const date = pet.birth_date_is_approximate ? '' : ` (${formatDate(pet.birth_date)})`;
        return [{ label: 'Starost', value: formatAge(pet) + date }];
      }
      if (field.key === 'vet_clinic_id') {
        return pet.vet_clinic ? [{ label: field.label, value: pet.vet_clinic.name }] : [];
      }
      const value = record[field.key];
      if (value === null || value === undefined) return [];
      return [{ label: field.label, value: displayValue(field, value) }];
    }),
  })).filter(({ rows }) => rows.length > 0);
}

function displayValue({ kind, options: choices }: FieldSpec, value: unknown): string {
  if (typeof value === 'boolean') return yesNo(value);
  const text = asString(value);
  if (kind === 'number') return text.replace('.', ',');
  if (kind === 'date') return formatDate(text);
  return choices?.find((choice) => choice.value === text)?.label ?? text;
}
