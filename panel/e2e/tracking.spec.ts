import { expect, test, type APIRequestContext } from '@playwright/test';
import { account, login, MOBILE_URL, simulate, unique, withoutTiles } from './helpers';

const REKS = '000000000000001';
const DJINA = '000000000000008';

test.beforeEach(({ context }) => withoutTiles(context));

test.describe('on the phone', () => {
  test.use({ baseURL: MOBILE_URL, viewport: { width: 390, height: 844 } });

  test('an owner watches the dog move, and sees where it was', async ({ page }) => {
    const stop = simulate(REKS, 'walk', '--interval', '2');
    try {
      await login(page, account('OWNER'));
      await page.getByRole('radio', { name: 'Reks' }).click();
      await expect(page.getByLabel('Kod kuće')).toBeVisible({ timeout: 15_000 });
      const marker = page.locator('.leaflet-marker-icon', { hasText: 'Reks' });
      const place = () => marker.evaluate((element) => element.style.transform);
      const before = await place();
      await expect.poll(place, { timeout: 15_000 }).not.toBe(before);
      await expect(page.getByText(/^upravo sada/)).toBeVisible();
    } finally {
      stop();
    }
    await page.getByRole('tab', { name: 'Istorija' }).click();
    // The first screen stays loaded behind this one.
    const choices = page.getByRole('radio', { name: 'Reks' });
    await expect(choices).toHaveCount(2);
    await choices.last().click();
    await expect(page.getByText(/^Od \d\d:\d\d do \d\d:\d\d, \d+ lokacij/)).toBeVisible();
    await page.getByLabel('Prethodni dan').click();
    await expect(page.getByRole('button', { name: 'Dan: Juče' })).toBeVisible();
  });

  test('an operator finds a pet and calls its owner', async ({ page }) => {
    await login(page, account('OPERATOR'));
    await page.getByRole('tab', { name: 'Mapa' }).click();
    await page.getByLabel('Ime, vlasnik, telefon, IMEI ili broj čipa').fill('reks');
    await page.getByLabel('Prikaži listu').click();
    await page.getByRole('button', { name: /^Reks/ }).click();
    await expect(page.getByLabel('Današnji trag: Reks')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pozovi vlasnika' })).toBeVisible();
    await expect(page.getByText('Identifikacija', { exact: true })).toBeVisible();
  });
});

test('an owner cannot get the place of another pet', async ({ request }) => {
  const own = await livePets(request, 'OWNER');
  const all = await livePets(request, 'ADMIN');
  const foreign = all.ids.find((id) => !own.ids.includes(id));
  expect(own.ids.length).toBeLessThan(all.ids.length);

  const today = 'from=2026-01-01T00:00:00Z&to=2026-01-02T00:00:00Z';
  const positions = `/api/pets/${foreign}/positions?${today}`;
  expect((await request.get(positions, { headers: all.headers })).status()).toBe(200);
  expect((await request.get(positions, { headers: own.headers })).status()).toBe(404);
  const locate = await request.post(`/api/pets/${foreign}/locate-now`, { headers: own.headers });
  expect(locate.status()).toBe(404);
});

async function livePets(request: APIRequestContext, role: string) {
  const { email, password } = account(role);
  const answer = await request.post('/api/auth/login', {
    data: { email, password, client: 'MOBILE' },
  });
  const { tokens } = (await answer.json()) as { tokens: { access_token: string } };
  const headers = { Authorization: `Bearer ${tokens.access_token}` };
  const live = await request.get('/api/live/positions', { headers });
  const { pets } = (await live.json()) as { pets: { pet_id: string }[] };
  return { headers, ids: pets.map(({ pet_id }) => pet_id) };
}

test('an operator finds a pet on the live map and plays its way', async ({ page }) => {
  await login(page, account('OPERATOR'));
  await page.getByLabel('Ime, vlasnik, telefon, IMEI ili broj čipa').fill(REKS);
  await page.getByRole('button', { name: /Reks .*Petrović/ }).click();
  await expect(page.locator('.leaflet-marker-icon', { hasText: 'Reks' })).toBeVisible();
  // Even when chosen while the map is still moving to all the pets.
  await expect(page.locator('.leaflet-tile[src*=".org/16/"]').first()).toBeAttached();
  // OpenStreetMap refuses whoever does not say where the map is shown.
  await expect(page.locator('.leaflet-tile').first()).toHaveAttribute(
    'referrerpolicy',
    'strict-origin-when-cross-origin',
  );
  await page.getByRole('link', { name: 'Istorija kretanja' }).click();
  await expect(page.getByRole('heading', { name: 'Istorija kretanja: Reks' })).toBeVisible();
  const slider = page.getByRole('slider', { name: 'Trenutak' });
  await slider.fill('0');
  await page.getByRole('button', { name: 'Pusti kretanje' }).click();
  await expect(slider).not.toHaveValue('0');
});

test('an admin takes a collar back and hands it out again', async ({ page }) => {
  await login(page, account('ADMIN'));
  await page.getByRole('link', { name: 'Uređaji i ogrlice' }).click();
  await page.getByLabel('IMEI, model, broj kartice, ljubimac ili vlasnik').fill(DJINA);
  await page.getByRole('link', { name: DJINA }).click();
  await page.getByRole('link', { name: 'Upiši povraćaj' }).click();
  await page.getByLabel('Stanje pri povraćaju').fill('Ispravno');
  await page.getByRole('button', { name: 'Sačuvaj povraćaj' }).click();
  await expect(page.getByText('Na stanju')).toBeVisible();

  await page.getByRole('link', { name: 'Zaduži uređaj' }).click();
  await expect(page.getByRole('heading', { name: 'Ko dobija uređaj?' })).toBeVisible();
  await page.getByRole('link', { name: 'Đina' }).click();
  await expect(page.getByLabel('Uređaj')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Zaduži i počni praćenje' }).click();
  // The places of the time before do not count.
  await expect(page.getByText('Ogrlica je još nije poslala')).toBeVisible();

  const stop = simulate(DJINA, 'inside', '--interval', '2');
  try {
    await expect(page.getByText('Kod kuće').first()).toBeVisible({ timeout: 15_000 });
  } finally {
    stop();
  }
});

test('an admin adds a device and removes a wrong one', async ({ page }) => {
  const imei = `86${unique()}0000`;
  await login(page, account('ADMIN'));
  await page.getByRole('link', { name: 'Uređaji i ogrlice' }).click();
  await page.getByRole('link', { name: 'Dodaj uređaj' }).click();
  await expect(page.getByRole('heading', { name: 'Novi uređaj' })).toBeVisible();
  await page.getByLabel('IMEI').fill('123');
  await page.getByLabel('Model').fill('Probni');
  await page.getByLabel('Prima komandu za novu lokaciju').selectOption('Ne');
  await page.getByLabel('Javlja kada se ogrlica skine').selectOption('Ne');
  await page.getByRole('button', { name: 'Sačuvaj uređaj' }).click();
  await expect(page.getByText('Broj mora da ima tačno 15 cifara.')).toBeVisible();
  await page.getByLabel('IMEI').fill(imei);
  await page.getByRole('button', { name: 'Sačuvaj uređaj' }).click();
  await expect(page.getByRole('heading', { name: `Uređaj ${imei}` })).toBeVisible();
  await page.getByRole('link', { name: 'Izmeni podatke' }).click();
  await page.getByRole('button', { name: 'Obriši uređaj' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Obriši uređaj' }).click();
  await expect(page.getByRole('heading', { name: 'Uređaji i ogrlice' })).toBeVisible();
  await page.getByLabel('IMEI, model, broj kartice, ljubimac ili vlasnik').fill(imei);
  await expect(page.getByRole('link', { name: imei })).toBeHidden();
});
