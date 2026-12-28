import { execFile, execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { BrowserContext, Page } from '@playwright/test';

export type Account = { role: string; email: string; password: string };

/** The mobile app's screens in a browser: `docker compose --profile demo`. */
export const MOBILE_URL = process.env.MOBILE_URL ?? 'http://localhost:8091';

// The output of `python -m app.seed --json`.
const accounts = JSON.parse(process.env.SEED_ACCOUNTS ?? '[]') as Account[];

/** The first one with this role, or the one with this address. */
export function account(role: string, email?: string): Account {
  const found = accounts.find((a) => a.role === role && (!email || a.email === email));
  if (!found) throw new Error(`SEED_ACCOUNTS has no ${role}`);
  return found;
}

export async function login(
  page: Page,
  { email, password }: Pick<Account, 'email' | 'password'>,
  address = '/',
) {
  await page.goto(address);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Lozinka').fill(password);
  await page.getByRole('button', { name: 'Prijavi se' }).click();
  // A simulated notification may come over any screen of the mobile app. It can also leave on its
  // own, and the next one takes its place, so nothing waits for it.
  const close = page.getByRole('button', { name: 'Zatvori obaveštenje' });
  await page.addLocatorHandler(close, () => close.click({ timeout: 1000 }).catch(() => {}), {
    noWaitAfter: true,
  });
}

const root = fileURLToPath(new URL('../..', import.meta.url));

/** Sends positions like a collar would, until the returned function is called. */
export function simulate(imei: string, scenario: string, ...options: string[]): () => void {
  const collar = spawn(
    'python3',
    ['-m', 'simulator', '--imei', imei, '--scenario', scenario, ...options],
    { cwd: `${root}/tools`, stdio: ['ignore', 'ignore', 'inherit'] },
  );
  return () => collar.kill();
}

/** Waits until the pet has gone the whole way, and the server has seen its end. */
export async function simulated(imei: string, scenario: string, speed: number): Promise<void> {
  await promisify(execFile)(
    'python3',
    ['-m', 'simulator', '--imei', imei, '--scenario', scenario, '--speed', String(speed)],
    { cwd: `${root}/tools` },
  );
  await new Promise((resolve) => setTimeout(resolve, 2000));
}

const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

/** OpenStreetMap's servers are for people, not for tests. */
export async function withoutTiles(context: BrowserContext): Promise<void> {
  await context.route('https://tile.openstreetmap.org/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: Buffer.from(PIXEL, 'base64') }),
  );
}

/** The code from the last email sent to this address. */
export function emailedCode(address: string): string {
  const emails = execFileSync('python3', ['tools/emails.py', address], {
    cwd: root,
    encoding: 'utf8',
  });
  const code = emails.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/g)?.at(-1);
  if (!code) throw new Error(`No code was sent to ${address}`);
  return code;
}

/** Different in every run, so that the tests can be repeated on the same database. */
export function unique(): string {
  return Date.now().toString().slice(-9);
}
