import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

export type Account = { role: string; email: string; password: string };

/** The mobile app's screens in a browser: `docker compose --profile demo`. */
export const MOBILE_URL = process.env.MOBILE_URL ?? 'http://localhost:8091';

// The output of `python -m app.seed --json`.
const accounts = JSON.parse(process.env.SEED_ACCOUNTS ?? '[]') as Account[];

export function account(role: string): Account {
  const found = accounts.find((a) => a.role === role);
  if (!found) throw new Error(`SEED_ACCOUNTS has no ${role}`);
  return found;
}

export async function login(page: Page, { email, password }: Pick<Account, 'email' | 'password'>) {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Lozinka').fill(password);
  await page.getByRole('button', { name: 'Prijavi se' }).click();
}

/** The code from the last email sent to this address. */
export function emailedCode(address: string): string {
  const root = fileURLToPath(new URL('../..', import.meta.url));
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
