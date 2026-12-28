import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { account, login, MOBILE_URL, simulate, simulated, withoutTiles } from './helpers';

/** The pets that no other test moves. */
const WALKER = { imei: '000000000000003', name: 'Bela', owner: 'vlasnik2@example.com' };
const LOST = 'Garfild';

test.beforeEach(({ context }) => withoutTiles(context));

/** Answers the next question, and returns what it was. */
function nextQuestion(page: Page, agree: boolean): Promise<string> {
  return new Promise((resolve) => {
    page.once('dialog', (dialog) => {
      resolve(dialog.message());
      void (agree ? dialog.accept() : dialog.dismiss());
    });
  });
}

test.describe('on the phone', () => {
  test.use({ baseURL: MOBILE_URL, viewport: { width: 390, height: 844 } });

  test('an owner goes for a walk, and comes back', async ({ page, context }) => {
    test.setTimeout(60_000);
    await login(page, account('OWNER', WALKER.owner));
    const go = page.getByRole('button', { name: 'Krećem u šetnju' });
    const back = page.getByRole('button', { name: 'Vratili smo se' });
    const state = page.getByLabel(/^U šetnji do/);
    await expect(go.or(back)).toBeVisible();
    if (await back.isVisible()) {
      // An earlier run stopped in the middle of the walk.
      void nextQuestion(page, true);
      await back.click();
      await expect(go).toBeVisible();
      page.removeAllListeners('dialog');
    }
    await go.click();
    await page.getByRole('radio', { name: 'Koliko dugo: Tačno vreme' }).click();
    await page.getByLabel('Do kada').fill('25');
    await page.getByTestId('save').click();
    await expect(page.getByText('Unesite vreme, na primer 18:30.')).toBeVisible();
    await page.getByRole('radio', { name: 'Koliko dugo: 30 min' }).click();
    await page.getByTestId('save').click();
    await expect(state).toBeVisible();

    // Nothing looks changed without the server.
    await context.setOffline(true);
    await back.click();
    await expect(page.getByText(/perimetar nije promenjen/)).toBeVisible();
    await expect(state).toBeVisible();
    await context.setOffline(false);

    // The dog is still out, so the owner is asked, and changes their mind.
    await simulated(WALKER.imei, 'escape', 200);
    const question = nextQuestion(page, false);
    await back.click();
    expect(await question).toContain('van perimetra');
    await expect(state).toBeVisible();

    const stop = simulate(WALKER.imei, 'inside', '--interval', '1');
    try {
      await page.waitForTimeout(5_000);
      await back.click();
      await expect(page.getByLabel('Kod kuće')).toBeVisible();
      await expect(go).toBeVisible();
    } finally {
      stop();
    }
  });
});

test('an operator looks for a lost pet', async ({ page }) => {
  await login(page, account('OPERATOR'));
  await page.getByRole('link', { name: 'Ljubimci' }).click();
  await page.getByRole('searchbox').fill(LOST);
  await page.getByRole('link', { name: LOST, exact: true }).click();
  await page.getByRole('link', { name: 'Pauziraj perimetar' }).click();
  await page.getByRole('button', { name: 'Pauziraj perimetar' }).click();
  await expect(page.getByText(/^U šetnji do/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Prijavi nestanak' }).click();
  await page.getByLabel('Šta se desilo').selectOption('Ukraden');
  await page.getByLabel('Gde i kako').fill('Ispred prodavnice.');
  await page.getByRole('button', { name: 'Prijavi nestanak' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Prijavi nestanak' }).click();

  await expect(page.getByRole('heading', { name: `Potraga: ${LOST}` })).toBeVisible();
  await expect(page.getByText('Ispred prodavnice.')).toBeVisible();
  await expect(page.getByText('Broj mikročipa').first()).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Izvezi izveštaj' }).click();
  const file = await readFile(await (await download).path());
  expect(file.subarray(0, 5).toString()).toBe('%PDF-');

  await page.getByRole('link', { name: 'Alarmi' }).click();
  const alarm = page.getByRole('article', { name: `Prijavljen nestanak: ${LOST}` });
  await alarm.getByRole('link', { name: 'Otvori alarm' }).click();
  await page.getByRole('link', { name: 'Otvori potragu' }).click();
  await page.getByRole('button', { name: 'Zatvori prijavu' }).click();

  // Back on the page of the pet, with the perimeter on guard and no alarm.
  await expect(page.getByRole('heading', { name: LOST, exact: true })).toBeVisible();
  await expect(page.getByText('Perimetar čuva ljubimca.')).toBeVisible();
  await page.getByRole('link', { name: 'Alarmi' }).click();
  await expect(page.getByRole('heading', { name: /Otvoreni/ })).toBeVisible();
  await expect(alarm).toBeHidden();
});
