# Otvorena pitanja

Sve što čeka tvoj odgovor, tvoju pripremu ili proveru. Prelazimo ga zajedno na kraju, a pitanja za
fazu 6 je najbolje rešiti pre te faze. Kada je nešto rešeno, seli se u `docs/ODLUKE.md`.

Gde piše „Sada“, sistem već tako radi i može da ostane.

## 1. Odluke koje nedostaju u specifikaciji

| #   | Pitanje                                                                     | Sada                                                     | Predlog                                                                                         |
| --- | --------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1.1 | Da li praćenje staje kada je ugovor SUSPENDED ili ENDED?                    | Ne staje. Praćenje zavisi samo od zadužene ogrlice       | Kod ENDED otvoriti zadatak „Preuzmi ogrlicu“, a praćenje gasi povraćaj. SUSPENDED ne gasi ništa |
| 1.2 | Alarm „Nema GPS lokacije“, kada je ogrlica na mreži, a dugo nema GPS        | Ne postoji. Na mapi piše „Stara lokacija“                | Dodati u fazi 6, srednje ozbiljnosti. Prag od bar 2 sata, jer u kući GPS često ne radi          |
| 1.3 | Koliko sme da traje „Provera lokacije“ kada stižu samo pozicije blizu ivice | Rok od 3 minuta teče i dalje, pa može da se otvori alarm | Ostaviti: bolje lažni alarm nego propušteno bekstvo                                             |
| 1.4 | Šta kada ogrlica koja je na vezi šalje samo neprecizne pozicije             | Ne ulaze u proveru perimetra. Vide se kao „Približno“    | Ostaviti, a pokriva ga 1.2                                                                      |

## 2. Izabrano u fazi 4, potvrdi ili promeni

| #    | Šta                                                                                                  |
| ---- | ---------------------------------------------------------------------------------------------------- |
| 2.1  | Perimetar ne može da se obriše, samo da se zameni novim                                              |
| 2.2  | Vlasnik vidi „Provera lokacije“ čim jedna pozicija bude napolju, ali za to ne dobija obaveštenje     |
| 2.3  | Alarm se zatvara 10 minuta posle povratka i ako se ogrlica u međuvremenu ne javi                     |
| 2.4  | Ponovni izlazak dok je alarm otvoren ne otvara nov alarm, nego se upisuje u isti                     |
| 2.5  | Novi perimetar ne menja stanje ljubimca odmah, nego kada stignu sledeće pozicije                     |
| 2.6  | Zaduženje ili povraćaj ogrlice vraća stanje na „nepoznato“. Otvoren alarm ostaje i zatvara se ručno  |
| 2.7  | Dok je ljubimac napolju ili se proverava, ogrlica koja to podržava šalje lokaciju na 10 sekundi      |
| 2.8  | Upozorenje o lažnim alarmima važi i za mali poligon (površina manja od kruga od 50 m)                |
| 2.9  | Poligon ima najviše 200 tačaka, a krug poluprečnik od 30 m do 10 km. Tolerancija je od 0 do 100 m    |
| 2.10 | Pragovi (3 minuta, 10 minuta, 15 m, 30 m) menjaju se samo u bazi. Ekran „Podešavanja“ stiže u fazi 7 |

## 3. Izabrano u fazi 5, potvrdi ili promeni

| #    | Šta                                                                                                                         |
| ---- | --------------------------------------------------------------------------------------------------------------------------- |
| 3.1  | Vlasnikova pauza traje najviše 12 h od početka, i sa produžavanjem. Duže samo zaposleni, po 12 h                            |
| 3.2  | Dok je ljubimac prijavljen kao nestao, važi samo taj alarm, a ne i alarmi za perimetar                                      |
| 3.3  | Izveštaj u PDF-u pravi samo zaposleni. Da li da ga dobije i vlasnik, u aplikaciji?                                          |
| 3.4  | Izveštaj sadrži kretanje od 24 h pre nego što je ljubimac poslednji put viđen, telefon i adresu vlasnika i rezervni kontakt |
| 3.5  | Vlasnik može sam da zatvori prijavu nestanka. Kradljivac sa njegovim telefonom bi to takođe mogao                           |
| 3.6  | Pauza može da se započne i kada je ljubimac već napolju. Time se zatvara otvoren alarm za izlazak                           |
| 3.7  | Pauziranje ne traži lozinku ni otisak prsta. Zaštita je potvrda na sve uređaje vlasnika, a ona stiže u fazi 6               |
| 3.8  | Ljubimcu bez ogrlice pauza se po isteku samo ukida, bez podsetnika i alarma                                                 |
| 3.9  | Prijava nestanka može samo za ljubimca sa statusom „Aktivan“                                                                |
| 3.10 | Operater može da pauzira perimetar i sa telefona, a ne samo iz panela                                                       |

## 4. Predlozi za fazu 6 (obaveštenja, pozivi, eskalacija)

| #   | Predlog                                                                                                   |
| --- | --------------------------------------------------------------------------------------------------------- |
| 4.1 | Ponovni izlazak dok je alarm otvoren ponovo pokreće eskalaciju                                            |
| 4.2 | Provera posle 15 minuta važi i kada alarm preuzme operater                                                |
| 4.3 | Alarm za predugu šetnju (WALK_OVERDUE) se eskalira pozivom                                                |
| 4.4 | Jedan niz poziva po ljubimcu, i kada ima više kritičnih alarma                                            |
| 4.5 | Baterija na 10% podiže ozbiljnost postojećeg alarma umesto da otvori novi                                 |
| 4.6 | Kada alarm preuzme rezervni kontakt, pitanje posle 15 minuta ide vlasniku, pa operateru                   |
| 4.7 | Pozivi na 10 minuta traju sat vremena računato od +17 min                                                 |
| 4.8 | Potvrda svake pauze, podsetnik posle šetnje i „Perimetar je ponovo aktivan“ stižu na sve uređaje vlasnika |

## 5. Šta pripremaš ti

Isto kao u poglavlju 13 specifikacije. Neke stvari traju nedeljama, pa ih počni ranije.

| #   | Šta                                                              | Potrebno za                                  |
| --- | ---------------------------------------------------------------- | -------------------------------------------- |
| 5.1 | Google Cloud projekat, tri ključa za mape i ograničenje troška   | Satelitski prikaz i mape na Android telefonu |
| 5.2 | Apple Developer nalog i Google Play nalog, najbolje na firmu     | Instalacija na iPhone, objava                |
| 5.3 | Zahtev Apple-u za Critical Alerts                                | Faza 6: alarm koji zvoni i u tihom režimu    |
| 5.4 | Firebase projekat                                                | Faza 6: obaveštenja na Androidu              |
| 5.5 | Nalog za pozive i SMS, i registracija imena pošiljaoca za Srbiju | Faza 6                                       |
| 5.6 | Politika privatnosti na javnoj adresi                            | Faza 7                                       |
| 5.7 | Domen i server u EU                                              | Faza 7                                       |
| 5.8 | Prva prava ogrlica i SIM kartica                                 | Faza 8                                       |
| 5.9 | Lični Google Play nalog: 12 testera tokom 14 dana u nizu         | Objava, samo ako nalog nije na firmu         |

## 6. Nije provereno

Ovo ne može da se proveri u okruženju u kom se piše kod.

| #   | Šta                                                                           | Kako se proverava                   |
| --- | ----------------------------------------------------------------------------- | ----------------------------------- |
| 6.1 | Aplikacija na pravom telefonu, uključujući crtanje perimetra na njegovoj mapi | `docs/TESTIRANJE.md`, koraci T1–T13 |
| 6.2 | Google mape sa pravim ključem: marker, satelit, prevlačenje tačaka perimetra  | Kada stigne 5.1, koraci S1–S9       |
| 6.3 | Pravljenje aplikacije kroz EAS                                                | `docs/TELEFON.md`                   |
| 6.4 | Pokretanje kroz GitHub Codespaces                                             | Početak fajla `docs/TESTIRANJE.md`  |
| 6.5 | Češće slanje na pravoj ogrlici (simulator ne prima komande)                   | Faza 8                              |

## 7. Ostavljeno za kasnije faze

- Faza 7: Traccar nema podešavanje koje briše stare pozicije, pa brisanje posle isteka roka mora da
  obuhvati i njegovu bazu.
- Faza 7: OpenStreetMap je samo za razvoj. Za rad sa korisnicima potrebni su Google ključevi.
