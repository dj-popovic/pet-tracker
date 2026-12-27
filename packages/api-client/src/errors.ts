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
  panel_not_allowed: 'Panel je samo za zaposlene. Vlasnici koriste mobilnu aplikaciju.',
  invalid_code: 'Kod je pogrešan ili je istekao. Zatražite novi.',
  not_authenticated: 'Prijava je istekla. Prijavite se ponovo.',
  forbidden: 'Nemate dozvolu za ovu radnju.',
  not_found: 'Traženi podatak ne postoji.',
  validation_error: 'Proverite unete podatke.',
};

/** Text for the user, in Serbian. */
export function errorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : 'unknown';
  return MESSAGES[code] ?? 'Došlo je do greške. Pokušajte ponovo.';
}
