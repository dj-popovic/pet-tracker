# Odluke uz specifikaciju

## Prihvaćeno, urađeno u fazi 1

1. `users.password_hash` može da bude prazan dok pozvani vlasnik ne postavi lozinku.
2. `users` ima `first_name` i `last_name`. Telefon je obavezan za ADMIN i OPERATOR.
3. Email i telefon vlasnika čuvaju se samo u `users`, ne i u `owners`.
4. ADMIN koristi mobilnu aplikaciju sa ekranima operatera. OWNER ne može na panel.
5. Reset lozinke i pozivnica koriste jednokratni kod koji se unosi u aplikaciji. U razvoju kod ide
   u log, a server u produkciji ne može da se pokrene bez pravog email servisa.
6. Audit log se upisuje od faze 1. Ekran dolazi u fazi 7.

Tehničke odluke:

- Panel ima sesiju u bazi (`panel_sessions`): najviše 7 dana, ističe posle 12 sati bez rada.
- Telefon ostaje prijavljen 60 dana od poslednje upotrebe. Pristupni token važi 15 minuta.
- Isti refresh token može da se ponovi samo dok nijedan token dobijen od njega nije upotrebljen
  (telefon je izgubio signal). Posle toga je to znak kopije i prijava se poništava.
- Odjava na telefonu traži internet, da server prestane da šalje alarme na taj telefon.
- Dodate tabele: `panel_sessions`, `password_reset_codes`, `rate_limits`, `worker_heartbeats`.
- `GET /health` za sada proverava bazu i `worker`. Traccar se dodaje u fazi 3.

## Urađeno u fazi 2

- Prihvatanje uslova je `invitations.accepted_at` i zapis u audit logu.
- `service_contracts` i koordinate boravka i stanica dodaju se u fazi 3, uz zaduženja i mapu.
- Vlasnike, ljubimce, pozivnice vlasnicima, stanice i zadatke vode ADMIN i OPERATOR. Zaposlene
  dodaje i deaktivira samo ADMIN, a svoj nalog ne može da deaktivira.
- Vlasnik menja svoje kontakte, ljubimca, slike i usluge. Ne menja email i status ljubimca i ne
  vidi internu napomenu.
- Status „Nestao“ postavlja samo prijava nestanka (faza 5).
- Vlasnik i ljubimac ne mogu da se obrišu iz panela. Brisanje podataka dolazi u fazi 7.
- Zadatak „Proveri perimetar“ otvara promena adrese boravka ili adrese vlasnika. Dok je otvoren,
  nove promene se dopisuju u isti zadatak.
- Pozivnica važi 7 dana. Nova poništava prethodnu. Promena emaila poništava pozivnicu i kodove.
- Približna starost se čuva kao približan datum rođenja.
- Telefon se unosi na bilo koji uobičajen način, a čuva se kao `+381...`.
- Slike: JPEG, PNG ili WebP, do 10 MB, najviše 20 po ljubimcu. Čuvaju se bez EXIF podataka, a
  link važi najviše 2 sata.
- Podsetnik za vakcine i usluge vidi se 30 dana ranije, na strani ljubimca.
- Port je 8090. Menja se preko `HTTP_PORT` u `.env`.
- Mobilni ekrani u pretraživaču (`--profile demo`, port 8091) služe samo za probu. Ne puštaju se u
  produkciji, jer pretraživač nema Keychain / Keystore.

## Urađeno u fazi 3

Prihvaćeno: simulator uz `--speed` počinje u prošlosti, a testovi koriste kontrolisan sat. Pozicija
pripada ljubimcu koji je bio zadužen u trenutku `fix_time`. Token za Traccar ide kroz okruženje i
`FORWARD_HEADER`.

- Oprema i zaduženja menja samo ADMIN, a OPERATOR ih vidi. Ugovore vode ADMIN i OPERATOR.
- Oprema koja je bila zadužena ne može da se obriše, samo da promeni stanje.
- Bez perimetra (faza 4) stanja na mapi su „Na vezi“, „Stara lokacija“, „Bez veze“ i „Čeka se
  lokacija“. Približna lokacija ima svoj marker i ne ulazi u trag.
- Trag se prekida gde se ogrlica nije javljala duže od 30 minuta.
- Veza uživo ide kroz WebSocket. Prijava se šalje u prvoj poruci, a dozvola se proverava za svaku.
  Bez te veze lokacije se učitavaju na 10 sekundi.
- Ako je server bio ugašen, `worker` posle od Traccara preuzima propuštene pozicije.
- Istorija u panelu prikazuje najviše 31 dan odjednom, a dug period se proređuje.
- „Osveži lokaciju“ se vidi samo ako uređaj prima tu komandu.
- Google mape traže ključeve. Bez njih panel koristi OpenStreetMap, iPhone Apple mape, a Android
  prikazuje poruku. Za produkciju su ključevi obavezni.
- Za fazu 7: Traccar nema podešavanje koje briše stare pozicije, pa brisanje posle isteka roka mora
  da obuhvati i njegovu bazu.

## Predloženo, potvrditi pre navedene faze

| Faza | Predlog                                                                                 |
| ---- | --------------------------------------------------------------------------------------- |
| 4    | Rok od 3 minuta u stanju SUSPECT ne prekida pozicija iz granične zone                   |
| 4    | Iz UNKNOWN jedan glas INSIDE vodi u INSIDE, a OUTSIDE ide redovnim putem                |
| 4    | `jitter` šalje tačnost od najmanje 10 m                                                 |
| 4    | Nov alarm „Nema GPS lokacije“ kada je ogrlica na mreži, a nema GPS                      |
| 5    | Pauza ukupno najviše 12 h za vlasnika; duže samo operater                               |
| 5    | Dok je ljubimac LOST, važi samo alarm za nestanak                                       |
| 6    | Ponovni izlazak dok je alarm otvoren ponovo pokreće eskalaciju                          |
| 6    | Provera posle 15 minuta važi i kada alarm preuzme operater                              |
| 6    | WALK_OVERDUE se eskalira pozivom                                                        |
| 6    | Jedan niz poziva po ljubimcu, i kada ima više kritičnih alarma                          |
| 6    | LOW_BATTERY na 10% podiže ozbiljnost postojećeg alarma                                  |
| 6    | Kada alarm preuzme rezervni kontakt, pitanje posle 15 minuta ide vlasniku, pa operateru |
| 6    | Pozivi na 10 minuta traju sat vremena računato od +17 min                               |

Otvoreno: da li praćenje staje kada je ugovor SUSPENDED ili ENDED.
