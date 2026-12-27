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

Novu verziju treba napraviti samo kada se doda paket sa nativnim kodom. Faza 2 je dodala kameru i
galeriju, pa verzija iz faze 1 više nije dovoljna.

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
