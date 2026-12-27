import { expect, test } from '@playwright/test';
import { account, login } from './helpers';

test('an admin logs in, stays logged in and logs out', async ({ page }) => {
  await login(page, account('ADMIN'));
  await page.getByRole('link', { name: 'Korisnici' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Korisnici' })).toBeVisible();
  await page.getByRole('button', { name: 'Odjavi se' }).click();
  await expect(page.getByRole('heading', { name: 'Prijava na panel' })).toBeVisible();
  await page.goto('/korisnici');
  await expect(page.getByRole('heading', { name: 'Prijava na panel' })).toBeVisible();
});

test('an operator has no administration menu', async ({ page }) => {
  await login(page, account('OPERATOR'));
  await expect(page.getByRole('link', { name: 'Alarmi' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Korisnici' })).toBeHidden();
});

test('an owner cannot enter the panel', async ({ page }) => {
  await login(page, account('OWNER'));
  await expect(page.getByRole('alert')).toContainText('Panel je samo za zaposlene');
});

test('a wrong password is refused', async ({ page }) => {
  await login(page, { ...account('ADMIN'), password: 'pogresna-lozinka' });
  await expect(page.getByRole('alert')).toContainText('Pogrešan email ili lozinka');
});

test('internal routes are not reachable from outside', async ({ request }) => {
  expect((await request.post('/internal/traccar/positions')).status()).toBe(404);
});
