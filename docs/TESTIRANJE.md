# Testiranje korak po korak

Pokriva faze 1–8.

Idi redom: koraci koriste podatke iz prethodnih. Svaki red ima šta radiš i šta mora da se desi. Ako
se desi nešto drugo, zapiši broj koraka i napravi snimak ekrana.

## Pokretanje bez instalacije (GitHub Codespaces)

1. Na GitHub strani projekta: **Code → Codespaces → Create codespace on main**.
2. Sačekaj da u terminalu piše „Spremno“. Prvi put traje nekoliko minuta.
3. U kartici **Ports** otvori **Panel** (8090) i **Mobilna aplikacija** (8091). Linkove vidiš samo
   ti.
4. Na telefonu otvori **samo** link za Mobilnu aplikaciju (u adresi piše `-8091`). Prvo traži prijavu
   na tvoj GitHub nalog. Ako se posle prijave kao vlasnik pojavi „Panel je samo za zaposlene“, otvoren
   je pogrešan link, onaj sa `-8090`.
5. GitHub prijava za ove linkove ističe posle 3 sata. Ako tada sve počne da javlja grešku, osveži
   stranu.
6. Novu verziju preuzimaš u terminalu: `git pull && bash .devcontainer/start.sh`, pa osveži strane.
7. Kada završiš: **Code → Codespaces → Stop codespace**, da ne troši besplatne sate.

## Pokretanje na računaru

Potrebni su Docker i Python 3.

```bash
python3 tools/init_env.py
docker compose --profile demo up -d --build --wait
```

Panel je na http://localhost:8090, a mobilna aplikacija na http://localhost:8091.

## Nalozi i kodovi

Ako prijava posle mnogo pokušaja javi da ih je previše, sačekaj 15 minuta. To je zaštita, a ne greška.

Ispisuje naloge sa novim lozinkama. Podatke ne menja, pa može da se pokrene kad god zatreba:

```bash
docker compose exec api python -m app.seed
```

Mejlovi se u razvoju ne šalju. Ovde se vide pozivnice i kodovi za lozinku:

```bash
python3 tools/emails.py
```

Mobilnu aplikaciju otvori u **privatnom prozoru**, da bude odvojena od panela. Za izgled telefona
pritisni F12, pa ikonu telefona.

## A. Prijava

| #   | Šta radiš                                                     | Šta mora da se desi                                  |
| --- | ------------------------------------------------------------- | ---------------------------------------------------- |
| A1  | Panel: prijavi se kao admin sa pogrešnom lozinkom             | „Pogrešan email ili lozinka“                         |
| A2  | Panel: prijavi se kao admin                                   | Vidiš meni i deo „Administracija“                    |
| A3  | Osveži stranu                                                 | I dalje si prijavljen                                |
| A4  | Odjavi se, pa se prijavi kao operater                         | Nema dela „Administracija“                           |
| A5  | Odjavi se, pa se prijavi kao vlasnik                          | „Panel je samo za zaposlene“                         |
| A6  | „Zaboravljena lozinka?“, unesi email admina, pa kod i lozinku | Prijava radi samo sa novom lozinkom                  |
| A7  | Upiši isti kod još jednom                                     | Kod se odbija                                        |
| A8  | Mobilna: prijavi se kao vlasnik                               | Početna, Istorija, Ljubimac, Profil                  |
| A9  | Mobilna: odjavi se, pa se prijavi kao operater                | Alarmi, Mapa, Dežurstvo, Nalog                       |
| A10 | Šest puta zaredom pogreši lozinku za `vlasnik5`               | Prijava je blokirana na 15 minuta, drugi nalozi rade |

## B. Vlasnici (panel, operater)

| #   | Šta radiš                                           | Šta mora da se desi                                     |
| --- | --------------------------------------------------- | ------------------------------------------------------- |
| B1  | Vlasnici → Dodaj vlasnika → sačuvaj praznu formu    | Poruke stoje pored obaveznih polja                      |
| B2  | Popuni sve, a za telefon upiši `123`                | „Broj telefona nije ispravan“, ostalo je ostalo upisano |
| B3  | Telefon `064/123-45-67`, sačuvaj                    | Otvara se vlasnik, telefon je `+381641234567`           |
| B4  | Dodaj drugog vlasnika sa istim emailom              | „Već postoji nalog sa ovim emailom“                     |
| B5  | U pretragu upiši ime bez kvačica, na primer `saric` | Nalazi „Šarić“                                          |
| B6  | Traži nešto što ne postoji                          | Poruka da nema rezultata                                |
| B7  | Izmeni podatke → upiši internu napomenu             | Napomena se vidi u panelu                               |

## C. Ljubimci (panel, operater)

| #   | Šta radiš                                    | Šta mora da se desi                           |
| --- | -------------------------------------------- | --------------------------------------------- |
| C1  | Kod svog vlasnika: Dodaj ljubimca            | Adresa boravka je već upisana                 |
| C2  | Bez datuma rođenja, približna starost `2,5`  | Na strani piše „oko 2 godine i 6 meseci“      |
| C3  | Ima mikročip → broj od 5 cifara              | „Broj mora da ima tačno 15 cifara“            |
| C4  | Broj od 15 cifara koji ne počinje sa 688     | Upozorenje, ali čuvanje radi                  |
| C5  | Drugi ljubimac sa istim brojem čipa          | „Ovaj broj mikročipa je već upisan“           |
| C6  | „Vakcina važi do“ za deset dana              | Podsetnik na vrhu strane                      |
| C7  | „Vakcina važi do“ u prošlosti                | Podsetnik kaže koliko dana kasni              |
| C8  | „Može da ujede“ = Da                         | Crveno upozorenje na strani                   |
| C9  | Otvori ljubimca bez slike                    | Napomena da treba slika cele životinje        |
| C10 | Dodaj sliku, označi „Cela životinja“         | Napomena nestaje                              |
| C11 | Dodaj drugu sliku → Postavi kao glavnu       | Ona se vidi i u listi ljubimaca               |
| C12 | Pokušaj da dodaš PDF (izaberi „Svi fajlovi“) | „Slika mora da bude JPEG, PNG ili WebP“       |
| C13 | Obriši sliku                                 | Prvo pitanje, pa brisanje                     |
| C14 | Izmeni podatke → Status „Neaktivan“          | Status se menja. „Nestao“ ne postoji u izboru |

## D. Veterinarske stanice i usluge

| #   | Šta radiš                                           | Šta mora da se desi                           |
| --- | --------------------------------------------------- | --------------------------------------------- |
| D1  | Panel: dodaj stanicu, pa joj promeni mesto          | Promena je u listi                            |
| D2  | Izaberi tu stanicu kod svog ljubimca                | Vidi se na strani ljubimca                    |
| D3  | Pokušaj da obrišeš tu stanicu                       | „Stanica je upisana kod ljubimaca ili usluga“ |
| D4  | Dodaj stanicu koju niko ne koristi i obriši je      | Pitanje, pa brisanje                          |
| D5  | Ljubimac → Dodaj uslugu → datum `31.02.2026`        | „Unesite ispravan datum“                      |
| D6  | Čišćenje od parazita, danas, sledeći put za 20 dana | Usluga je u listi, a podsetnik na vrhu        |
| D7  | Dodaj uslugu sa datumom u budućnosti                | „Datum ne može da bude u budućnosti“          |
| D8  | Izmeni uslugu, pa je obriši                         | Promena se vidi, a posle brisanja je nema     |

## E. Pozivnica i vlasnik u aplikaciji

| #   | Šta radiš                                                | Šta mora da se desi                                   |
| --- | -------------------------------------------------------- | ----------------------------------------------------- |
| E1  | Panel, svoj vlasnik: Pošalji pozivnicu                   | „Pozivnica je poslata“ i rok od 7 dana                |
| E2  | Pošalji novu pozivnicu                                   | Stari kod prestaje da važi                            |
| E3  | Mobilna: Imam pozivnicu → stari kod                      | Kod se odbija                                         |
| E4  | Novi kod, bez kvačice za uslove                          | Traži da prihvatiš uslove                             |
| E5  | Novi kod, kvačica, lozinka od najmanje 10 znakova        | Odmah si prijavljen                                   |
| E6  | Panel: osveži vlasnika                                   | „Nalog aktivan“, dugmeta za pozivnicu nema            |
| E7  | Mobilna → Ljubimac                                       | Vidiš samo svog ljubimca                              |
| E8  | Izmeni podatke → promeni boju → Sačuvaj                  | Promena je i u panelu posle osvežavanja               |
| E9  | Iz galerije → izaberi sliku → otvori je → označi         | Slika i oznaka su i u panelu                          |
| E10 | Dodaj uslugu, izmeni je, obriši                          | Isto kao u panelu                                     |
| E11 | Profil → Izmeni podatke → rezervni kontakt               | Vidi se na profilu i u panelu                         |
| E12 | Prijavi se kao `vlasnik1`                                | Lista sa dva ljubimca, Mica i Reks                    |
| E13 | Kao `vlasnik2` upiši adresu Reksove strane iz koraka E12 | „Traženi podatak ne postoji“ i nijedan Reksov podatak |

Za E13 otvori Reksa kao `vlasnik1`, kopiraj adresu iz pretraživača, odjavi se, prijavi se kao
`vlasnik2`, pa nalepi adresu.

## F. Zadaci

| #   | Šta radiš                                          | Šta mora da se desi                                      |
| --- | -------------------------------------------------- | -------------------------------------------------------- |
| F1  | Mobilna, vlasnik: promeni „Adresa na kojoj boravi“ | Panel → Zadaci: „Proveri perimetar“, stara i nova adresa |
| F2  | Promeni adresu još jednom                          | Druga promena je u istom zadatku                         |
| F3  | Profil: promeni svoju adresu                       | I ta promena je u zadatku                                |
| F4  | Panel: Označi kao završeno                         | Zadatak je u „Završeni“, sa imenom i vremenom            |

## G. Korisnici (panel, admin)

| #   | Šta radiš                                                   | Šta mora da se desi                     |
| --- | ----------------------------------------------------------- | --------------------------------------- |
| G1  | Korisnici → Dodaj zaposlenog → Operater → pošalji pozivnicu | „Pozivnica je poslata“                  |
| G2  | U privatnom prozoru: panel → Imam pozivnicu → kod i lozinka | Vraća na prijavu, nova lozinka radi     |
| G3  | Admin: Deaktiviraj nalog tog operatera                      | Operater je odjavljen čim osveži stranu |
| G4  | Aktiviraj nalog                                             | Operater može ponovo da se prijavi      |
| G5  | Otvori svoj nalog                                           | Nema dugmeta za deaktiviranje           |
| G6  | Deaktiviraj `vlasnik3` dok je prijavljen u mobilnoj         | Aplikacija ga vraća na prijavu          |

## P. Praćenje

Ogrlicu glumi simulator. Pokreće se na računaru na kom radi server (u Codespaces u terminalu):

```bash
cd tools
python3 -m simulator --imei 000000000000001 --scenario walk
```

Zaustavlja se sa Ctrl+C. Uređaji od `000000000000001` do `000000000000008` pripadaju probnim
ljubimcima, redom: Reks, Mica, Bela, Luna, Garfild, Žuća, Bobi, Đina. `--imei all` pokreće sve.

`--speed 60` odradi šetnju 60 puta brže, ali ona tada počinje u prošlosti i završava se sada. Zato
brzu šetnju za isti uređaj ne ponavljaj odmah: dva traga bi se preklopila (simulator upozorava).

Bez ključa za Google mape panel koristi OpenStreetMap, bez satelitskog prikaza.

| #   | Šta radiš                                                             | Šta mora da se desi                                                   |
| --- | --------------------------------------------------------------------- | --------------------------------------------------------------------- |
| P1  | Simulator: `--imei all --scenario inside --speed 60`                  | Panel → Mapa uživo: svih osam ljubimaca                               |
| P2  | Simulator: `--imei 000000000000001 --scenario walk`, pusti da radi    | Na mapi u panelu Reks se pomera bez osvežavanja strane                |
| P3  | Mobilna kao `vlasnik1` → Početna → Reks                               | Isti pas se kreće i ovde, piše „Kod kuće“ i „upravo sada“             |
| P4  | Zaustavi simulator i sačekaj oko dva minuta                           | „Stara lokacija“, sat na markeru i upozorenje da nije trenutna        |
| P5  | Sačekaj pola sata bez simulatora                                      | „Bez veze“                                                            |
| P6  | Mobilna: dugme „Moja lokacija“ (ikona osobe)                          | Traži dozvolu, pa te pokazuje na mapi. Ponovni pritisak isključuje    |
| P7  | Mobilna → Istorija                                                    | Trag za danas, sa vremenom početka i kraja                            |
| P8  | Prethodni dan                                                         | „Za ovaj dan nema lokacija“                                           |
| P9  | Prijavi se kao `vlasnik2`                                             | Vidi samo Belu, ni na mapi ni u istoriji nema Reksa                   |
| P10 | Simulator: `--imei 000000000000003 --scenario low_battery --speed 60` | Bela: procenat baterije opada u panelu i kod `vlasnik2`               |
| P11 | Panel, mapa: traži po imenu, vlasniku, telefonu i IMEI broju          | U listi ostaju samo odgovarajući                                      |
| P12 | Klikni na „Stara lokacija“, pa na „Svi“                               | Lista i mapa prate izbor                                              |
| P13 | Umanji mapu                                                           | Bliski ljubimci postaju krug sa brojem, klik ga otvara                |
| P14 | Izaberi Reksa → Istorija kretanja → Pusti kretanje                    | Marker ide po tragu, klizač i brzina rade                             |
| P15 | Istorija: Juče, 7 dana, pa svoj period „Od – Do“                      | Trag se menja. Period duži od 31 dana se odbija                       |
| P16 | Uređaji i ogrlice (admin) → otvori `000000000000008` → Upiši povraćaj | Uređaj je „Na stanju“, a Đine više nema na mapi                       |
| P17 | Đina → Zaduži ogrlicu → izaberi uređaj                                | „Ogrlica je još nije poslala“, a posle simulatora „Kod kuće“          |
| P18 | Đina → Istorija kretanja                                              | Stari trag je sačuvan                                                 |
| P19 | Zaduži ogrlicu ljubimcu bez slike cele životinje                      | Odbija i kaže da prvo treba slika                                     |
| P20 | Dodaj uređaj sa IMEI brojem od 5 cifara, pa sa postojećim             | Obe greške stoje pored polja                                          |
| P21 | Dodaj ogrlicu, izmeni je, pa obriši                                   | Promene su u listi, a posle brisanja je nema                          |
| P22 | Ljubimac → Dodaj ugovor, pa Izmeni ugovor                             | Status i datumi se vide na strani ljubimca                            |
| P23 | Ljubimac → Izmeni podatke → klikni na mapu kod „Boravak na mapi“      | Kućica stoji na tom mestu na mapi uživo                               |
| P24 | Operater: Uređaji i ogrlice                                           | Vidi sve, ali nema dugmad za dodavanje i povraćaj                     |
| P25 | Mobilna, operater → Mapa → dodirni ljubimca → Otvori ljubimca         | Slike, opis, današnji trag i „Pozovi vlasnika“                        |
| P26 | `docker compose stop api`, sačekaj, pa `docker compose start api`     | Panel javi prekid veze, pa se sam oporavi. Ništa ne mora da se osveži |

Za P26: ako simulator radi dok je server ugašen, te lokacije se posle pokretanja pojave u istoriji.

## S. Perimetar i alarmi

Svi probni ljubimci već imaju krug od 60 m oko kuće. Komande se pokreću iz foldera `tools`, kao u
delu P. Za svaki scenario je drugi ljubimac, da se tragovi ne mešaju.

### Crtanje (panel, operater)

| #   | Šta radiš                                                        | Šta mora da se desi                                      |
| --- | ---------------------------------------------------------------- | -------------------------------------------------------- |
| S1  | Ljubimci → Bobi → Izmeni perimetar                               | Krug od 60 m, kućica i trag za poslednjih 7 dana         |
| S2  | Prevuci tačku na ivici kruga, pa klikni negde na mapu            | Menja se poluprečnik, pa centar. Brojevi levo prate mapu |
| S3  | Upiši poluprečnik `40`, pa `20` i sačuvaj                        | Kod 40 upozorenje o lažnim alarmima, a 20 se odbija      |
| S4  | Poligon → klikni četiri mesta → klikni prvu tačku                | Oblik se zatvara, a na sredini ivica su manje tačke      |
| S5  | Prevuci tačku. Prevuci manju tačku                               | Prva se pomera, a druga postaje nova tačka               |
| S6  | Klikni tačku, pa klikni na mapu. Zatim „Obriši tačku“, „Poništi“ | Tačka se pomera i bez prevlačenja, briše se i vraća      |
| S7  | Prevuci tačku tako da se ivice ukrste, pa sačuvaj                | „Ivice oblika se seku“                                   |
| S8  | Popravi oblik i sačuvaj                                          | Na strani ljubimca piše „Poligon“ i broj tačaka          |
| S9  | Mobilna kao `vlasnik5` → Bobi                                    | Vidi novi perimetar na mapi, ali ne može da ga menja     |
| S10 | Dodaj novog ljubimca i otvori ga                                 | Upozorenje da nema perimetra, pa ni alarma               |
| S11 | Zadaci → „Proveri perimetar“ → Otvori perimetar                  | Otvara se crtanje za tog ljubimca                        |

### Alarmi

| #   | Šta radiš                                                                        | Šta mora da se desi                                                                |
| --- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| S12 | Panel → Alarmi. Simulator: `--imei 000000000000002 --scenario jitter --speed 60` | Nema alarma: Mica je samo blizu ivice                                              |
| S13 | `--imei 000000000000005 --scenario single_spike --speed 60`                      | Nema alarma: jedna pogrešna lokacija nije dovoljna                                 |
| S14 | `--imei 000000000000006 --scenario escape --speed 60`                            | Tačno jedan alarm za Žuću, pojavljuje se sam, bez osvežavanja                      |
| S15 | Mapa uživo → Žuća, i mobilna kao `vlasnik4`                                      | Crveni marker i „Van perimetra“ na oba mesta                                       |
| S16 | Preuzmi alarm                                                                    | „Preuzet“, uz ime i vreme                                                          |
| S17 | Otvori alarm → upiši belešku → Zatvori sa razlogom „Vratio se“                   | Beleška je u toku događaja. Zatvaranje se odbija jer je Žuća još napolju           |
| S18 | `--imei 000000000000006 --scenario inside`, pusti da radi pola minuta            | „Vratio se u perimetar“. Sada zatvaranje uspeva                                    |
| S19 | `--imei 000000000000004 --scenario escape_signal_lost --speed 60`                | Luna: „Provera lokacije“, a posle oko 3 minuta alarm sa napomenom da nije potvrđen |
| S20 | Zatvori Lunin alarm kao „Lažni alarm“                                            | Zatvara se i dok je napolju                                                        |
| S21 | `--imei 000000000000003 --scenario escape_return --speed 60`, sačekaj 10 minuta  | Belin alarm se sam zatvara sa razlogom „Vratio se“, zatvorio „Sistem“              |
| S22 | `--imei 000000000000008 --scenario late_batch --speed 60`                        | Đina: jedan alarm, iako lokacije stižu izmešane                                    |

## N. Šetnja i nestanak

Komande se pokreću iz foldera `tools`. Najkraća pauza u aplikaciji je 30 minuta. Za brže probe izaberi
„Tačno vreme“ i upiši vreme nekoliko minuta unapred.

### Šetnja (mobilna, vlasnik)

| #   | Šta radiš                                                             | Šta mora da se desi                                                 |
| --- | --------------------------------------------------------------------- | ------------------------------------------------------------------- |
| N1  | Kao `vlasnik1` → Reks → „Krećem u šetnju“                             | Razlog „Šetnja“ i 1 h su već izabrani                               |
| N2  | Tačno vreme → upiši `99`, pa `1830`                                   | Prvo se odbija, a drugo piše „Danas“ ili „Sutra u 18:30“            |
| N3  | Izaberi 30 min → Pauziraj perimetar                                   | „U šetnji do …“, plavi marker i na telefonu i u panelu              |
| N4  | `--imei 000000000000001 --scenario walk --speed 60`                   | Reks se kreće po mapi, a alarma nema                                |
| N5  | Produži → 1 h                                                         | Vreme se pomera za sat                                              |
| N6  | Isključi internet → „Vratili smo se“                                  | Piše da perimetar nije promenjen, i dalje „U šetnji“                |
| N7  | Uključi internet. `--scenario escape --speed 60`, pa „Vratili smo se“ | Pita da li da aktivira, jer je poslednja lokacija napolju. Odustani |
| N8  | `--scenario inside`, posle pola minuta „Vratili smo se“               | „Kod kuće“, bez pitanja                                             |
| N9  | „Krećem u šetnju“ → Za sve ljubimce: Da, pa „Vratili smo se, svi (2)“ | Menjaju se i Reks i Mica                                            |

### Zaboravljeno dugme i predugačka šetnja

| #   | Šta radiš                                                                                                                | Šta mora da se desi                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| N10 | Kao `vlasnik5` → Bobi → pauza do vremena 3 minuta unapred. `--imei 000000000000007 --scenario walk_forgotten --speed 60` | Kada vreme istekne, perimetar se sam aktivira            |
| N11 | Đina → pauza isto. `--imei 000000000000008 --scenario walk_overdue --speed 60`                                           | Kada vreme istekne, aplikacija pita da li ste se vratili |
| N12 | Ne radi ništa 30 minuta                                                                                                  | U panelu alarm „Šetnja traje predugo“                    |
| N13 | Otvori alarm → Produži pauzu                                                                                             | Alarm se zatvara sa razlogom „Sa vlasnikom“              |

### Nestanak

| #   | Šta radiš                                                         | Šta mora da se desi                                                    |
| --- | ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| N14 | Mobilna kao `vlasnik4` → Prijavi nestanak → Ukraden, vreme i opis | Traži potvrdu. Posle nje piše „Nestao“                                 |
| N15 | Panel → Alarmi                                                    | Kritičan alarm „Prijavljen nestanak“ za Žuću                           |
| N16 | Otvori alarm → Otvori potragu                                     | Trag, slike, opis, broj čipa, telefoni vlasnika i stanice              |
| N17 | `--imei 000000000000006 --scenario escape`                        | Trag raste bez osvežavanja, a drugi alarm se ne otvara                 |
| N18 | Izvezi izveštaj                                                   | PDF sa podacima, slikama i tabelom kretanja. Klik na mesto otvara mapu |
| N19 | Zatvori prijavu, razlog „Pronađen“                                | Status je „Aktivan“, a alarm je zatvoren                               |

## O. Obaveštenja, pozivi i dežurstva (simulirano)

Ništa se ne šalje i ništa se ne plaća. Obaveštenja i pozivi se vide samo u otvorenoj aplikaciji i na
stranici alarma u panelu. Ako je neki alarm od ranije ostao otvoren, i on zove: zatvori ga u panelu.

Drži otvorene i mobilnu (kao `vlasnik1`) i panel (kao admin).

| #   | Šta radiš                                                           | Šta mora da se desi                                                                 |
| --- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| O1  | Mobilna → Profil → Isprobaj alarm                                   | Crveno obaveštenje preko ekrana, i vreme poslednje probe                            |
| O2  | Panel → „Uključi zvuk“                                              | Čuje se zvuk, i dugme piše da je uključen                                           |
| O3  | `--imei 000000000000002 --scenario escape --speed 60`               | Mica: obaveštenje na telefonu, a u panelu crveni karton na svakoj strani, sa zvukom |
| O4  | Panel → otvori alarm                                                | Ko je obavešten i šta sledi, sa vremenima                                           |
| O5  | Sačekaj 2 minuta                                                    | Na telefonu ekran poziva. U panelu „zvoni“ i dugmad za odgovor                      |
| O6  | „Ne javljam se“                                                     | Alarm i dalje niko nije preuzeo. Posle 2 minuta se zove dežurni                     |
| O7  | Mobilna → Početna → Izlazak iz perimetra → „Vidim, idem po njega“   | Pozivi prestaju, a u panelu piše ko je preuzeo                                      |
| O8  | Ne radi ništa 15 minuta                                             | Aplikacija pita da li vam treba pomoć. Bez odgovora za 5 minuta alarm ide dežurnom  |
| O9  | „Treba mi pomoć“                                                    | U panelu piše da vlasnik traži pomoć, a zove se dežurni                             |
| O10 | „Sa mnom je“                                                        | Alarm je zatvoren, a perimetar pauziran na sat vremena                              |
| O11 | Profil → Isključi obaveštenja, pa ponovi O3 (prvo „Vratili smo se“) | Upozorenje na početnoj, a poziv stiže odmah                                         |
| O12 | Mobilna kao operater → Alarmi                                       | Kritični koji čekaju su prvi. „Preuzmi alarm“ jednim dodirom                        |
| O13 | Mobilna kao operater → Dežurstvo                                    | Da li sada dežura i kada je sledeći put                                             |
| O14 | Panel → Dežurstva                                                   | Ko dežura, raspored i upozorenje za vreme bez dežurnog                              |
| O15 | Klik na vreme bez dežurnog → izaberi osobu i kraj → Sačuvaj         | Dežurstvo je dodato, a upozorenje je manje ili ga nema                              |
| O16 | `--imei 000000000000005 --scenario low_battery --speed 60`          | Garfild: alarm „Slaba baterija“, a ispod 10% i zadatak „Prazna baterija“            |

## R. Bezbednost, podešavanja i podaci

Za kodove je potrebna aplikacija na telefonu, na primer Google Authenticator.

| #   | Šta radiš                                                                         | Šta mora da se desi                                                         |
| --- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| R1  | Panel kao operater → klik na svoje ime dole levo → lozinka → skeniraj sliku → kod | „Uključena“                                                                 |
| R2  | Odjavi se i prijavi ponovo                                                        | Posle lozinke traži kod. Pogrešan ili već upotrebljen kod se odbija         |
| R3  | Mobilna kao isti operater                                                         | I ona traži kod                                                             |
| R4  | Panel kao admin → Korisnici → taj operater → Poništi dvostruku prijavu            | Traži potvrdu. Operater je odjavljen, a sledeća prijava je bez koda         |
| R5  | Podešavanja                                                                       | Stanje sistema. „Rezervna kopija“ piše da nije uključena, što je ovde tačno |
| R6  | Upiši 5000 u bilo koje polje sa minutima → Sačuvaj                                | Poruka pored polja, ništa nije sačuvano                                     |
| R7  | Najstarija dozvoljena verzija: 9.0.0, pa otvori mobilnu                           | „Ažurirajte aplikaciju“, bez ičega drugog. Vrati na 0.0.0!                  |
| R8  | Audit log → Vrsta: Podešavanja                                                    | Ko je, kada i šta promenio, sa starom i novom vrednošću                     |
| R9  | Ljubimac → Istorija kretanja → Ko je gledao kretanje                              | Samo pregledi za tog ljubimca, uključujući tvoj                             |
| R10 | Mobilna kao `vlasnik3` → Profil → Zatraži kopiju podataka                         | „Čeka na odgovor“                                                           |
| R11 | Obriši nalog → pogrešna, pa ispravna lozinka                                      | Prvo greška, pa zahtev čeka. Ništa još nije obrisano                        |
| R12 | Panel kao admin → Zadaci → Zahtevi vlasnika → Preuzmi podatke                     | ZIP sa podacima, kretanjem i slikama                                        |
| R13 | Zahtev za brisanje istog vlasnika                                                 | Ne može dok ljubimci nose ogrlice. „Vlasnik je odustao“ zatvara zahtev      |
| R14 | Otvori http://localhost:8090/privatnost bez prijave                               | Nacrt politike privatnosti                                                  |

Ako ostaneš bez kodova na jedinom admin nalogu:

```bash
docker compose exec api python -m app.admin reset-totp admin@example.com
```

Proba rezervne kopije i vraćanja je u `docs/SERVER.md`.

## K. Prava ogrlica (simulirana)

Ovde simulator priča protokolom prave ogrlice, preko porta 5093, i prima komande. Prvo podesi uređaj:

| #   | Šta radiš                                                                                | Šta mora da se desi                                                |
| --- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| K1  | Panel kao admin → Uređaji i ogrlice → `000000000000007` → Izmeni podatke                 | Postoji polje „Broj koji ogrlica šalje“                            |
| K2  | Broj `9000000007`, slanje na 60, prima komandu: Da, javlja skidanje: Da → Sačuvaj izmene | Sve se vidi na strani uređaja                                      |
| K3  | Isti broj upiši i na drugom uređaju                                                      | Greška pored polja: broj je zauzet                                 |
| K4  | `escape_return` (komanda ispod), gledaj terminal                                         | „komanda: UPLOAD,10“ kada Bobi izađe, a „UPLOAD,60“ posle povratka |
| K5  | Dok K4 radi: Mapa uživo → Bobi → Osveži lokaciju                                         | U terminalu „komanda: CR“                                          |
| K6  | `collar_removed` umesto `escape_return`                                                  | Alarm „Skinuta ogrlica“, a na mapi isto piše umesto „Kod kuće“     |
| K7  | Mobilna kao `vlasnik5` → Početna → Bobi                                                  | Isti alarm, i objašnjenje da mapa pokazuje ogrlicu, a ne ljubimca  |
| K8  | Zatvori alarm na panelu                                                                  | Na mapi više ne piše „Skinuta ogrlica“                             |
| K9  | `docker compose exec -T api python -m app.field_test 000000000000007 --days 1`           | Izveštaj: koliko se često javlja, prekidi, baterija, alarmi        |
| K10 | Na kraju obriši broj na strani uređaja                                                   | Obični scenariji iz dela P opet rade                               |

```bash
cd tools
python3 -m simulator --imei 000000000000007 --scenario escape_return --protocol watch --tracker-id 9000000007 --interval 60 --speed 10
```

Povezivanje prave ogrlice i proba od 14 dana: `docs/OGRLICA.md`.

## H. Izgled

| #   | Šta radiš                                       | Šta mora da se desi                       |
| --- | ----------------------------------------------- | ----------------------------------------- |
| H1  | Uključi tamnu temu na računaru                  | Panel i mobilna su tamni, sve je čitljivo |
| H2  | Suzi prozor mobilne na najmanju širinu telefona | Ništa ne viri i ništa nije odsečeno       |
| H3  | Panel: kreći se samo tasterom Tab               | Vidi se gde si, Enter otvara              |

## Šta mora na pravom telefonu

Pretraživač ne može da proveri ovo. Uputstvo za instalaciju je u `docs/TELEFON.md`.

| #   | Šta radiš                                       | Šta mora da se desi                         |
| --- | ----------------------------------------------- | ------------------------------------------- |
| T1  | Prijavi se, ugasi aplikaciju i otvori je ponovo | I dalje si prijavljen                       |
| T2  | Uključi režim aviona i otvori aplikaciju        | I dalje si prijavljen, poruka da nema veze  |
| T3  | Ljubimac → Slikaj                               | Traži dozvolu za kameru, pa šalje sliku     |
| T4  | Odbij dozvolu za kameru                         | Poruka kako da je uključiš                  |
| T5  | iPhone: izaberi sliku iz galerije               | Slika se šalje (iPhone koristi HEIC format) |
| T6  | Otvori dugačku formu i kucaj u poslednje polje  | Tastatura ne pokriva polje                  |
| T7  | Povećaj slova u podešavanjima telefona          | Tekst je veći, ništa nije odsečeno          |
| T8  | Početna dok simulator radi                      | Google mapa (na iPhone bez ključa: Apple)   |
| T9  | Prebaci aplikaciju u pozadinu pa je vrati       | Lokacija se odmah osveži                    |
| T10 | „Moja lokacija“ → odbij dozvolu                 | Poruka kako da je uključiš                  |
| T11 | Satelitski prikaz                               | Snimak iz vazduha, markeri se dobro vide    |
| T12 | Operater: Pozovi vlasnika                       | Otvara se pozivanje sa upisanim brojem      |
| T13 | Početna: perimetar oko kuće                     | Tamna linija se vidi i na satelitskoj mapi  |
