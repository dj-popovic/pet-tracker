# Otvorena pitanja

Sve što čeka tvoj odgovor, tvoju pripremu ili proveru. Prelazimo ga zajedno na kraju. Kada je nešto
rešeno, seli se u `docs/ODLUKE.md`.

Gde piše „Sada“, sistem već tako radi i može da ostane.

## 1. Odluke koje nedostaju u specifikaciji

| #   | Pitanje                                                                     | Sada                                                     | Predlog                                                                                         |
| --- | --------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1.1 | Da li praćenje staje kada je ugovor SUSPENDED ili ENDED?                    | Ne staje. Praćenje zavisi samo od zadužene ogrlice       | Kod ENDED otvoriti zadatak „Preuzmi ogrlicu“, a praćenje gasi povraćaj. SUSPENDED ne gasi ništa |
| 1.2 | Alarm „Nema GPS lokacije“, kada je ogrlica na mreži, a dugo nema GPS        | Ne postoji. Na mapi piše „Stara lokacija“                | Dodati, srednje ozbiljnosti. Prag od bar 2 sata, jer u kući GPS često ne radi                   |
| 1.3 | Koliko sme da traje „Provera lokacije“ kada stižu samo pozicije blizu ivice | Rok od 3 minuta teče i dalje, pa može da se otvori alarm | Ostaviti: bolje lažni alarm nego propušteno bekstvo                                             |
| 1.4 | Šta kada ogrlica koja je na vezi šalje samo neprecizne pozicije             | Ne ulaze u proveru perimetra. Vide se kao „Približno“    | Ostaviti, a pokriva ga 1.2                                                                      |

## 2. Izabrano u fazi 4, potvrdi ili promeni

| #    | Šta                                                                                                 |
| ---- | --------------------------------------------------------------------------------------------------- |
| 2.1  | Perimetar ne može da se obriše, samo da se zameni novim                                             |
| 2.2  | Vlasnik vidi „Provera lokacije“ čim jedna pozicija bude napolju, ali za to ne dobija obaveštenje    |
| 2.3  | Alarm se zatvara 10 minuta posle povratka i ako se ogrlica u međuvremenu ne javi                    |
| 2.4  | Ponovni izlazak dok je alarm otvoren ne otvara nov alarm, nego se upisuje u isti                    |
| 2.5  | Novi perimetar ne menja stanje ljubimca odmah, nego kada stignu sledeće pozicije                    |
| 2.6  | Zaduženje ili povraćaj ogrlice vraća stanje na „nepoznato“. Otvoren alarm ostaje i zatvara se ručno |
| 2.7  | Dok je ljubimac napolju ili se proverava, ogrlica koja to podržava šalje lokaciju na 10 sekundi     |
| 2.8  | Upozorenje o lažnim alarmima važi i za mali poligon (površina manja od kruga od 50 m)               |
| 2.9  | Poligon ima najviše 200 tačaka, a krug poluprečnik od 30 m do 10 km. Tolerancija je od 0 do 100 m   |
| 2.10 | Pragovi (3 minuta, 10 minuta, 15 m, 30 m) menjaju se na panelu, Podešavanja (urađeno u fazi 7)      |

## 3. Izabrano u fazi 5, potvrdi ili promeni

| #    | Šta                                                                                                                         |
| ---- | --------------------------------------------------------------------------------------------------------------------------- |
| 3.1  | Vlasnikova pauza traje najviše 12 h od početka, i sa produžavanjem. Duže samo zaposleni, po 12 h                            |
| 3.2  | Dok je ljubimac prijavljen kao nestao, važi samo taj alarm, a ne i alarmi za perimetar                                      |
| 3.3  | Izveštaj u PDF-u pravi samo zaposleni. Da li da ga dobije i vlasnik, u aplikaciji?                                          |
| 3.4  | Izveštaj sadrži kretanje od 24 h pre nego što je ljubimac poslednji put viđen, telefon i adresu vlasnika i rezervni kontakt |
| 3.5  | Vlasnik može sam da zatvori prijavu nestanka. Kradljivac sa njegovim telefonom bi to takođe mogao                           |
| 3.6  | Pauza može da se započne i kada je ljubimac već napolju. Time se zatvara otvoren alarm za izlazak                           |
| 3.7  | Pauziranje ne traži lozinku ni otisak prsta. Zaštita je potvrda na sve uređaje vlasnika, za sada simulirana                 |
| 3.8  | Ljubimcu bez ogrlice pauza se po isteku samo ukida, bez podsetnika i alarma                                                 |
| 3.9  | Prijava nestanka može samo za ljubimca sa statusom „Aktivan“                                                                |
| 3.10 | Operater može da pauzira perimetar i sa telefona, a ne samo iz panela                                                       |

## 4. Faza 6: od probne do finalne verzije

### Pitanja

| #   | Pitanje                                                                | Sada                                    |
| --- | ---------------------------------------------------------------------- | --------------------------------------- |
| 4.1 | Da li i operatera pitati posle 15 minuta da li mu treba pomoć?         | Ne. Pita se samo vlasnik                |
| 4.2 | Da li alarm za predugu šetnju da se eskalira pozivom?                  | Ne, samo obaveštenje                    |
| 4.3 | Jedan niz poziva po ljubimcu i kada ima više kritičnih alarma?         | Svaki alarm ima svoj niz                |
| 4.4 | Pitanje posle 15 min kada alarm preuzme rezervni kontakt: ko odgovara? | Vlasnik, pa dežurni operater            |
| 4.5 | Koji provajder poziva i SMS poruka?                                    | Nijedan. Odluka je tvoja, uz cene ispod |
| 4.6 | Koliki je dnevni limit troška za poruke, i ko dobija upozorenje?       | Nema ga, jer se ništa ne plaća          |

### Cene

Provereno 28.12.2026. pretragom, bez otvaranja naloga. Pre izbora ih potvrdi kod provajdera.

| Šta                         | Cena                                                                             | Izvor                                                                                    |
| --------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Twilio, poziv na mobilni    | 0,8211 USD/min, na fiksni 0,597. Provera sekretarice 0,0075                      | https://www.twilio.com/en-us/voice/pricing/rs                                            |
| Twilio, SMS                 | oko 0,41 USD po poruci                                                           | https://www.twilio.com/en-us/sms/pricing/rs                                              |
| Infobip, poziv              | 0,578 EUR/min                                                                    | https://www.infobip.com/voice/pricing                                                    |
| Infobip, SMS                | Za Srbiju nije nađena                                                            | https://www.infobip.com/sms/pricing                                                      |
| Apple Developer             | 99 USD godišnje                                                                  | https://developer.apple.com/programs/whats-included/                                     |
| Google Play                 | 25 USD jednom (posredan izvor)                                                   | https://capgo.app/blog/how-to-create-apple-developer-and-google-play-developer-accounts/ |
| Expo, pravljenje aplikacije | Besplatno do 15 Android i 15 iOS mesečno, pa od 19 USD                           | https://expo.dev/pricing                                                                 |
| Google mape                 | Panel: 10.000 otvaranja mesečno besplatno, pa 7 USD na 1.000. Telefon: besplatno | https://developers.google.com/maps/billing-and-pricing/pricing                           |
| Server (Hetzner, 4–8 GB)    | oko 20 do 36 EUR mesečno bez PDV-a. Jeftiniji često nije dostupan                | https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/                              |

Nije potvrđeno: da li provajder ima srpski broj za prikaz, da li glas čita srpski, koliko košta
registracija imena pošiljaoca i da li su obaveštenja preko servisa Expo besplatna.

### Šta finalna verzija dodaje

- Prava obaveštenja, koja zvone i kada je aplikacija zatvorena: `expo-notifications`, tabela
  `mobile_devices`, provera isporuke, gašenje obaveštenja pri odjavi na tom telefonu.
- Pravi pozivi i SMS poruke, provera potpisa provajdera i prepoznavanje govorne pošte.
- Dnevni limit troška sa upozorenjem administratoru, i mejl kao dodatni kanal.
- Link iz SMS-a koji radi i kada aplikacija nije instalirana (traži domen).

## 5. Faza 7

### Za pravnika

| #   | Pitanje                                                                                   | Sada                                            |
| --- | ----------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 5.1 | Koliko dugo se čuvaju ugovori i računi, i da li moraju da ostanu posle brisanja vlasnika? | Brisanje briše i ugovore                        |
| 5.2 | Da li se podaci o ukradenom ljubimcu brišu na zahtev i kada je slučaj u policiji?         | Brišu se. Administrator može prvo da ih preuzme |
| 5.3 | Koliko dugo se čuva audit log?                                                            | Zauvek                                          |
| 5.4 | Da li vlasnik u izvozu dobija i internu belešku zaposlenih o sebi?                        | Ne dobija je                                    |
| 5.5 | Tekst politike privatnosti i uslova korišćenja                                            | Nacrt na `/privatnost`. Uslovi nisu napisani    |

### Izabrano, potvrdi ili promeni

| #    | Šta                                                                          |
| ---- | ---------------------------------------------------------------------------- |
| 5.6  | Nema rezervnih kodova za dvostruku prijavu. Poništava je drugi administrator |
| 5.7  | Dvostruka prijava važi i kada se zaposleni prijavi na telefonu               |
| 5.8  | Vlasnik ne preuzima izvoz sam. Administrator mu ga šalje, u roku od 30 dana  |
| 5.9  | Brisanje čeka povraćaj ogrlice, a zahtev potvrđuje lozinka                   |
| 5.10 | Rezervne kopije se čuvaju 14 dana, pa obrisani podaci u njima ostaju toliko  |

### Potrebno za pravi rad

- Slanje pravih mejlova: pozivnice i kodovi se sada samo ispisuju na serveru.
- Kopija van servera i spoljni servis za nadzor (`docs/SERVER.md`, delovi 3 i 4).

## 6. Šta pripremaš ti

Isto kao u poglavlju 13 specifikacije. Neke stvari traju nedeljama, pa ih počni ranije.

| #   | Šta                                                              | Potrebno za                                   |
| --- | ---------------------------------------------------------------- | --------------------------------------------- |
| 6.1 | Google Cloud projekat, tri ključa za mape i ograničenje troška   | Satelitski prikaz i mape na Android telefonu  |
| 6.2 | Apple Developer nalog i Google Play nalog, najbolje na firmu     | Instalacija na iPhone, objava                 |
| 6.3 | Zahtev Apple-u za Critical Alerts                                | Finalna verzija: alarm zvoni i u tihom režimu |
| 6.4 | Firebase projekat                                                | Finalna verzija: obaveštenja na Androidu      |
| 6.5 | Nalog za pozive i SMS, i registracija imena pošiljaoca za Srbiju | Finalna verzija: pozivi i SMS                 |
| 6.6 | Pravnik za politiku privatnosti i uslove korišćenja              | Objava, uz pitanja 5.1–5.5                    |
| 6.7 | Domen i server u EU                                              | Puštanje u rad, `docs/SERVER.md`              |
| 6.8 | Prva prava ogrlica i SIM kartica (`docs/OGRLICA.md`)             | 14 dana probe na terenu                       |
| 6.9 | Lični Google Play nalog: 12 testera tokom 14 dana u nizu         | Objava, samo ako nalog nije na firmu          |

## 7. Nije provereno

Ovo ne može da se proveri u okruženju u kom se piše kod.

| #   | Šta                                                                           | Kako se proverava                   |
| --- | ----------------------------------------------------------------------------- | ----------------------------------- |
| 7.1 | Aplikacija na pravom telefonu, uključujući crtanje perimetra na njegovoj mapi | `docs/TESTIRANJE.md`, koraci T1–T13 |
| 7.2 | Google mape sa pravim ključem: marker, satelit, prevlačenje tačaka perimetra  | Kada stigne 6.1, koraci S1–S9       |
| 7.3 | Pravljenje aplikacije kroz EAS                                                | `docs/TELEFON.md`                   |
| 7.4 | Pokretanje kroz GitHub Codespaces                                             | Početak fajla `docs/TESTIRANJE.md`  |
| 7.5 | Komande, senzor skidanja, tačnost i baterija prave ogrlice                    | `docs/OGRLICA.md`, delovi 3 i 5     |
| 7.6 | HTTPS sertifikat na pravom domenu i rad na pravom serveru                     | `docs/SERVER.md`, deo 2             |
| 7.7 | Objava u prodavnicama                                                         | `docs/PRODAVNICE.md`                |

## 8. Faza 8: prava ogrlica

| #   | Pitanje                                             | Sada                                  | Predlog                                                                                |
| --- | --------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------- |
| 8.1 | Koju ogrlicu kupiti za probu?                       | Nijedna nije kupljena                 | Jedan TK911 Pro 4G za psa, ako prodavac potvrdi da nema mikrofon                       |
| 8.2 | Koju ogrlicu za mačke i male pse?                   | Nije nađena                           | Posle probe sa psom. Laki modeli traže LTE-M mrežu, pa pitati operatere                |
| 8.3 | Koji operater za SIM kartice, i po kojoj ceni?      | Cene nisu nađene                      | Tražiti ponudu za kartice za uređaje od mts, Yettel i A1                               |
| 8.4 | Koliko lažnih i propuštenih alarma je prihvatljivo? | Specifikacija ne kaže                 | `docs/OGRLICA.md`, „Kada je dobro“                                                     |
| 8.5 | Da li se alarm „Skinuta ogrlica“ nekad zatvara sam? | Ne, zatvara ga čovek                  | Ostaviti: sistem ne zna da li je ogrlica opet na ljubimcu                              |
| 8.6 | Skidanje ogrlice tokom šetnje ili pauze             | Otvara kritičan alarm, kao i kod kuće | Ostaviti, jer kradljivac može da je skine baš u šetnji. Proveriti u probi koliko smeta |

## 9. Ostavljeno za kasnije

- OpenStreetMap je samo za razvoj. Za rad sa korisnicima potrebni su Google ključevi.
