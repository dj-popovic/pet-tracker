import { createHmac } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { account, emailedCode, login, MOBILE_URL, unique } from './helpers';

const PASSWORD = 'Duga-lozinka-1';

/** What an app such as Google Authenticator shows (RFC 6238), now or in the next half a minute. */
function totp(secret: string, next = 0): string {
  const bits = [...secret.replaceAll(' ', '')]
    .map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'))
    .join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + next));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest.at(-1)! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** A call as the person who is logged in to the panel. */
async function post<T>(page: Page, path: string, data: object): Promise<T> {
  const cookies = await page.context().cookies();
  const token = cookies.find(({ name }) => name === 'pt_csrf')?.value ?? '';
  const answer = await page.request.post(path, { data, headers: { 'X-CSRF-Token': token } });
  expect(answer.ok(), await answer.text()).toBe(true);
  return (await answer.json()) as T;
}

/** Gives a password to an account that was just made. */
async function accept(page: Page, email: string, userId: string): Promise<void> {
  await post(page, '/api/invitations', { user_id: userId });
  const body = { email, code: emailedCode(email), password: PASSWORD, accept_terms: true };
  expect((await page.request.post('/api/invitations/accept', { data: body })).ok()).toBe(true);
}

test('an operator turns the second step on, and an admin removes it', async ({ page, browser }) => {
  const id = unique();
  const email = `kodovi-${id}@example.com`;
  await login(page, account('ADMIN'));
  await expect(page.getByRole('link', { name: 'Podešavanja' })).toBeVisible();
  const person = { first_name: 'Kosta', last_name: `Kod${id}`, phone: '0641234567' };
  const user = await post<{ id: string }>(page, '/api/users', {
    ...person,
    email,
    role: 'OPERATOR',
  });
  await accept(page, email, user.id);

  const other = await (await browser.newContext()).newPage();
  await login(other, { email, password: PASSWORD });
  await other.getByRole('link', { name: 'Moj nalog' }).click();
  await other.getByLabel('Vaša lozinka').fill('pogresna');
  await other.getByRole('button', { name: 'Nastavi' }).click();
  await expect(other.getByRole('alert')).toHaveText('Lozinka nije tačna.');
  await other.getByLabel('Vaša lozinka').fill(PASSWORD);
  await other.getByRole('button', { name: 'Nastavi' }).click();
  await expect(other.getByRole('img', { name: 'QR kod' })).toBeVisible();
  const secret = await other.locator('code').innerText();
  await other.getByLabel('Kod', { exact: true }).fill(totp(secret));
  await other.getByRole('button', { name: 'Uključi dvostruku prijavu' }).click();
  await expect(other.getByText('Uključena', { exact: true })).toBeVisible();

  // The next login asks for a code, which works once.
  await other.getByRole('button', { name: 'Odjavi se' }).click();
  await login(other, { email, password: PASSWORD });
  await expect(other.getByRole('heading', { name: 'Potvrda prijave' })).toBeVisible();
  await expect(other.getByLabel('Kod', { exact: true })).toBeFocused();
  await other.getByLabel('Kod', { exact: true }).fill('000000');
  await other.getByRole('button', { name: 'Potvrdi' }).click();
  await expect(other.getByRole('alert')).toContainText('Kod nije ispravan');
  await other.getByLabel('Kod', { exact: true }).fill(totp(secret, 1));
  await other.getByRole('button', { name: 'Potvrdi' }).click();
  await expect(other.getByRole('heading', { name: 'Mapa uživo' })).toBeVisible();

  // On the phone too.
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await phone.goto(MOBILE_URL);
  await phone.getByLabel('Email').fill(email);
  await phone.getByLabel('Lozinka').fill(PASSWORD);
  await phone.getByTestId('login').click();
  await expect(phone.getByText('Potvrda prijave')).toBeVisible();
  await phone.close();

  // A lost phone.
  await page.goto(`/korisnici/${user.id}`);
  await page.getByRole('button', { name: 'Poništi dvostruku prijavu' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Poništi' }).click();
  await expect(page.getByText('Nije uključena')).toBeVisible();
  await other.reload();
  await login(other, { email, password: PASSWORD });
  await expect(other.getByRole('heading', { name: 'Mapa uživo' })).toBeVisible();

  await page.getByRole('link', { name: 'Audit log' }).click();
  await page.getByLabel('Vrsta').selectOption({ label: 'Prijave i nalozi' });
  await page.getByRole('searchbox').fill(email);
  const rows = page.getByRole('row').filter({ hasText: `Kod${id}` });
  await expect(rows.filter({ hasText: 'Uključena dvostruka prijava' })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Pogrešan kod' })).toHaveCount(1);
  // The admin did that, and the search is for the operator.
  await expect(rows.filter({ hasText: 'Poništena' })).toHaveCount(0);
});

test('an admin changes a setting, and the audit log says so', async ({ page }) => {
  await login(page, account('ADMIN'));
  await page.getByRole('link', { name: 'Podešavanja' }).click();
  await expect(page.getByText('Praćenje perimetra i alarmi')).toBeVisible();
  const field = page.getByLabel('SMS za ogrlicu bez veze (min)');
  await expect(field).toHaveValue('15');
  const save = page.getByRole('button', { name: 'Sačuvaj podešavanja' });
  try {
    await field.fill('5000');
    await save.click();
    await expect(page.getByText('Broj je van dozvoljenog opsega.')).toBeVisible();
    await expect(field).toBeFocused();
    await field.fill('12,5');
    await save.click();
    await expect(page.getByText('Podešavanja su sačuvana.')).toBeVisible();
    await page.reload();
    await expect(field).toHaveValue('12,5');
  } finally {
    await field.fill('15');
    await save.click();
    await expect(page.getByText('Podešavanja su sačuvana.')).toBeVisible();
  }
  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByText('SMS za ogrlicu bez veze (min): 12,5 → 15').first()).toBeVisible();
});

test('an old version of the app asks for an update', async ({ page, browser }) => {
  await login(page, account('ADMIN'));
  await page.getByRole('link', { name: 'Podešavanja' }).click();
  const field = page.getByLabel('Najstarija dozvoljena verzija');
  const save = page.getByRole('button', { name: 'Sačuvaj podešavanja' });
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await field.fill('99.0.0');
    await save.click();
    await expect(page.getByText('Podešavanja su sačuvana.')).toBeVisible();
    await phone.goto(MOBILE_URL);
    await expect(phone.getByText('Ažurirajte aplikaciju')).toBeVisible();
    await expect(phone.getByTestId('login')).toHaveCount(0);
  } finally {
    await field.fill('0.0.0');
    await save.click();
    await expect(field).toHaveValue('0.0.0');
    await expect(page.getByText('Podešavanja su sačuvana.')).toBeVisible();
  }
  await phone.getByText('Proveri ponovo').click();
  await expect(phone.getByTestId('login')).toBeVisible();
  await phone.close();
});

test('an owner asks for a copy and for deletion, and an admin does both', async ({
  page,
  browser,
}) => {
  const id = unique();
  const email = `odlazi-${id}@example.com`;
  await login(page, account('ADMIN'));
  await expect(page.getByRole('link', { name: 'Podešavanja' })).toBeVisible();
  const owner = await post<{ id: string; user_id: string }>(page, '/api/owners', {
    email,
    first_name: 'Olja',
    last_name: `Odlazi${id}`,
    phone: '0641234567',
    address: 'Dunavska 1',
    city: 'Novi Sad',
  });
  await post(page, '/api/pets', {
    owner_id: owner.id,
    name: 'Šarko',
    species: 'DOG',
    weight_kg: 10,
    color: 'šarena',
    is_microchipped: false,
    residence_address: 'Dunavska 1, Novi Sad',
  });
  await accept(page, email, owner.user_id);

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await login(phone, { email, password: PASSWORD }, MOBILE_URL);
  await phone.getByRole('tab', { name: 'Profil' }).click();
  await phone.getByText('Zatraži kopiju podataka').click();
  await expect(phone.getByText(/Izvoz podataka, zatraženo/)).toBeVisible();
  await phone.getByText('Obriši nalog').click();
  await phone.getByLabel('Vaša lozinka').fill('pogresna');
  await phone.getByText('Zatraži brisanje').click();
  await expect(phone.getByText('Lozinka nije tačna.').first()).toBeVisible();
  await phone.getByLabel('Vaša lozinka').fill(PASSWORD);
  await phone.getByText('Zatraži brisanje').click();
  await expect(phone.getByText(/Brisanje podataka, zatraženo/)).toBeVisible();

  await page.goto('/zadaci');
  await page.getByRole('link', { name: 'Zahtevi vlasnika' }).click();
  const copy = page.locator('section', { hasText: `Izvoz podataka: Olja Odlazi${id}` }).first();
  const file = page.waitForEvent('download');
  await copy.getByRole('button', { name: 'Preuzmi podatke' }).click();
  expect((await file).suggestedFilename()).toBe(`Podaci Olja Odlazi${id}.zip`);
  await copy.getByRole('button', { name: 'Podaci su poslati' }).click();
  await expect(copy.getByRole('button', { name: 'Podaci su poslati' })).toBeHidden();

  const deletion = page.locator('section', { hasText: `Brisanje podataka: Olja Odlazi${id}` });
  await deletion.getByRole('button', { name: 'Obriši podatke' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Obriši zauvek' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText(`Odlazi${id}`)).toHaveCount(0);
  await expect(page.getByText('obrisan vlasnik').first()).toBeVisible();
  await phone.reload();
  await expect(phone.getByText('Prijava je istekla')).toBeVisible();
  await phone.close();
});

test('anybody can read the privacy policy', async ({ page }) => {
  await page.goto('/privatnost');
  await expect(page.getByRole('heading', { name: 'Politika privatnosti' })).toBeVisible();
});
