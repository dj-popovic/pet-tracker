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

## Urađeno u fazi 4

Prihvaćeno: rok od 3 minuta u stanju SUSPECT ne prekida pozicija iz granične zone. Iz UNKNOWN jedan
glas INSIDE vodi u INSIDE, a OUTSIDE ide redovnim putem. `jitter` šalje tačnost od najmanje 10 m.

- Perimetar crta i menja zaposleni, a vlasnik ga vidi na mapi. Svaka izmena je nova verzija.
- Rok od 3 minuta se računa po satu servera. Ako ogrlica ne prima komandu za češće slanje, rok je 1,5
  puta njen interval, ali nikad manje od 3 minuta.
- Dok je ljubimac u stanju SUSPECT ili OUTSIDE, ogrlica koja to podržava šalje na 10 sekundi, a posle
  se vraća na svoj interval.
- Nepotvrđen alarm postaje potvrđen kada stigne sledeća pozicija napolju.
- Ponovni izlazak dok je alarm otvoren upisuje se u isti alarm.
- Alarm se sam zatvara 10 minuta posle povratka, i kada se ogrlica u međuvremenu ne javi.
- Dok je ljubimac napolju, alarm može da se zatvori samo kao lažni. Tada provera kreće od početka.
- Zaduženje i povraćaj ogrlice vraćaju stanje na UNKNOWN, a otvoren alarm ostaje.
- Stanje „Van perimetra“ i „Provera lokacije“ ostaje vidljivo i kada se ogrlica ne javlja. „Kod
  kuće“ piše samo dok je lokacija sveža. Marker stare lokacije nikad nije popunjen bojom.
- Upozorenje o lažnim alarmima važi i za poligon čija je površina manja od kruga od 50 m.
- Pragovi imaju podrazumevane vrednosti u kodu. Red `perimeter.<ime>` u tabeli `app_settings` ih
  menja, a ekran za to stiže u fazi 7.
- Alarmi postoje u bazi i u panelu. Zvuk, crvena kartica, push, pozivi i ekran alarma na telefonu su
  faza 6. Pauza perimetra je faza 5.

## Urađeno u fazi 5

- Pauzu započinje i produžava vlasnik ili zaposleni. Vlasnikova pauza traje najviše 12 h od početka,
  a zaposleni može da je produži za još najviše 12 h od tog trenutka.
- Pauza zatvara otvoren alarm za izlazak sa razlogom „Sa vlasnikom“. Lokacije od pre šetnje se ne
  računaju kao povratak.
- Aktiviranje traži potvrdu ako je poslednja lokacija napolju ili je starija od 10 minuta. Posle
  potvrde stanje je UNKNOWN i važe redovna pravila.
- Kada vreme istekne, a dve lokacije su unutra i poslednja je sveža, perimetar se sam aktivira. Inače
  aplikacija pita da li su se vratili, a 30 minuta kasnije se otvara WALK_OVERDUE. Zatvara ga
  aktiviranje, produženje ili povratak, a ručno ne može dok pauza traje.
- Ljubimcu bez ogrlice pauza se po isteku samo ukida, bez alarma.
- Prijava nestanka prekida pauzu, zatvara alarme za izlazak i šetnju i otvara kritičan alarm. Dok
  traje, nema drugih alarma za perimetar, a ogrlica koja to podržava šalje na 10 sekundi.
- Prijava i njen alarm se zatvaraju zajedno, sa razlogom „Pronađen“, „Lažni alarm“ ili „Drugo“.
- Izveštaj u PDF-u pravi samo zaposleni, a svako pravljenje ide u audit log. Sadrži kretanje od 24 h
  pre nego što je ljubimac poslednji put viđen, bez internih beleški i podataka o zdravlju.
- Radnje bez interneta odmah javljaju grešku. Ne čekaju vezu, da se perimetar ne bi pauzirao kasnije.
- Podsetnik, vest o automatskom aktiviranju i potvrda svake pauze kao obaveštenja na telefonu su
  faza 6. Do tada se vide samo u aplikaciji.

## Urađeno u fazi 6 (probna verzija)

Faza 6 je napravljena kao pregled, bez ijedne usluge koja se plaća. **Ništa ne napušta sistem**:
svako obaveštenje, SMS i poziv je samo red u tabeli `notifications`, a vidi se u aplikaciji i na
stranici alarma u panelu. Na simuliran poziv se „odgovara“ na ekranu. Bez odgovora ističe za 45 s.
Server odbija da se pokrene kao produkcija dok su poruke simulirane.

- Raspored je iz poglavlja 7 i radi do kraja: vlasnik, dežurni, rezervni kontakt i administrator,
  pa ponavljanje na 10 minuta tokom sat vremena (od +17 do +67 min). Vremena su u bazi
  (`app_settings`, `escalation.`).
- Kada su obaveštenja isključena, vlasnik se odmah zove telefonom.
- Kada alarm preuzme vlasnik ili rezervni kontakt, posle 15 minuta pitamo vlasnika da li mu treba
  pomoć. Bez odgovora za 5 minuta alarm ide dežurnom operateru.
- „Sa mnom je“ pauzira perimetar na 1 h i zatvara alarm. „Treba mi pomoć“ odmah zove dežurnog.
- Ponovni izlazak dok je alarm otvoren ponovo pokreće raspored.
- Kada niko ne dežura, alarmi stižu administratoru. Panel upozorava na takva vremena 7 dana unapred.
- Ogrlica bez veze: obaveštenje, posle 15 min SMS. Pozivi samo ako je ljubimac napolju ili nestao.
- Baterija ispod 20% je obaveštenje vlasniku, a ispod 10% isti alarm postaje ozbiljniji i otvara se
  zadatak operateru. Alarm se zatvara kada baterija dostigne 25%.
- Alarm za predugu šetnju šalje samo obaveštenje, bez poziva, kao u specifikaciji.
- U SMS-u nema lokacije, samo link koji otvara aplikaciju. Bez kvačica je i staje u jednu poruku.
- Potvrda svake pauze, podsetnik posle šetnje i vest o aktiviranju stižu vlasniku kao obaveštenja.
- Umesto tabele `mobile_devices` postoji samo prekidač po korisniku. Prava tabela, po telefonu,
  dolazi sa pravim obaveštenjima.

## Urađeno u fazi 7 (bez servera i prodavnica)

Napravljeno je i isprobano sve što ne traži uslugu koja se plaća. Server, domen i nalozi u
prodavnicama nisu kupljeni, pa uslov faze 7 (TestFlight i zatvoreni test) nije ispunjen. Postupci su u
`docs/SERVER.md` i `docs/PRODAVNICE.md`.

- **Dvostruka prijava** je obavezna za admina i operatera na serveru (`staging` i `production`), a
  dobrovoljna u razvoju. `REQUIRE_TOTP=true` je uključuje i na računaru. Uključuje se samo na panelu.
- Nema rezervnih kodova. Izgubljen telefon rešava drugi administrator, a jedinom administratoru
  pomaže komanda na serveru. Isti kod ne može da se upotrebi dva puta.
- Tajna za kodove je šifrovana ključem iz `SECRET_KEY`. Promena tog ključa traži novo podešavanje.
- Novo okruženje **`staging`**: strogo kao produkcija, ali sa simuliranim porukama.
- **Podešavanja** se menjaju na panelu. Dva se ne prikazuju, jer se na njih oslanjaju tekstovi i forme
  aplikacija: najduža pauza (12 h) i koliko je stara lokacija još poznata (10 min).
- **Čuvanje podataka** radi jednom dnevno. Uz alarm se čuva kretanje od sat vremena pre otvaranja do
  zatvaranja, a uz nestanak od 24 h pre nego što je ljubimac poslednji put viđen. Slaba baterija se ne
  računa. Traccar čuva 14 dana. Istekle prijave i kodovi se brišu posle 30 dana.
- **Izvoz i brisanje**: vlasnik traži u aplikaciji, a administrator radi na panelu (Zadaci → Zahtevi
  vlasnika). Brisanje traži lozinku i nije moguće dok ogrlica nije vraćena. Zahtev ostaje bez imena, a
  audit log bez osobe i IP adrese.
- **Nadzor**: upozorenje kada `worker` stane duže od 2 min ili kada kopija kasni više od 36 h, jednom po
  prekidu.
- **Rezervna kopija** svake noći, 14 dana. Vraćanje je isprobano na praznoj instalaciji 28.12.2026.
- **Najstarija verzija aplikacije** je u podešavanjima. Bez interneta aplikacija radi dalje.

## Urađeno u fazi 8 (bez prave ogrlice)

Prava ogrlica nije kupljena, pa uslov faze 8 (14 dana na terenu) nije ispunjen. Sve ispod je isprobano
sa simulatorom koji preko TCP-a glumi pravu ogrlicu. Izbor, povezivanje i proba su u `docs/OGRLICA.md`.

- Podrazumevani protokol je Traccar-ov **`watch`** (port 5093). Menja se u `.env`, bez izmene koda.
- Ogrlica može da šalje **broj koji nije IMEI**. Upisuje se posebno, a Traccar ga dobija odmah. Ako
  Traccar tada ne radi, `worker` ga šalje kasnije.
- Alarm **„Skinuta ogrlica“** se sada stvarno otvara: jednom za svako skidanje, i tokom pauze,
  ali samo ako na panelu piše da uređaj to javlja. Zatvara ga čovek. Dok traje, na mapi ne piše „Kod kuće“.
- Lokacija 0, 0 znači da je ogrlica nema, pa se ne koristi.
- **Izveštaj sa terena** (`app.field_test`) poredi alarme sa zapisanim izlascima i računa kako bi prošle
  druge tolerancije. Komanda je na serveru, a ne ekran, jer ga specifikacija ne traži.
- Na serveru je port za ogrlice zatvoren dok se ne otvori podešavanjem. Protokol simulatora je tamo
  ugašen, jer bi preko njega svako mogao da pošalje lokaciju.

## Otvoreno

Sve što nije odlučeno, uz cene i šta faza 6 dobija u finalnoj verziji, stoji u `docs/OTVORENA-PITANJA.md`.
