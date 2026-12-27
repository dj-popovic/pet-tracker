# Testiranje korak po korak

Pokriva faze 1 i 2. Svaka naredna faza dodaje svoje korake.

Idi redom: koraci koriste podatke iz prethodnih. Svaki red ima šta radiš i šta mora da se desi. Ako
se desi nešto drugo, zapiši broj koraka i napravi snimak ekrana.

## Pokretanje bez instalacije (GitHub Codespaces)

1. Na GitHub strani projekta: **Code → Codespaces → Create codespace on main**.
2. Sačekaj da u terminalu piše „Spremno“. Prvi put traje nekoliko minuta.
3. U kartici **Ports** otvori **Panel** (8090) i **Mobilna aplikacija** (8091). Linkove vidiš samo
   ti.
4. Kada završiš: **Code → Codespaces → Stop codespace**, da ne troši besplatne sate.

## Pokretanje na računaru

Potrebni su Docker i Python 3.

```bash
python3 tools/init_env.py
docker compose --profile demo up -d --build --wait
```

Panel je na http://localhost:8090, a mobilna aplikacija na http://localhost:8091.

## Nalozi i kodovi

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
