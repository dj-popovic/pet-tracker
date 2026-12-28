# Objava aplikacije: TestFlight i Google Play

Ništa odavde nije urađeno, jer traži naloge koji se plaćaju. Aplikacija i server su pripremljeni.
Pravila prodavnica su proverena 28.12.2026; pre objave ih pogledaj ponovo.

## Pre prve objave

- Server na pravom domenu (`docs/SERVER.md`) i pravi pozivi i obaveštenja. Aplikacija koja obećava
  alarm, a ne zvoni, ne treba da ide korisnicima.
- Google ključevi za mape (`docs/TELEFON.md`).
- Politika privatnosti: popuni delove u zagradama u `panel/src/pages/PrivacyPage.tsx`, posle pregleda
  pravnika. Adresa je `https://DOMEN/privatnost`.
- Ikona, početna slika i slike ekrana. Sadašnja ikona je privremena.
- Potvrdi ime aplikacije i paket `rs.pettracker.app`. Posle objave paket ne može da se promeni.

Adresa servera se upisuje u aplikaciju pri pravljenju:

```bash
cd mobile
npx eas-cli@latest env:create --environment production --visibility plaintext --name EXPO_PUBLIC_API_URL --value https://panel.primer.rs
```

Broj verzije je u `mobile/app.json` (`version`). Povećaj ga pri svakoj objavi, jer ga server poredi sa
najstarijom dozvoljenom.

## Probni nalog za pregled

Oba pregleda traže nalog kojim mogu da uđu. Vlasnici ga dobijaju samo pozivnicom, pa ga pripremi ti:

1. Na serveru napravi vlasnika „Pregled“ sa ljubimcem, perimetrom i simuliranom ogrlicom.
2. Prihvati pozivnicu i sačuvaj lozinku. Vlasnici nemaju dvostruku prijavu, pa pregledač neće zapeti.
3. Dok pregled traje, simulator mora da šalje lokacije. Port simulatora je na serveru zatvoren, pa se
   za to pravi poseban, probni server.
4. U napomeni napiši (na engleskom) da je usluga samo za korisnike sa ogrlicom i ugovorom, i kako se
   izaziva alarm: Profil → Isprobaj alarm.

## Apple (TestFlight)

1. Apple Developer nalog, najbolje na firmu.
2. App Store Connect: nova aplikacija sa paketom `rs.pettracker.app`.
3. Pravljenje i slanje:

```bash
npx eas-cli@latest build --profile production --platform ios
```

```bash
npx eas-cli@latest submit --platform ios
```

4. TestFlight: do 100 internih testera, članova tima. Spoljnih može do 10.000, ali prvu verziju Apple
   prvo pregleda.
5. **Critical Alerts** (zvuk i u tihom režimu) traže posebnu dozvolu. Zahtev podnesi ranije.

Apple traži da se brisanje naloga pokrene u samoj aplikaciji. Imamo ga: Profil → Obriši nalog.
Ručna obrada je dozvoljena ako ne traje predugo, ali korisnik ne sme da bude primoran da zove ili piše.
Zato aplikacija prima zahtev, a mi zovemo vlasnika zbog ogrlice.

## Google Play

1. Play Console nalog, najbolje na firmu.
2. **Lični nalog** otvoren posle 13.11.2023. mora prvo da ima zatvoreni test: najmanje 12 testera koji
   su prijavljeni 14 dana u nizu. Pozovi ih više, jer se onaj ko odustane ne računa.
3. Napravi aplikaciju u konzoli, dodaj servisni ključ, pa:

```bash
npx eas-cli@latest build --profile production --platform android
```

```bash
npx eas-cli@latest submit --platform android
```

4. Data safety obrazac traži i javnu adresu za brisanje naloga: `https://DOMEN/privatnost#brisanje`.

## Šta prijaviti o podacima

Važi za Apple „App Privacy“ i Google „Data safety“. Ništa se ne koristi za reklame ni za praćenje.

| Podatak                             | Prikuplja se | Vezan za korisnika | Zašto                                  |
| ----------------------------------- | ------------ | ------------------ | -------------------------------------- |
| Ime, email, telefon, adresa         | Da           | Da                 | Nalog i pozivi zbog alarma             |
| Precizna lokacija (ogrlica)         | Da           | Da                 | Glavna funkcija                        |
| Lokacija telefona                   | Ne           | –                  | Ostaje na telefonu, za „Moja lokacija“ |
| Slike ljubimca                      | Da           | Da                 | Potraga                                |
| Zdravstveni podaci ljubimca         | Da           | Da                 | Nisu zdravstveni podaci čoveka         |
| Prijave i IP adresa                 | Da           | Da                 | Bezbednost                             |
| Zvuk, kontakti, podaci o korišćenju | Ne           | –                  |                                        |

Izvori: [Google, zatvoreni test](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en),
[Google, brisanje naloga](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en),
[Apple, brisanje naloga](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/),
[Apple, TestFlight](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/),
[Expo, slanje na Google Play](https://docs.expo.dev/submit/android/).
