import { expect, test } from '@playwright/test';
import { account, emailedCode, login, MOBILE_URL, unique } from './helpers';

/** A real picture, drawn by the browser. */
async function picture(page: import('@playwright/test').Page): Promise<Buffer> {
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 1600;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#8b5e34';
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg');
  });
  return Buffer.from(url.split(',')[1]!, 'base64');
}

test('from a new owner in the panel to their pet in the mobile app', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const id = unique();
  const email = `e2e-${id}@example.com`;
  const surname = `Probić${id}`;
  await login(page, account('OPERATOR'));

  // The operator enters an owner. Mistakes are shown next to the field.
  await page.getByRole('link', { name: 'Vlasnici' }).click();
  await page.getByRole('link', { name: 'Dodaj vlasnika' }).click();
  await page.locator('[name=first_name]').fill('Đorđe');
  await page.locator('[name=last_name]').fill(surname);
  await page.locator('[name=phone]').fill('123');
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=address]').fill('Dunavska 1');
  await page.locator('[name=city]').fill('Novi Sad');
  await page.getByRole('button', { name: 'Sačuvaj vlasnika' }).click();
  await expect(page.getByText('Broj telefona nije ispravan')).toBeVisible();
  await expect(page.locator('[name=phone]')).toBeFocused();
  await page.locator('[name=phone]').fill('064/123-45-67');
  await page.getByRole('button', { name: 'Sačuvaj vlasnika' }).click();
  await expect(page.getByRole('heading', { name: `Đorđe ${surname}` })).toBeVisible();
  await expect(page.getByText('+381641234567')).toBeVisible();

  // Then the pet, with a photo.
  await page.getByRole('link', { name: 'Dodaj ljubimca' }).click();
  await page.locator('[name=name]').fill('Žućko');
  await page.locator('[name=species]').selectOption('DOG');
  await page.locator('[name=approximate_age]').fill('2,5');
  await page.locator('[name=weight_kg]').fill('12,4');
  await page.locator('[name=color]').fill('žuta');
  await page.locator('[name=is_microchipped]').selectOption('true');
  await page.locator('[name=microchip_number]').fill(`191000${id}`);
  await expect(page.getByText('Srpski čipovi počinju sa 688')).toBeVisible();
  await expect(page.locator('[name=residence_address]')).toHaveValue('Dunavska 1, Novi Sad');
  await page.locator('[name=rabies_valid_until]').fill('1.2.2020');
  await page.getByRole('button', { name: 'Sačuvaj ljubimca' }).click();
  await expect(page.getByRole('heading', { name: 'Žućko' })).toBeVisible();
  await expect(page.getByText('oko 2 godine i 6 meseci')).toBeVisible();
  await expect(page.getByText(/Vakcina protiv besnila: kasni .* \(01\.02\.2020\.\)/)).toBeVisible();
  await expect(page.getByText('potrebna je slika cele životinje')).toBeVisible();
  const file = { name: 'pas.jpg', mimeType: 'image/jpeg', buffer: await picture(page) };
  await page.locator('input[type=file]').setInputFiles(file);
  await page.getByLabel('Šta je na slici').selectOption('FULL_BODY');
  await expect(page.getByText('potrebna je slika cele životinje')).toBeHidden();
  await expect(page.getByRole('img', { name: 'Žućko: Cela životinja' })).toBeVisible();

  // The search ignores letters with marks.
  await page.getByRole('link', { name: 'Ljubimci', exact: true }).first().click();
  await page.getByRole('searchbox').fill(`zucko probic${id}`);
  await expect(page.getByRole('row')).toHaveCount(2);

  // The invitation.
  await page.getByRole('link', { name: 'Vlasnici' }).click();
  await page.getByRole('searchbox').fill(email);
  await page.getByRole('link', { name: `Đorđe ${surname}` }).click();
  await page.getByRole('button', { name: 'Pošalji pozivnicu' }).click();
  await expect(page.getByText(`Pozivnica je poslata na ${email}`)).toBeVisible();

  // The owner accepts it on the phone and sees the pet.
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await phone.goto(MOBILE_URL);
  await phone.getByText('Imam pozivnicu').click();
  const visible = (label: string) => phone.getByLabel(label).filter({ visible: true });
  // While the screens change, the email field of the login page can still be found.
  await expect(visible('Kod iz pozivnice')).toBeVisible();
  await expect(visible('Email')).toHaveCount(1);
  await visible('Email').fill(email);
  await visible('Kod iz pozivnice').fill(emailedCode(email));
  await visible('Nova lozinka').fill('Duga-lozinka-1');
  await phone.getByTestId('accept').click();
  await expect(phone.getByText('prihvatite uslove korišćenja')).toBeVisible();
  await phone.getByRole('checkbox').click();
  await phone.getByTestId('accept').click();
  await phone.getByRole('tab', { name: 'Ljubimac' }).click();
  await expect(phone.getByText('Žućko').filter({ visible: true }).first()).toBeVisible();

  // A new address of the pet gives the operator a task.
  await phone.getByText('Izmeni podatke').filter({ visible: true }).click();
  await visible('Adresa na kojoj boravi').fill('Futoška 9, Novi Sad');
  await phone.getByTestId('save').click();
  await expect(phone.getByText('Futoška 9, Novi Sad')).toBeVisible();

  // A photo and a service from the phone.
  const chooser = phone.waitForEvent('filechooser');
  await phone.getByText('Iz galerije').click();
  await (await chooser).setFiles(file);
  await expect(phone.getByLabel('Otvori sliku: bez oznake')).toBeVisible();
  await phone.getByText('Dodaj uslugu').click();
  await visible('Vrsta usluge').click();
  await phone.getByRole('radio', { name: 'Vakcinacija' }).click();
  await visible('Datum').fill('31.02.2026');
  await phone.getByTestId('save').filter({ visible: true }).click();
  await expect(phone.getByText('Unesite ispravan datum.')).toBeVisible();
  await visible('Datum').fill('1.2.2026');
  await phone.getByTestId('save').filter({ visible: true }).click();
  await expect(phone.getByText('01.02.2026.')).toBeVisible();

  // The contact data.
  await phone.getByRole('tab', { name: 'Profil' }).click();
  await expect(phone.getByText('Dodajte osobu koju zovemo')).toBeVisible();
  await phone.getByTestId('account').getByText('Izmeni podatke').click();
  await visible('Ime i prezime rezervnog kontakta').fill('Mila Probić');
  await visible('Telefon rezervnog kontakta').fill('0651234567');
  await phone.getByTestId('save').filter({ visible: true }).click();
  await expect(phone.getByText('Mila Probić')).toBeVisible();
  await phone.close();

  await page.getByRole('link', { name: 'Zadaci' }).click();
  const task = page.locator('section', { hasText: `Vlasnik: Đorđe ${surname}` });
  await expect(task).toContainText('Futoška 9, Novi Sad (ranije Dunavska 1, Novi Sad)');
  await task.getByRole('button', { name: 'Označi kao završeno' }).click();
  await expect(task).toBeHidden();
  await page.getByRole('link', { name: 'Završeni' }).click();
  await expect(task).toBeVisible();
});

test('an admin adds an operator, who sets a password and is then deactivated', async ({
  page,
  browser,
}) => {
  const id = unique();
  const email = `operater-${id}@example.com`;
  await login(page, account('ADMIN'));
  await page.getByRole('link', { name: 'Korisnici' }).click();
  await page.getByRole('link', { name: 'Dodaj zaposlenog' }).click();
  await page.locator('[name=first_name]').fill('Olga');
  await page.locator('[name=last_name]').fill(`Test${id}`);
  await page.locator('[name=phone]').fill('0641234567');
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=role]').selectOption('OPERATOR');
  await page.getByRole('button', { name: 'Sačuvaj korisnika' }).click();
  await page.getByRole('button', { name: 'Pošalji pozivnicu' }).click();
  await expect(page.getByText('Pozivnica je poslata')).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await other.goto('/pozivnica');
  await other.getByLabel('Email').fill(email);
  await other.getByLabel('Kod iz pozivnice').fill(emailedCode(email));
  await other.getByLabel('Nova lozinka').fill('Duga-lozinka-1');
  await other.getByRole('checkbox').check();
  await other.getByRole('button', { name: 'Postavi lozinku' }).click();
  await expect(other.getByText('Lozinka je sačuvana')).toBeVisible();
  await login(other, { email, password: 'Duga-lozinka-1' });
  await expect(other.getByRole('link', { name: 'Zadaci' })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Deaktiviraj nalog' }).click();
  await expect(page.getByText('Deaktiviran', { exact: true })).toBeVisible();
  await other.reload();
  await expect(other.getByRole('heading', { name: 'Prijava na panel' })).toBeVisible();
});

test('vet clinics are added, changed and deleted', async ({ page }) => {
  const name = `Ambulanta ${unique()}`;
  await login(page, account('OPERATOR'));
  // A slow connection: the first list, without the new one, comes after everything else.
  await page.route(
    /\/api\/vet-clinics\?/,
    async (route) => {
      const response = await route.fetch();
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.fulfill({ response }).catch(() => {});
    },
    { times: 1 },
  );
  await page.getByRole('link', { name: 'Veterinar' }).click();
  await page.getByRole('link', { name: 'Dodaj stanicu' }).click();
  await page.locator('[name=name]').fill(name);
  await page.getByRole('button', { name: 'Sačuvaj stanicu' }).click();
  await page.getByRole('link', { name }).click();
  await page.locator('[name=city]').fill('Subotica');
  await page.getByRole('button', { name: 'Sačuvaj stanicu' }).click();
  await expect(page.getByRole('row', { name })).toContainText('Subotica');
  await page.getByRole('link', { name }).click();
  await page.getByRole('button', { name: 'Obriši stanicu' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Obriši stanicu' }).click();
  await expect(page.getByRole('heading', { name: 'Veterinarske stanice' })).toBeVisible();
  await expect(page.getByRole('link', { name })).toBeHidden();
});
