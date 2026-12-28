import { expect, test, type Page } from '@playwright/test';
import { account, login, simulate, withoutTiles } from './helpers';

/** The pets that no other test moves. */
const DRAWN = 'Bobi';
const RUNAWAY = { imei: '000000000000006', name: 'Žuća' };

test.beforeEach(({ context }) => withoutTiles(context));

async function openPet(page: Page, name: string) {
  await page.getByRole('link', { name: 'Ljubimci' }).click();
  await page.getByRole('searchbox').fill(name);
  await page.getByRole('link', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

test('an operator draws a polygon, corrects it, and goes back to a circle', async ({ page }) => {
  await login(page, account('OPERATOR'));
  await openPet(page, DRAWN);
  await page.getByRole('link', { name: 'Izmeni perimetar' }).click();
  await expect(page.getByLabel('Poluprečnik (m)')).toHaveValue('60');

  await page.getByRole('button', { name: 'Poligon' }).click();
  await page.getByRole('button', { name: 'Nacrtaj ispočetka' }).click();
  await page.getByRole('button', { name: 'Sačuvaj perimetar' }).click();
  await expect(page.getByRole('alert')).toContainText('najmanje tri tačke');

  const map = page.getByRole('region', { name: `Crtanje perimetra: ${DRAWN}` });
  const box = (await map.boundingBox())!;
  const at = (x: number, y: number) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
  const click = async (x: number, y: number) => {
    const place = at(x, y);
    await page.mouse.click(place.x, place.y);
  };
  for (const [x, y] of [
    [0.3, 0.3],
    [0.7, 0.3],
    [0.7, 0.7],
    [0.3, 0.7],
  ] as const) {
    await click(x, y);
  }
  await expect(page.getByText('4 tačke')).toBeVisible();
  // The first corner closes the shape.
  await click(0.3, 0.3);
  const corners = map.locator('[data-marker=CORNER]');
  const middles = map.locator('[data-marker=MIDDLE]');
  await expect(middles).toHaveCount(4);

  // The middle of an edge becomes a corner when it is dragged.
  const middle = (await middles.first().boundingBox())!;
  await page.mouse.move(middle.x + middle.width / 2, middle.y + middle.height / 2);
  await page.mouse.down();
  await page.mouse.move(at(0.5, 0.15).x, at(0.5, 0.15).y, { steps: 5 });
  await page.mouse.up();
  await expect(corners).toHaveCount(5);
  const second = map.getByTitle('Tačka 2', { exact: true });
  const moved = (await second.boundingBox())!;
  expect(moved.y + moved.height / 2).toBeCloseTo(at(0.5, 0.15).y, -1);

  // Without dragging: choose a corner, and then its new place.
  await second.click();
  await expect(page.getByText('izabrana je tačka 2')).toBeVisible();
  await click(0.5, 0.2);
  await page.getByRole('button', { name: 'Obriši tačku' }).click();
  await expect(corners).toHaveCount(4);
  await page.getByRole('button', { name: 'Poništi' }).click();
  await expect(corners).toHaveCount(5);

  await page.getByRole('button', { name: 'Sačuvaj perimetar' }).click();
  await expect(page.getByText('Poligon, 5 tačaka')).toBeVisible();

  await page.getByRole('link', { name: 'Izmeni perimetar' }).click();
  await page.getByRole('button', { name: 'Krug' }).click();
  await page.getByLabel('Centar').fill('45.2545, 19.853');
  await page.getByLabel('Poluprečnik (m)').fill('20');
  await expect(page.getByText(/često daje lažne alarme/)).toBeVisible();
  await page.getByRole('button', { name: 'Sačuvaj perimetar' }).click();
  await expect(page.getByLabel('Poluprečnik (m)')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Poluprečnik (m)').fill('60');
  await page.getByRole('button', { name: 'Sačuvaj perimetar' }).click();
  await expect(page.getByText('Krug, poluprečnik 60 m')).toBeVisible();
});

test('a pet escapes, an operator takes the alarm over and closes it', async ({ page }) => {
  await login(page, account('OPERATOR'));
  await page.getByRole('link', { name: 'Alarmi' }).click();
  await expect(page.getByRole('heading', { name: /^Otvoreni/ })).toBeVisible();

  const { imei, name } = RUNAWAY;
  let stop = simulate(imei, 'escape', '--speed', '100');
  // Nobody touches the page: the alarm comes by itself.
  const alarm = page.getByRole('article', { name: `Izlazak iz perimetra: ${name}` });
  await expect(alarm).toBeVisible({ timeout: 40_000 });
  await expect(alarm).toHaveCount(1);
  await alarm.getByRole('button', { name: 'Preuzmi alarm' }).click();
  await expect(alarm.getByText('Preuzet', { exact: true })).toBeVisible();
  await alarm.getByRole('link', { name: 'Otvori alarm' }).click();

  await page.getByLabel('Nova beleška').fill('Vlasnik je krenuo.');
  await page.getByRole('button', { name: 'Sačuvaj belešku' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Vlasnik je krenuo.' })).toBeVisible();

  await page.getByLabel('Razlog').selectOption('Vratio se');
  await page.getByRole('button', { name: 'Zatvori alarm' }).click();
  await expect(page.getByRole('alert')).toContainText('još van perimetra');
  stop();

  stop = simulate(imei, 'inside', '--interval', '2');
  try {
    await expect(page.getByText('Vratio se u perimetar', { exact: true })).toBeVisible({
      timeout: 20_000,
    });
  } finally {
    stop();
  }
  await page.getByRole('button', { name: 'Zatvori alarm' }).click();
  await expect(page.getByText('Alarm zatvoren')).toBeVisible();
  await page.getByRole('link', { name: 'Alarmi' }).first().click();
  await expect(alarm).toBeHidden();
  await expect(page.getByRole('row', { name: new RegExp(name) }).first()).toContainText(
    'Vratio se',
  );
});
