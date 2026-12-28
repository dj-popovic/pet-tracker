import { expect, test, type Page } from '@playwright/test';
import { account, login, simulate, withoutTiles } from './helpers';

/** No other test moves this pet. */
const BOBI = '000000000000007';
/** Real collars often send a shorter number than their IMEI. */
const TRACKER_ID = '9000000007';

async function describe(page: Page, trackerId: string, can: 'Da' | 'Ne') {
  await page.getByRole('link', { name: 'Uređaji i ogrlice' }).click();
  await page.getByRole('link', { name: BOBI }).click();
  await page.getByRole('link', { name: 'Izmeni podatke' }).click();
  await page.getByLabel('Broj koji ogrlica šalje').fill(trackerId);
  await page.getByLabel('Prima komandu za novu lokaciju').selectOption(can);
  await page.getByLabel('Javlja kada se ogrlica skine').selectOption('Da');
  await page.getByRole('button', { name: 'Sačuvaj izmene' }).click();
  await expect(page.getByRole('heading', { name: `Uređaj ${BOBI}` })).toBeVisible();
}

test('a collar with its own protocol reports that it was taken off', async ({ page }) => {
  test.setTimeout(60_000);
  await withoutTiles(page.context());
  await login(page, account('ADMIN'));
  await describe(page, TRACKER_ID, 'Da');
  await expect(page.getByText(TRACKER_ID)).toBeVisible();
  const real = ['--protocol', 'watch', '--tracker-id', TRACKER_ID];
  const stop = simulate(BOBI, 'collar_removed', '--speed', '60', ...real);
  try {
    const card = page.getByRole('listitem').filter({ hasText: 'Bobi: skinuta ogrlica' });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.getByRole('link').click();
    await expect(page.getByRole('heading', { name: 'Ko je obavešten' })).toBeVisible();
    const alarm = page.url();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });

    await page.getByRole('link', { name: 'Mapa uživo' }).click();
    await page.getByRole('button', { name: 'Bobi Teodora' }).click();
    await expect(page.getByText('Skinuta ogrlica').first()).toBeVisible();
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-map.png` });
    await page.getByRole('button', { name: 'Osveži lokaciju' }).click();
    await expect(page.getByText('Zahtev je poslat.')).toBeVisible();

    await page.goto(alarm);
    await page.getByLabel('Razlog').selectOption('Drugo');
    await page.getByRole('button', { name: 'Zatvori alarm' }).click();
    await expect(page.getByText('Razlog zatvaranja')).toBeVisible();
  } finally {
    stop();
    // The other scenarios use the simulator's protocol, which sends the IMEI.
    await describe(page, '', 'Ne');
  }
});
