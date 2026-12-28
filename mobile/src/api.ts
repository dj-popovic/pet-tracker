import { client } from '@pet-tracker/api-client';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

const TIMEOUT_MS = 15_000;
/** A photo over a slow mobile connection. */
const UPLOAD_TIMEOUT_MS = 90_000;

/**
 * The server's address. In development it is the computer that runs `expo start`, so a phone
 * on the same Wi-Fi needs no configuration.
 */
function serverUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return configured;
  // The demo in a browser: the server is on the same address.
  if (Platform.OS === 'web') return window.location.origin;
  const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
  if (__DEV__ && devHost) return `http://${devHost}:8090`;
  throw new Error('EXPO_PUBLIC_API_URL is not set');
}

/** Without this a request on a dead connection can hang for minutes. */
async function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const upload =
    input instanceof Request && input.method === 'POST' && input.url.endsWith('/photos');
  const timer = setTimeout(() => controller.abort(), upload ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function configureApi(): void {
  client.setConfig({
    baseUrl: serverUrl(),
    // The app logs in with a token, never with a cookie. But in a browser, what is in front of the
    // demo may need its own: GitHub Codespaces lets through only who is signed in to GitHub.
    credentials: Platform.OS === 'web' ? 'same-origin' : 'omit',
    fetch: fetchWithTimeout,
  });
}

/** A public page of the panel, such as the privacy policy. */
export function pageUrl(path: string): string {
  return `${client.getConfig().baseUrl}${path}`;
}

/** The server returns links to photos without its own address. */
export function photoSource(path: string): { uri: string } {
  return { uri: `${client.getConfig().baseUrl}${path}` };
}
