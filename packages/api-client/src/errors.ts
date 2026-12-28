import type { ErrorResponse } from './generated';

/** `network` and `unknown` are ours; every other code comes from the server. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number | undefined;
  readonly fields: Record<string, string>;

  constructor(code: string, status?: number, fields: Record<string, string> = {}) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}

type Result<T> = { data?: T; error?: unknown; response?: Response };

function isErrorResponse(value: unknown): value is ErrorResponse {
  return typeof value === 'object' && value !== null && 'code' in value;
}

/** Return the data of a client call, or throw an `ApiError`. */
export async function unwrap<T>(call: Promise<Result<T>>): Promise<T> {
  let result: Result<T>;
  try {
    result = await call;
  } catch {
    throw new ApiError('network');
  }
  const { data, error, response } = result;
  if (!response) throw new ApiError('network');
  if (response.ok) return data as T;
  if (isErrorResponse(error)) {
    throw new ApiError(error.code, response.status, error.fields ?? {});
  }
  throw new ApiError('unknown', response.status);
}

const MESSAGES: Record<string, string> = {
  network: 'Nema veze sa serverom. Proverite internet i pokušajte ponovo.',
  invalid_credentials: 'Pogrešan email ili lozinka.',
  too_many_attempts: 'Previše pokušaja. Sačekajte nekoliko minuta, pa pokušajte ponovo.',
  totp_required: 'Unesite kod iz aplikacije za prijavu.',
  totp_invalid: 'Kod nije ispravan ili je već upotrebljen. Sačekajte sledeći pa ga unesite.',
  totp_enabled: 'Dvostruka prijava je već uključena.',
  totp_not_started: 'Počnite podešavanje od početka.',
  totp_setup_required:
    'Prvo uključite dvostruku prijavu na panelu, na računaru. Posle toga se prijavite ovde.',
  own_totp: 'Za svoj nalog ovo mora da uradi drugi administrator.',
  wrong_password: 'Lozinka nije tačna.',
  request_closed: 'Neko je u međuvremenu zatvorio ovaj zahtev.',
  already_erased: 'Podaci su već obrisani.',
  device_not_returned: 'Ljubimac još nosi ogrlicu. Prvo upišite njen povraćaj.',
  panel_not_allowed: 'Panel je samo za zaposlene. Vlasnici koriste mobilnu aplikaciju.',
  invalid_code: 'Kod je pogrešan ili je istekao. Zatražite novi.',
  not_authenticated: 'Prijava je istekla. Prijavite se ponovo.',
  forbidden: 'Nemate dozvolu za ovu radnju.',
  not_found: 'Traženi podatak ne postoji.',
  validation_error: 'Proverite označena polja.',
  email_taken: 'Već postoji nalog sa ovim emailom.',
  microchip_taken: 'Ovaj broj mikročipa je već upisan kod drugog ljubimca.',
  already_accepted: 'Ovaj korisnik je već postavio lozinku.',
  user_inactive: 'Nalog je deaktiviran. Prvo ga aktivirajte.',
  own_account: 'Ne možete da deaktivirate svoj nalog ni da promenite svoju ulogu.',
  clinic_in_use: 'Stanica je upisana kod ljubimaca ili usluga, pa ne može da se obriše.',
  photo_invalid: 'Slika mora da bude JPEG, PNG ili WebP.',
  photo_too_large: 'Slika je prevelika. Najviše 10 MB.',
  too_many_photos: 'Ljubimac može da ima najviše 20 slika.',
  imei_taken: 'Uređaj sa ovim IMEI brojem je već upisan.',
  tracker_id_taken: 'Uređaj sa ovim brojem je već upisan.',
  inventory_code_taken: 'Ogrlica sa ovim inventarskim brojem je već upisana.',
  device_not_available: 'Ovaj uređaj više nije na stanju. Izaberite drugi.',
  collar_not_available: 'Ova ogrlica više nije na stanju. Izaberite drugu.',
  device_not_assigned: 'Ovaj uređaj nije zadužen.',
  device_in_use: 'Uređaj je već bio zadužen, pa ostaje u evidenciji. Stavite ga u „Otpisano“.',
  collar_in_use: 'Ogrlica je već bila zadužena, pa ostaje u evidenciji. Stavite je u „Otpisano“.',
  pet_has_device: 'Ovaj ljubimac već nosi uređaj. Prvo upišite povraćaj.',
  pet_not_active: 'Ljubimac nije aktivan. Prvo mu promenite status.',
  full_body_photo_required:
    'Praćenje može da počne tek kada ljubimac ima sliku cele životinje. Dodajte je i označite.',
  contract_exists: 'Ljubimac već ima ugovor koji nije završen.',
  traccar_unavailable: 'Servis za praćenje trenutno ne odgovara. Pokušajte ponovo za minut.',
  pet_is_outside:
    'Ljubimac je još van perimetra, pa alarm može da se zatvori samo kao lažni. Ako se vratio, sačekajte sledeću lokaciju. Ako je sa vlasnikom, pauzirajte perimetar, a ako je nestao, prijavite nestanak.',
  no_perimeter: 'Perimetar još nije nacrtan.',
  perimeter_not_changed:
    'Nema veze sa serverom, pa perimetar nije promenjen. Proverite internet i pokušajte ponovo.',
  pause_too_long: 'Pauza može da traje najviše 12 sati.',
  in_past: 'Ovo vreme je već prošlo.',
  resume_outside: 'Ljubimac je poslednji put bio van perimetra.',
  resume_unknown: 'Ne zna se gde je ljubimac: ogrlica se nije javila u poslednjih 10 minuta.',
  pause_is_over:
    'Ovaj alarm se zatvara sam kada se perimetar ponovo aktivira ili kada se pauza produži.',
  pet_is_lost: 'Ljubimac je prijavljen kao nestao. Prvo zatvorite prijavu.',
  alarm_closed: 'Alarm je u međuvremenu zatvoren.',
  wrong_alarm_type: 'Ovo može samo kada je ljubimac van perimetra.',
  shift_overlap: 'Ova osoba već ima dežurstvo u to vreme.',
  not_lost: 'Prijava nestanka je u međuvremenu zatvorena.',
  wrong_resolution: 'Ovaj razlog ne može da se izabere za ovaj alarm.',
  no_device: 'Ljubimac trenutno ne nosi uređaj.',
  locate_not_supported: 'Ova ogrlica ne može da pošalje lokaciju na zahtev.',
  locate_too_soon: 'Nova lokacija može da se zatraži jednom u minutu. Sačekajte malo.',
  locate_failed: 'Ogrlica trenutno nije na vezi, pa zahtev nije poslat.',
};

const REQUIRED = 'Ovo polje je obavezno.';
const PLACE = 'Kliknite na mapu ili unesite koordinate, na primer 45.2571, 19.8479.';
const DATE = 'Unesite ispravan datum.';

const FIELD_MESSAGES: Record<string, string> = {
  missing: REQUIRED,
  string_too_short: REQUIRED,
  string_type: REQUIRED,
  bool_type: REQUIRED,
  float_type: REQUIRED,
  date_type: REQUIRED,
  enum: REQUIRED,
  too_few_points: 'Oblik mora da ima najmanje tri tačke.',
  not_a_simple_shape: 'Ivice oblika se seku. Pomerite tačke tako da se ne ukrštaju.',
  literal_error: REQUIRED,
  string_too_long: 'Tekst je predugačak.',
  phone_invalid: 'Broj telefona nije ispravan. Primer: 064 123 4567.',
  value_error: 'Email adresa nije ispravna.',
  string_pattern_mismatch: 'Broj mora da ima tačno 15 cifara.',
  float_parsing: 'Unesite broj.',
  int_type: 'Unesite broj.',
  int_parsing: 'Unesite broj.',
  greater_than: 'Broj mora da bude veći od nule.',
  greater_than_equal: 'Broj ne može da bude negativan.',
  less_than_equal: 'Broj je prevelik.',
  date_invalid: DATE,
  date_from_datetime_parsing: DATE,
  time_invalid: 'Unesite vreme, na primer 18:30.',
  in_future: 'Ne može da bude u budućnosti.',
  ends_before_start: 'Kraj mora da bude posle početka.',
  shift_too_long: 'Jedno dežurstvo može da traje najviše 7 dana.',
  before_start: 'Ovaj datum mora da bude posle prethodnog.',
  not_found: 'Izabrani podatak više ne postoji.',
  out_of_range: 'Broj je van dozvoljenog opsega.',
  version_invalid: 'Unesite tri broja sa tačkama, na primer 1.2.0.',
  before_previous: 'Ne može da bude manje od prethodnog koraka.',
  period_too_long: 'Izaberite najviše 31 dan.',
  use_assignment: 'Zadužen uređaj menja stanje samo kroz povraćaj.',
  use_lost_report: 'Status „Nestao“ se menja samo prijavom nestanka.',
};

/** Text for the user, in Serbian. */
export function errorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : 'unknown';
  return MESSAGES[code] ?? 'Došlo je do greške. Pokušajte ponovo.';
}

/** Texts to show next to the fields the server refused. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {};
  return Object.fromEntries(
    Object.entries(error.fields).map(([name, code]) => {
      // "location.lat" belongs to the field `location`. The names of settings have a dot too.
      const isPlace = /\.(lat|lon)$/.test(name) || code.startsWith('model_');
      const field = isPlace ? (name.split('.')[0] ?? name) : name;
      return [
        field === 'approximate_age_months' ? 'approximate_age' : field,
        isPlace ? PLACE : (FIELD_MESSAGES[code] ?? MESSAGES[code] ?? 'Proverite ovaj podatak.'),
      ];
    }),
  );
}
