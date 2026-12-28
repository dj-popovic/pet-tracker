import { expect, test } from '@playwright/test';
import { account, login, MOBILE_URL, simulate, withoutTiles } from './helpers';

/** No other test moves this pet. */
const PET = { imei: '000000000000004', name: 'Luna', owner: 'vlasnik3@example.com' };

test('the owner is called, takes the alarm over, and asks for help', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    baseURL: MOBILE_URL,
  });
  await Promise.all([withoutTiles(context), withoutTiles(page.context())]);
  const phone = await context.newPage();
  phone.setDefaultTimeout(20_000);
  phone.on('dialog', (dialog) => dialog.accept());
  await login(phone, account('OWNER', PET.owner));

  const go = phone.getByRole('button', { name: 'Krećem u šetnju' });
  const back = phone.getByRole('button', { name: 'Vratili smo se' });
  const comeBack = async () => {
    await phone.getByRole('radio', { name: PET.name }).click();
    await expect(go.or(back)).toBeVisible();
    if (await back.isVisible()) await back.click();
    await expect(go).toBeVisible();
  };
  // An earlier run may have stopped in the middle.
  await comeBack();

  // Without notifications the owner is called at once, and not after two minutes.
  await phone.getByRole('tab', { name: 'Profil' }).click();
  await phone.getByRole('button', { name: 'Isključi obaveštenja' }).click();
  await expect(phone.getByRole('button', { name: 'Uključi obaveštenja' })).toBeVisible();

  await login(page, account('ADMIN'));
  await page.getByRole('link', { name: 'Vlasnici' }).click();
  let stop = simulate(PET.imei, 'escape', '--speed', '60');
  try {
    const card = page.getByRole('listitem').filter({ hasText: `${PET.name}: izlazak` });
    await expect(card).toBeVisible({ timeout: 40_000 });
    await expect(phone.getByText(`${PET.name} je napustila`)).toBeVisible({ timeout: 20_000 });
    await card.getByRole('link').click();
    await expect(page.getByText(/^Poziv: .*zvoni$/)).toBeVisible();

    await phone.getByRole('button', { name: 'Javi se i pritisni 1' }).click();
    await expect(page.getByText(/^Poziv: .*pritisnuto 1$/)).toBeVisible();

    await phone.getByRole('tab', { name: 'Početna' }).click();
    await phone.getByRole('button', { name: /Izlazak iz perimetra$/ }).click();
    await phone.getByRole('button', { name: 'Treba mi pomoć' }).click();
    await expect(phone.getByText('Dežurni operater je pozvan da vam pomogne.')).toBeVisible();
    await expect(page.getByText(/^Vlasnik traži pomoć ili ne odgovara/)).toBeVisible();

    await phone.getByRole('button', { name: 'Sa mnom je' }).click();
    await expect(page.getByRole('heading', { name: 'Ko je obavešten' })).toBeVisible();
    await expect(page.getByText('Sa vlasnikom').first()).toBeVisible();

    // Home again, so that the test can be repeated.
    stop();
    stop = simulate(PET.imei, 'inside', '--interval', '2');
    await phone.getByRole('button', { name: 'Zatvori', exact: true }).click();
    await phone.getByRole('radio', { name: PET.name }).click();
    // The news of the pause may come a moment later than the answer to the alarm.
    await expect(back).toBeVisible();
    await comeBack();
  } finally {
    stop();
    await phone.goto('/profile');
    await phone.getByRole('button', { name: 'Uključi obaveštenja' }).click();
    await expect(phone.getByText('Obaveštenja su uključena.')).toBeVisible();
    await context.close();
  }
});

test('an admin fills a time without anybody on duty', async ({ page }) => {
  await login(page, account('ADMIN'));
  await page.getByRole('link', { name: 'Dežurstva' }).click();
  await page.getByRole('link', { name: 'Dodaj dežurstvo' }).click();
  const day = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel('Ko dežura').selectOption({ index: 1 });
  await page.getByLabel('Vrsta').selectOption('BACKUP');
  await page.getByLabel('Početak, datum').fill(day);
  await page.getByLabel('Početak, vreme').fill('8');
  await page.getByLabel('Kraj, datum').fill(day);
  await page.getByRole('button', { name: 'Sačuvaj dežurstvo' }).click();
  await expect(page.getByLabel('Kraj, vreme')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Kraj, vreme').fill('16:00');
  await page.getByRole('button', { name: 'Sačuvaj dežurstvo' }).click();
  await page.getByRole('link', { name: /od 08:00 do 16:00/ }).click();
  await page.getByRole('button', { name: 'Obriši dežurstvo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Obriši' }).click();
  await expect(page.getByRole('heading', { name: 'Dežurstva' })).toBeVisible();
  await expect(page.getByRole('link', { name: /od 08:00 do 16:00/ })).toHaveCount(0);
});
