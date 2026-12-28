# Aplikacija na telefonu

Server mora da radi na računaru (`docker compose up -d --build --wait`), a telefon da bude na
istoj Wi-Fi mreži. Adresu servera aplikacija pronalazi sama.

## 1. Jednom: razvojna verzija aplikacije

Potreban je besplatan nalog na expo.dev.

```bash
cd mobile
npx eas-cli@latest login
npx eas-cli@latest init
```

Android (daje APK koji se otvori na telefonu):

```bash
npx eas-cli@latest build --profile development --platform android
```

iPhone (potreban je plaćen Apple Developer nalog):

```bash
npx eas-cli@latest device:create
npx eas-cli@latest build --profile development --platform ios
```

Novu verziju treba napraviti samo kada se doda paket sa nativnim kodom ili promeni ključ za mape.
Faza 3 je dodala mape i lokaciju telefona, pa ranije verzije više nisu dovoljne.

### Ključevi za Google mape

Potrebni su pre pravljenja verzije za Android. iPhone bez ključa koristi Apple mape.

1. Na console.cloud.google.com napravi projekat, poveži naplatu i uključi **Maps SDK for Android**,
   **Maps SDK for iOS** i **Maps JavaScript API** (za panel).
2. Napravi tri odvojena ključa i svaki ograniči:
   - Android: paket `rs.pettracker.app` i SHA-1 potpis (`npx eas-cli@latest credentials`);
   - iPhone: bundle ID `rs.pettracker.app`;
   - panel: adresa panela, na primer `http://localhost:8090/*`.
3. Ključeve za telefon upiši kao EAS promenljive, za okruženje `development`:

```bash
npx eas-cli@latest env:create --environment development --visibility sensitive --name GOOGLE_MAPS_ANDROID_KEY
```

```bash
npx eas-cli@latest env:create --environment development --visibility sensitive --name GOOGLE_MAPS_IOS_KEY
```

4. Iste promenljive moraju da postoje i na računaru kada se pokreće `pnpm --filter mobile start`:
   upiši ih u `mobile/.env`.
5. Ključ za panel upiši u `.env` u korenu projekta (`GOOGLE_MAPS_PANEL_KEY`), pa pokreni
   `docker compose up -d --build panel`.

## 2. Svaki put

```bash
pnpm --filter mobile start
```

Skeniraj QR kod telefonom. Prijavi se nalogom iz `docker compose exec api python -m app.seed`:
vlasnik vidi Početnu, a operater i admin Alarme.

## Ako prijava javlja „Nema veze sa serverom“

1. Otvori na telefonu `http://ADRESA-RACUNARA:8090/health`. Ako se ne otvara, zaštitni zid na
   računaru blokira port 8090 ili telefon nije na istoj mreži.
2. Ako je server na drugoj adresi, upiši je u `mobile/.env` (primer je u `.env.example`) i ponovo
   pokreni `pnpm --filter mobile start`.
