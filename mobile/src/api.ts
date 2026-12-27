import { client } from '@pet-tracker/api-client';
import Constants from 'expo-constants';

const TIMEOUT_MS = 15_000;

/**
 * The server's address. In development it is the computer that runs `expo start`, so a phone
 * on the same Wi-Fi needs no configuration.
 */
function serverUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return configured;
  const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
  if (__DEV__ && devHost) return `http://${devHost}:8080`;
  throw new Error('EXPO_PUBLIC_API_URL is not set');
}

/** Without this a request on a dead connection can hang for minutes. */
async function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function configureApi(): void {
  client.setConfig({ baseUrl: serverUrl(), credentials: 'omit', fetch: fetchWithTimeout });
}
