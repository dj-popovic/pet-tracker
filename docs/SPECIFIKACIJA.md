# Specifikacija: praćenje kućnih ljubimaca putem GPS-a

Radni naziv projekta: `pet-tracker`. Jezik interfejsa: srpski (latinica). Kod, nazivi tabela, API i komentari: engleski.

## 0. Uputstvo za Claude Code

- Radi fazu po fazu (poglavlje 13). Posle svake faze pokreni testove, pokaži šta radi i stani dok ne dobiješ potvrdu.
- Ne dodaji funkcije kojih nema u ovom dokumentu. Ako nešto nedostaje ili je protivrečno, pitaj.
- Pre instaliranja paketa proveri aktuelne stabilne verzije i zvaničnu dokumentaciju. Za Expo, push obaveštenja, Google Maps i Traccar nemoj da se oslanjaš na pamćenje.
- Fizički GPS uređaj na početku ne postoji. Sve mora da radi i da se testira preko simulatora (poglavlje 10).
- Logika perimetra (poglavlje 6) je najvažniji deo sistema. Prvo napiši testove, pa kod.
- Na početku napravi `CLAUDE.md` sa komandama za pokretanje, testove i migracije, i sa pravilima iz ovog poglavlja.

## 1. Šta pravimo

Pružalac usluge iznajmljuje vlasnicima ljubimaca ogrlicu sa GPS uređajem. Kada ljubimac izađe iz dozvoljenog prostora (perimetra), sistem diže alarm vlasniku i pružaocu usluge.

Postoji jedan pružalac usluge (nije multi-tenant). Sistem ima tri dela:

1. **Mobilna aplikacija za iPhone i Android** iz prodavnica (App Store, Google Play). Ovo je glavni proizvod. Ista aplikacija služi vlasniku i dežurnom operateru, a posle prijave uloga određuje šta se vidi.
2. **Interni panel za računar**, samo za pružaoca usluge: velika mapa, crtanje perimetra, uređaji, ogrlice, korisnici. Radi u pretraživaču i kupci ga ne vide.
3. **Server** koji prima GPS podatke, proverava perimetar i šalje alarme.

### Uloge

| Mogućnost | ADMIN | OPERATOR | OWNER (vlasnik) |
|---|---|---|---|
| Lokacija uživo | svi ljubimci | svi ljubimci | samo svoj ljubimac |
| Istorija kretanja | da | da | svoj ljubimac, poslednjih 30 dana |
| Crtanje i izmena perimetra | da | da | ne, vidi ga na mapi |
| Pauziranje i aktiviranje perimetra | da | da | samo svoj ljubimac |
| Izmena podataka o ljubimcu i kontakta | da | da | samo svoje |
| Prijava nestanka ili krađe | da | da | samo svoj ljubimac |
| Preuzimanje i zatvaranje alarma | da | da | samo svoj ljubimac |
| Uređaji, ogrlice, zaduženja | da | samo pregled | vidi svoju ogrlicu |
| Raspored dežurstva | da | vidi svoj | ne |
| Korisnici, podešavanja, audit log | da | ne | ne |

Dozvole se proveravaju na serveru za svaki zahtev i svaku WebSocket poruku. Vlasnik koji zatraži tuđi resurs dobija 404.

## 2. Odluke koje su već donete

1. **Vlasnik uvek vidi lokaciju svog ljubimca**, uživo i u istoriji od 30 dana.
2. **Vlasnik koristi pravu mobilnu aplikaciju**, ne web aplikaciju i ne PWA.
3. **Alarm dobijaju i vlasnik i dežurni operater.** Ako niko ne reaguje, sistem automatski zove telefonom (poglavlje 7).
4. **Perimetar crta pružalac.** Vlasnik ga samo pauzira i aktivira.
5. **Promena adrese ne pomera perimetar sama.** Ona otvara zadatak operateru „Proveri perimetar“. Stari perimetar važi dok ga operater ne izmeni.
6. **Naloge vlasnika otvara pružalac** kada izda ogrlicu. Vlasnik dobija pozivnicu i sam postavlja lozinku. U aplikaciji nema javne registracije.
7. **Mikročip i GPS su dve stvari.** Mikročip pod kožom služi samo za identifikaciju i nema lokaciju. U bazi je to podatak o ljubimcu, a GPS uređaj je poseban entitet.

## 3. Tehnologije

| Deo | Izbor |
|---|---|
| Mobilna aplikacija | React Native, Expo, TypeScript, Expo Router, TanStack Query |
| Mapa u mobilnoj aplikaciji | Google Maps na oba sistema (native SDK) |
| Interni panel | React, TypeScript, Vite, TanStack Query, Tailwind, Google Maps JavaScript API |
| Backend | Python, FastAPI, SQLAlchemy 2, Alembic, Pydantic |
| Baza | PostgreSQL + PostGIS |
| Prijem GPS podataka | Traccar server (Docker), prosleđuje pozicije backendu |
| Pozadinski poslovi | zaseban `worker` proces, isti kod kao backend, stanje u bazi |
| Podaci uživo | WebSocket, uz Postgres `LISTEN/NOTIFY` |
| Obaveštenja | push (APNs i FCM), automatski poziv, SMS, email; sve preko adaptera |
| Testovi | pytest, Vitest, Playwright (panel), Maestro (mobilna aplikacija) |
| Pokretanje | Docker Compose, Caddy za HTTPS; mobilna aplikacija preko EAS Build |

Napomene:

- Push sa servera ne radi u aplikaciji Expo Go. Od početka koristiti development build.
- iOS verzija se pravi u oblaku preko EAS Build, pa Mac nije obavezan. Za push na iPhone-u potreban je plaćen Apple Developer nalog.
- TypeScript klijent za API generisati iz OpenAPI šeme i deliti ga između mobilne aplikacije i panela.
- **Na panelu ne koristiti Google Maps Drawing Library (`DrawingManager`).** Ukinuta je i nije dostupna od maja 2026. Koristiti Terra Draw ili sopstveno crtanje preko klikova i editabilnog `Polygon`/`Circle`. Umesto starog `Marker` koristiti `AdvancedMarkerElement`.
- Mapu sakriti iza komponente `MapView`, tako da provajder može da se zameni.
- Koristiti odvojene Google Maps ključeve: Android (paket i potpis), iOS (bundle ID), panel (domen).
- Na panelu mapu učitavati jednom po sesiji, jer se učitavanja u pretraživaču naplaćuju posle besplatne kvote.
- Traccar i GPS uređaji traže otvoren TCP port, pa je potreban VPS. Serverless hosting nije dovoljan za ceo sistem.

### Tok podataka

```
GPS ogrlica --(4G/2G, TCP)--> Traccar --(HTTP JSON + tajni header)--> Backend
Backend --> PostGIS --> logika perimetra --> alarmi --> push / poziv / SMS
Backend --(HTTPS + WebSocket)--> mobilna aplikacija (vlasnik, dežurni operater)
Backend --(HTTPS + WebSocket)--> interni panel
```

## 4. Baza podataka

Sve tabele imaju `id` (UUID), `created_at`, `updated_at`. Vreme se čuva kao `timestamptz` u UTC, a prikazuje u `Europe/Belgrade`. Oznaka * znači obavezno.

### `users`
`email`* (jedinstven, case-insensitive), `phone`, `password_hash`*, `role`* (ADMIN, OPERATOR, OWNER), `is_active`, `last_login_at`

### `owners`
`user_id`*, `first_name`*, `last_name`*, `phone`* (E.164), `email`*, `address`*, `city`*, `postal_code`, `backup_contact_name`, `backup_contact_phone`, `phone_verified_at`, `notes`

Ne čuvati JMBG ni broj lične karte. Za ovu uslugu nisu potrebni.

### `pets`

| Grupa | Polja |
|---|---|
| Osnovno | `owner_id`*, `name`*, `species`* (DOG, CAT, OTHER), `breed`, `sex`, `birth_date`, `birth_date_is_approximate`, `is_neutered` |
| Izgled | `weight_kg`*, `neck_cm`, `color`*, `distinctive_marks` |
| Identifikacija | `is_microchipped`*, `microchip_number`, `microchipped_at`, `passport_number` |
| Boravak | `residence_address`*, `residence_location` (geography point), `residence_type` (APARTMENT, HOUSE_YARD, FARM, OTHER) |
| Zdravlje | `allergies`, `chronic_conditions`, `medications`, `rabies_vaccinated_at`, `rabies_valid_until` |
| Ponašanje | `temperament`, `is_aggressive`, `approaches_strangers`, `recall_notes` (na šta se odaziva, omiljena poslastica) |
| Ostalo | `vet_clinic_id`, `status` (ACTIVE, INACTIVE, LOST, DECEASED), `notes` |

- Godine se računaju iz datuma rođenja, ne unose se ručno. Ako datum nije poznat, unosi se približna starost, a sistem upisuje približan datum.
- `microchip_number`: tačno 15 cifara, jedinstven, obavezan ako je `is_microchipped = true`. Srpski čipovi počinju sa 688. Ako broj ne počinje tako, prikazati upozorenje, ali dozvoliti unos (uvezena životinja).
- Podaci o ponašanju i izgledu postoje zbog potrage: ko traži psa mora da zna kako izgleda i da li sme da mu priđe.

### `pet_photos`
`pet_id`*, `storage_key`*, `is_primary`, `kind` (FACE, FULL_BODY, MARKS). Panel traži bar jednu sliku cele životinje pre aktiviranja praćenja.

### `vet_clinics`
`name`*, `address`, `city`, `phone`, `emergency_phone`, `email`, `location`

### `vet_services` (usluge koje ljubimac koristi u veterinarskoj stanici)
`pet_id`*, `vet_clinic_id`, `type`* (VACCINATION, CHECKUP, DEWORMING, FLEA_TICK, SURGERY, GROOMING, OTHER), `performed_at`*, `next_due_at`, `description`

### `devices`
`imei`* (jedinstven, 15 cifara), `model`*, `protocol`, `traccar_device_id`, `sim_iccid`, `sim_phone`, `sim_operator`, `battery_percent`, `last_seen_at`, `last_fix_at`, `firmware`, `report_interval_s`, `status`* (IN_STOCK, ASSIGNED, IN_SERVICE, LOST, RETIRED), `supports_interval_command`, `supports_tamper_alarm`

### `collars`
`inventory_code`*, `type`* (CLIP_ON, CAT_BREAKAWAY, WATERPROOF, REINFORCED, HARNESS), `size`, `total_weight_g`, `status`*

### `device_assignments` (zaduženje ogrlice)
`device_id`*, `collar_id`, `pet_id`*, `assigned_at`*, `returned_at`, `condition_out`, `condition_in`, `deposit_note`

Ograničenje u bazi: uređaj i ljubimac mogu imati najviše jedno aktivno zaduženje (partial unique index gde je `returned_at IS NULL`).

### `service_contracts`
`owner_id`*, `pet_id`*, `starts_on`*, `ends_on`, `status`* (ACTIVE, SUSPENDED, ENDED), `terms_accepted_at`. Naplata nije deo prve verzije.

### `perimeters`
`pet_id`*, `name`*, `shape`* (CIRCLE, POLYGON), `geom`* (geography polygon), `center`, `radius_m`, `buffer_m` (podrazumevano 15), `is_current`, `created_by`*

Izmena pravi novu verziju, a stara ostaje u istoriji. Za ljubimca je važeći najviše jedan perimetar.

### `perimeter_states`
Jedan red po ljubimcu: `pet_id`*, `state`* (ARMED, PAUSED), `pause_reason` (WALK, TRANSPORT, VET, OTHER), `paused_at`, `planned_resume_at`, `changed_by`, `pet_position_state`* (INSIDE, SUSPECT, OUTSIDE, UNKNOWN), `outside_votes`, `inside_votes`, `suspect_since`, `last_evaluated_fix_at`

### `perimeter_state_log`
Svaka promena: ko, kada, iz kog u koje stanje, razlog. Zapis se nikada ne menja.

### `positions`
`device_id`*, `pet_id`*, `fix_time`*, `received_at`*, `location`* (geography point), `accuracy_m`, `speed_kmh`, `is_gps_valid`*, `source` (GPS, WIFI, CELL), `battery_percent`, `raw` (jsonb)

Jedinstvenost: `(device_id, fix_time)`. Indeksi: `(pet_id, fix_time DESC)` i GiST na `location`.

### `alarms`
`pet_id`*, `device_id`, `type`*, `severity`*, `status`* (OPEN, ACKNOWLEDGED, RESOLVED), `opened_at`*, `confirmed` (false za nepotvrđen izlazak), `acknowledged_by`, `acknowledged_via` (APP, PANEL, CALL), `acknowledged_contact` (rezervni kontakt bez naloga), `acknowledged_at`, `resolved_by`, `resolved_at`, `resolution` (RETURNED, FOUND, FALSE_ALARM, OWNER_WALK, STOLEN, OTHER), `resolution_note`, `trigger_position_id`, `details` (jsonb)

Najviše jedan nezatvoren alarm istog tipa po ljubimcu (partial unique index).

### Ostalo
- `alarm_events`: vremenska linija alarma (otvoren, poslat push, poziv, SMS, preuzet, vratio se, zatvoren, beleška)
- `alarm_escalation_steps`: `alarm_id`*, `step`*, `due_at`*, `status` (PENDING, DONE, CANCELLED), `executed_at`; jedinstveno `(alarm_id, step)`
- `duty_shifts`: `user_id`*, `starts_at`*, `ends_at`*, `level` (PRIMARY, BACKUP)
- `mobile_devices`: `user_id`*, `platform`*, `push_token`*, `app_version`, `notifications_enabled`, `last_seen_at`, `last_test_alarm_at`
- `refresh_tokens`, `invitations`
- `lost_reports`: `pet_id`*, `kind`* (LOST, STOLEN), `reported_by`*, `last_seen_at`, `last_seen_note`, `closed_at`
- `notifications`: kanal (PUSH, CALL, SMS, EMAIL), primalac, sadržaj, status, broj pokušaja, greška, cena
- `operator_tasks`, `app_settings`, `audit_log`

## 5. Prijem GPS podataka

1. Admin doda uređaj (IMEI, model). Backend ga registruje u Traccaru preko REST API-ja i čuva `traccar_device_id`.
2. Traccar prosleđuje svaku poziciju:

```xml
<entry key='forward.enable'>true</entry>
<entry key='forward.type'>json</entry>
<entry key='forward.url'>http://api:8000/internal/traccar/positions</entry>
<entry key='forward.header'>Authorization: Bearer ${TRACCAR_FORWARD_TOKEN}</entry>
<entry key='forward.retry.enable'>true</entry>
```

Vrednost tokena upisati pri generisanju konfiguracije i proveriti da li izabrana verzija Traccara podržava promenljive okruženja. Oblik JSON-a nije opisan u dokumentaciji: snimi stvarni payload iz simulatora i sačuvaj ga kao test fixture.

3. Backend proverava token, uređaj i aktivno zaduženje. Nepoznat uređaj se loguje i odbacuje bez greške.
4. Ista pozicija poslata dva puta upisuje se jednom.
5. Zakasnela pozicija (starija od `last_evaluated_fix_at`) upisuje se u istoriju, ali ne menja stanje.
6. Pozicija sa vremenom više od 5 minuta u budućnosti se odbacuje.
7. Uređaj može da bude povezan, a da nema novu GPS poziciju (životinja je u kući). Zato `worker` svakog minuta čita status uređaja iz Traccara i osvežava `last_seen_at` odvojeno od `last_fix_at`.
8. Traccar ponavlja slanje ograničen broj puta. Zato backend pri pokretanju i na svakih 5 minuta preko Traccar API-ja preuzima pozicije koje su eventualno propuštene.

## 6. Logika perimetra

### 6.1 Zašto ne može „jedna tačka napolju = alarm“

GPS u gradu greši 5–15 m i više, a pored zgrada pravi skokove. Pozicija preko Wi-Fi mreže ili baznih stanica može da promaši za stotine metara. Previše lažnih alarma dovodi do toga da ljudi prestanu da reaguju.

### 6.2 Algoritam

Podrazumevane vrednosti su u `app_settings`.

```
Ulaz: nova pozicija p, važeći perimetar P, stanje S

Ako p.fix_time <= S.last_evaluated_fix_at -> samo upis, kraj
Ako p.is_gps_valid = false                -> upis kao "približna lokacija", kraj

d      = rastojanje p od perimetra u metrima (0 ako je unutra)
acc    = p.accuracy_m ako je > 0, inače 15
margin = P.buffer_m + min(acc, 30)

d = 0            -> glas INSIDE
0 < d <= margin  -> granična zona, stanje se ne menja
d > margin       -> glas OUTSIDE

Ako S.state = PAUSED: ažuriraj samo glasove i pet_position_state
(potrebno za automatsko aktiviranje, 6.3), bez SUSPECT-a i bez alarma, kraj

Prvi glas OUTSIDE      -> SUSPECT, zapamti suspect_since,
                          traži od uređaja češće slanje (ako podržava)
Drugi glas OUTSIDE     -> OUTSIDE, alarm PERIMETER_EXIT
Glas INSIDE u SUSPECT  -> INSIDE, bez alarma
Dva glasa INSIDE zaredom u OUTSIDE -> INSIDE, događaj "vratio se"
```

Sigurnosno pravilo: ako je stanje SUSPECT duže od 3 minuta, a nova važeća pozicija nije stigla, `worker` svejedno otvara PERIMETER_EXIT sa oznakom „nepotvrđeno“. Gubitak signala ne sme da sakrije bekstvo. Ako uređaj ne podržava češće slanje na zahtev, umesto 3 minuta važi 1,5 × njegov interval slanja (najmanje 3 minuta).

- Zakasnela, ali najnovija pozicija se obrađuje normalno, a u alarmu se prikazuje koliko je stara.
- Dok je stanje SUSPECT, vlasnik ne dobija obaveštenje.
- Kada se ljubimac vrati, eskalacija staje i svi obavešteni dobijaju „Reks se vratio“. Ako ostane unutra 10 minuta, alarm se sam zatvara sa razlogom RETURNED.
- Alarm ne može da se zatvori dok je ljubimac napolju, osim ako se istovremeno pauzira perimetar ili prijavi nestanak. Razlog FALSE_ALARM je dozvoljen, ali vraća brojače na nulu: ako su i sledeće dve pozicije napolju, otvara se nov alarm.
- Obrada za jednog ljubimca mora biti serijska (`SELECT ... FOR UPDATE` nad `perimeter_states`), da dve istovremene pozicije ne naprave dupli alarm.
- Najmanji dozvoljen krug je poluprečnika 30 m. Ispod 50 m prikazati upozorenje o lažnim alarmima.
- Poligon mora biti ispravan: najmanje 3 tačke, bez samopresecanja.

### 6.3 Šetnja i transport

1. Vlasnik pritisne „Krećem u šetnju“, bira razlog i trajanje: 30 min, 1 h, 2 h ili tačno vreme (najviše 12 h). Podrazumevano je 1 h.
2. Perimetar prelazi u PAUSED. Pozicije se i dalje beleže i vlasnik ih vidi na mapi, a operater vidi oznaku „U šetnji do 18:30“. Alarmi za bateriju i gubitak veze ostaju aktivni.
3. Vlasnik pritisne „Vratili smo se“ i perimetar je ponovo ARMED.
4. Ako istekne planirano vreme:
   - ljubimac je unutar perimetra (dva glasa INSIDE): perimetar se sam aktivira i vlasnik dobija obaveštenje;
   - ljubimac je napolju ili je lokacija nepoznata: vlasnik dobija podsetnik, a posle 30 min bez odgovora otvara se alarm WALK_OVERDUE operateru.
5. Aktiviranje dok je poslednja poznata pozicija napolju ili je starija od 10 minuta traži dodatnu potvrdu. Posle potvrde brojači glasova kreću od nule i važe redovna pravila.
6. Vlasnik može da produži pauzu.

Pauziranje je bezbednosno osetljivo: kradljivac sa vlasnikovim telefonom mogao bi da ugasi zaštitu. Svako pauziranje se beleži i šalje potvrdu na sve prijavljene uređaje vlasnika.

### 6.4 Nestanak i krađa

Dugme „Prijavi nestanak“ (vlasnik ili operater), sa izborom izgubljen ili ukraden:

- status ljubimca je LOST, otvara se kritičan alarm, a pauza se prekida;
- uređaju se šalje komanda za najčešće slanje pozicije (ako podržava);
- operater dobija ekran za potragu: trag kretanja uživo, slike, opis, ponašanje, broj čipa, kontakti vlasnika i veterinara;
- dugme „Izvezi izveštaj“ pravi PDF za policiju ili veterinarsku stanicu: podaci o ljubimcu, slike, broj čipa, vremena i mesta kretanja.

## 7. Alarmi i obaveštenja

Cilj: alarm mora da stigne do nekoga i u tri ujutru, a da pružalac ne mora da plaća čoveka koji cele noći gleda u ekran.

### 7.1 Vrste

| Tip | Uslov | Ozbiljnost |
|---|---|---|
| PERIMETER_EXIT | potvrđen ili nepotvrđen izlazak (6.2) | kritično |
| PET_REPORTED_LOST | prijava nestanka ili krađe | kritično |
| COLLAR_REMOVED | uređaj javi skidanje (ako podržava) | kritično |
| DEVICE_OFFLINE | bez javljanja (`last_seen_at`) duže od 30 min ili 3 × interval slanja, šta je duže | visoko |
| WALK_OVERDUE | istekla šetnja bez odgovora | visoko |
| LOW_BATTERY | ispod 20%, ponovo ispod 10% | srednje / visoko |

DEVICE_OFFLINE dok je ljubimac OUTSIDE ili LOST ima kritičnu ozbiljnost.

### 7.2 Eskalacija za PERIMETER_EXIT i COLLAR_REMOVED

| Vreme | Šta sistem radi |
|---|---|
| odmah | glasan push vlasniku i dežurnom operateru, sa mapom; zvuk i crvena kartica na panelu |
| +1 min | ponovljen push |
| +2 min | **automatski poziv vlasniku** i SMS |
| +4 min | automatski poziv dežurnom operateru |
| +7 min | poziv i SMS rezervnom kontaktu vlasnika i adminu |
| +17 min i dalje | poziv vlasniku i adminu na svakih 10 min, najduže sat vremena; alarm ostaje otvoren |

- Eskalacija staje čim neko preuzme alarm ili se ljubimac vrati.
- Tekst poziva: „Reks je napustio dozvoljeni prostor. Pritisnite 1 da preuzmete alarm.“ Pritisak na 1 preuzima alarm. Samo javljanje na poziv ne važi kao preuzimanje, jer može da se javi govorna pošta.
- Vlasnik bez ispravnog push tokena ili sa isključenim obaveštenjima dobija poziv odmah, bez čekanja 2 minuta.
- Isti raspored važi i danju i noću. Vremena su u `app_settings`.
- Svaki korak se upisuje unapred kao red u bazi (`alarm_escalation_steps`), a `worker` ih izvršava. Restart servera ne sme da preskoči ni da ponovi korak.

### 7.3 Ko je preuzeo

- **Vlasnik („Vidim, idem po njega“)**: pozivi staju, operater vidi da je vlasnik preuzeo. Ako je ljubimac napolju i posle 15 min, vlasnik dobija pitanje „Treba li vam pomoć?“. Bez odgovora u narednih 5 min alarm prelazi dežurnom operateru push-om i pozivom.
- **Vlasnik („Sa mnom je“)**: perimetar se pauzira na 1 h i alarm se zatvara sa razlogom OWNER_WALK.
- **Vlasnik („Treba mi pomoć“)**: dežurni operater odmah dobija push i poziv.
- **Operater preuzme**: vlasnik dobija „Operater Marko prati kretanje“, a mapa mu ostaje dostupna.
- **Rezervni kontakt** nema nalog. Ako u pozivu pritisne 1, alarm se vodi kao preuzet sa njegovim imenom, a vlasnik i operater dobijaju obaveštenje. Dalje važi isto pravilo od 15 minuta kao za vlasnika.

### 7.4 Dežurstvo

- Admin u panelu pravi raspored: ko je dežuran i ko je rezerva.
- Dežurni operater ne mora da sedi za računarom: alarm mu stiže u mobilnu aplikaciju i pozivom.
- Ako nema dežurnog, njegovi koraci idu adminu. Panel upozorava na nepokrivene termine u narednih 7 dana.

### 7.5 Ostali alarmi

- PET_REPORTED_LOST: odmah push i poziv dežurnom operateru, posle 5 min adminu. Vlasnika ne zvati, on je i prijavio.
- DEVICE_OFFLINE: push vlasniku i operateru, SMS vlasniku posle 15 min. Poziv samo ako je alarm kritičan (tada važi 7.2).
- WALK_OVERDUE: push vlasniku i operateru, bez poziva.
- LOW_BATTERY: push vlasniku; ispod 10% i SMS, i zadatak operateru.

### 7.6 Ograničenja telefona

- **iPhone**: koristiti nivo Time Sensitive. On probija režim Focus, ali ne i prekidač za nečujni režim. Za to je potrebna Apple dozvola Critical Alerts: zahtev podneti na početku projekta, ali ne računati na odobrenje. Aplikacija mora da radi dobro i bez nje.
- **Android**: poseban kanal „Alarm“ najviše važnosti, sa sopstvenim zvukom i vibracijom. Ne oslanjati se na prikaz preko celog ekrana (`USE_FULL_SCREEN_INTENT`), jer ga Google Play ukida aplikacijama koje nisu za pozive ili budilnik.
- **I telefonski poziv može biti nečujan.** Pozivi zato uvek idu sa istog broja, a aplikacija pri prvom pokretanju vodi vlasnika da taj broj sačuva u kontakte i dozvoli mu zvonjavu u nečujnom režimu (Emergency Bypass na iPhone-u, izuzetak za Ne uznemiravaj na Androidu).
- **Probni alarm** je obavezan korak pri prvom pokretanju: stiže pravi push i pravi poziv. Kasnije je dostupan u podešavanjima, uz ograničenje broja poziva dnevno.
- Aplikacija pri svakom otvaranju proverava dozvole za obaveštenja i javlja ih serveru. Ako su isključene, na početnom ekranu stoji crveno upozorenje.

### 7.7 Tehnički zahtevi

- Kanali su iza interfejsa `PushProvider`, `VoiceProvider`, `SmsProvider`, `EmailProvider`. U razvoju sve ide u log, a lažni `VoiceProvider` može da simulira javljanje, pritisak na 1, govornu poštu i nejavljanje.
- Za poziv i SMS napraviti jedan pravi adapter (Twilio ili Infobip). Izbor potvrditi sa vlasnikom projekta posle provere cene i prikaza broja u Srbiji.
- SMS pisati bez kvačica i do 160 znakova, da se ne naplaćuje kao više poruka. U SMS ne stavljati koordinate, već link koji otvara aplikaciju.
- Webhook provajdera poziva proverava potpis.
- Dnevno ograničenje troška za pozive i SMS, uz upozorenje adminu. Ograničenje nikada ne blokira kritičan alarm.
- Zvuk na panelu traži jedan klik. Panel na početku smene traži „Uključi zvuk“ i jasno prikazuje ako je isključen.
- Ako WebSocket padne, prikazati „Veza prekinuta“ i osvežavati na 10 s.

## 8. Ekrani

### Mobilna aplikacija: vlasnik

1. **Početna**: mapa sa ljubimcem uživo i perimetrom, status („Kod kuće“, „U šetnji do 18:30“, „Van perimetra“), veliko dugme za šetnju ili povratak, baterija ogrlice i **vreme poslednje lokacije**. Stara lokacija se jasno označava, nikada se ne prikazuje kao trenutna.
2. **Alarm**: otvara se iz obaveštenja. Mapa sa tragom, udaljenost, dugmad „Vidim, idem po njega“, „Sa mnom je“, „Treba mi pomoć“, „Navigacija“ (otvara Google ili Apple mape) i „Pozovi operatera“.
3. **Istorija**: kretanje po danu, do 30 dana unazad.
4. **Ljubimac**: izmena podataka, slika, adrese, veterinara i usluga; podsetnici za vakcine.
5. **Prijavi nestanak**: uvek dostupno, uz potvrdu.
6. **Profil**: kontakt, rezervni kontakt, provera obaveštenja, probni alarm, zahtev za izvoz podataka i brisanje naloga.
7. Više ljubimaca na jednom nalogu. Pauziranje važi po ljubimcu, uz opciju „svi“.

Dugme „Osveži lokaciju“ traži od ogrlice novu poziciju, najviše jednom u minutu i samo ako uređaj to podržava.

Lokacija telefona nije obavezna. Traži se samo dok je aplikacija otvorena, kada vlasnik želi da vidi sebe na mapi. Lokaciju telefona ne slati na server.

Dugme za šetnju ne sme da prikaže uspeh pre odgovora servera. Bez interneta jasno piše da perimetar nije promenjen.

### Mobilna aplikacija: dežurni operater

1. **Alarmi**: otvoreni na vrhu, preuzimanje jednim dodirom.
2. **Mapa** svih ljubimaca, sa filterom po stanju.
3. **Ljubimac**: slika, opis, ponašanje, trag kretanja, pozivanje vlasnika jednim dodirom.
4. **Moje dežurstvo**.

### Interni panel (računar)

1. **Mapa uživo**: svi ljubimci, boja po stanju (zeleno unutra, žuto provera, crveno napolju, plavo šetnja, sivo bez veze), grupisanje markera, filteri, pretraga po imenu, vlasniku, telefonu, IMEI-ju ili broju čipa. Satelitski i običan prikaz.
2. **Alarmi**: otvoreni na vrhu sa proteklim vremenom, preuzimanje jednim klikom, vremenska linija, zatvaranje uz razlog.
3. **Ljubimac**: podaci, slike, veterinar, ogrlica, perimetar, istorija kretanja sa izborom perioda i animacijom, alarmi.
4. **Crtanje perimetra**: krug ili poligon, pomeranje tačaka, prikaz adrese boravka i poslednjih 7 dana kretanja kao pomoć.
5. **Vlasnici** (sa slanjem pozivnice), **Uređaji i ogrlice** (stanje, baterija, zaduženje, povraćaj), **Veterinarske stanice**, **Zadaci**, **Dežurstva**.
6. **Admin**: korisnici, podešavanja, audit log.

Dizajn: krupan tekst na telefonu, dovoljan kontrast, svetla i tamna tema, status nikada samo bojom (uvek i tekst ili ikona).

## 9. API (glavne rute)

```
POST   /api/auth/login | /logout | /refresh | /forgot-password | /reset-password
POST   /api/invitations               POST /api/invitations/accept
GET    /api/me                        POST /api/me/data-export | /deletion-request
POST   /api/me/devices                {platform, push_token, notifications_enabled}
POST   /api/me/test-alarm

GET    /api/pets                      POST /api/pets
GET    /api/pets/{id}                 PATCH /api/pets/{id}
POST   /api/pets/{id}/photos
GET    /api/pets/{id}/positions?from&to
GET    /api/pets/{id}/perimeter       PUT  /api/pets/{id}/perimeter
POST   /api/pets/{id}/perimeter/pause   {reason, resume_at}
POST   /api/pets/{id}/perimeter/resume  {confirm_outside}
POST   /api/pets/{id}/locate-now
POST   /api/pets/{id}/lost-report     POST /api/pets/{id}/lost-report/close
GET    /api/pets/{id}/vet-services    POST /api/pets/{id}/vet-services

GET    /api/alarms?status             POST /api/alarms/{id}/acknowledge
POST   /api/alarms/{id}/notes         POST /api/alarms/{id}/resolve
POST   /api/alarms/{id}/with-me       POST /api/alarms/{id}/need-help

CRUD   /api/owners  /api/devices  /api/collars  /api/vet-clinics  /api/users  /api/duty-shifts
POST   /api/devices/{id}/assign       POST /api/devices/{id}/return
GET    /api/live/positions            WS   /api/ws/live   (server filtrira po ulozi)
POST   /webhooks/voice                (provera potpisa provajdera)
POST   /internal/traccar/positions    (nije dostupno sa interneta)
```

Pause i resume su idempotentni. Liste imaju straničenje. Greške imaju stalan oblik: `code`, `message`, `fields`.

## 10. Simulator

Skripta `tools/simulator` glumi ogrlicu: šalje pozicije u Traccar preko OsmAnd protokola (HTTP, port 5055), tako da se testira ceo tok. Port 5055 je otvoren samo u razvoju.

```
python -m simulator --imei 000000000000001 --scenario escape --speed 10
```

| Scenario | Očekivani rezultat |
|---|---|
| `inside` | bez alarma |
| `jitter` | skokovi do 25 m preko ivice, bez alarma |
| `single_spike` | jedna tačka 300 m dalje, pa povratak: SUSPECT, bez alarma |
| `escape` | tačno jedan PERIMETER_EXIT |
| `escape_signal_lost` | jedna tačka napolju, pa tišina: nepotvrđen alarm posle 3 min |
| `walk` | pauza, izlazak, povratak: bez alarma |
| `walk_forgotten` | povratak bez pritiska na dugme: perimetar se sam aktivira |
| `walk_overdue` | ostaje napolju: podsetnik, pa WALK_OVERDUE |
| `offline` | prestanak slanja: DEVICE_OFFLINE |
| `low_battery` | po jedan alarm na 20% i 10% |
| `late_batch` | zakasnele pozicije pogrešnim redom: ispravna istorija, bez duplog alarma |
| `escape_return` | izlazak pa povratak: eskalacija staje, alarm se zatvara posle 10 min |

Eskalaciju testirati sa kontrolisanim satom (bez čekanja) za ove slučajeve: niko ne reaguje, vlasnik preuzme pritiskom na 1, javi se govorna pošta, vlasnik preuzme pa ne reaguje dalje, nema dežurnog, push isključen, restart servera između dva koraka.

Seed skripta: 1 admin, 2 operatera, 5 vlasnika, 8 ljubimaca, uređaji i perimetri u Novom Sadu. Lozinke se generišu pri pokretanju i ispisuju u terminal; ne upisuju se u repozitorijum.

## 11. Bezbednost i privatnost

- Lozinke: Argon2id. Panel koristi `HttpOnly`, `Secure`, `SameSite` kolačić uz zaštitu od CSRF-a.
- Mobilna aplikacija koristi kratkotrajan access token i refresh token koji se menja pri svakoj upotrebi. Refresh token se čuva samo u SecureStore (Keychain / Keystore). Odjava i promena lozinke poništavaju tokene i push na tom telefonu.
- Dvofaktorska prijava (TOTP) obavezna za ADMIN i OPERATOR pre puštanja u rad.
- Ograničenje broja pokušaja na prijavi, resetu lozinke i javnim rutama.
- Slike nisu javne: isporučuju se kroz proveru dozvole ili kratkotrajan potpisan link. Proveriti tip i veličinu fajla i ukloniti EXIF (može da sadrži lokaciju).
- Tajne samo u `.env`. U repozitorijumu je samo `.env.example`.
- Traccar panel i `/internal/*` nisu dostupni sa interneta. Javni su samo HTTPS (API, panel, webhook poziva) i port za protokol ogrlice.
- Kretanje ljubimca otkriva kretanje i navike vlasnika, pa se tretira kao lični podatak. Pristup istoriji kretanja beleži se u audit log.
- Pozicije se čuvaju 90 dana, pa se brišu, osim onih vezanih za alarm ili prijavu nestanka (2 godine). Rokovi su u podešavanjima.
- Vlasnik može da zatraži izvoz i brisanje svojih podataka. Pri prihvatanju pozivnice beleži se prihvatanje uslova.
- Ako uređaj ima mikrofon, funkcija slušanja se ne podržava ni u interfejsu ni u API-ju.
- Dnevni backup baze i dokumentovan postupak vraćanja koji je bar jednom isproban.

## 12. Nefunkcionalni zahtevi

- Od prijema pozicije na serveru do prikaza u aplikaciji i na panelu, i do slanja push obaveštenja: do 3 s. Ukupno kašnjenje alarma pre svega zavisi od intervala slanja ogrlice.
- Ciljno opterećenje prve verzije: 500 uređaja, pozicija na 30 s.
- `GET /health` proverava bazu, Traccar i to da je `worker` živ. Ako `worker` stane duže od 2 min, admin dobija upozorenje. Proveru radi spoljni servis za nadzor, jer server koji je pao ne može sam da javi da je pao.
- Podržati iOS i Android verzije koje podržava izabrani Expo SDK. Server može da zahteva najmanju verziju aplikacije.
- Strukturisani logovi, bez lozinki i tokena.

## 13. Faze

| Faza | Sadržaj | Gotovo kada |
|---|---|---|
| 1. Osnova | repo, Docker Compose, baza, migracije, prijava, uloge, prazna mobilna aplikacija i panel, CI | `docker compose up` podiže server i panel; prijava radi na telefonu i panelu; testovi dozvola prolaze |
| 2. Podaci | vlasnici, pozivnice, ljubimci, slike, veterinari, usluge | operater unosi ljubimca u panelu; vlasnik u aplikaciji vidi i menja samo svoje |
| 3. Praćenje | Traccar, uređaji, zaduženja, simulator, mapa uživo i istorija u aplikaciji i panelu | simulirani pas se kreće po mapi na telefonu; vlasnik ne može da dobije tuđu poziciju |
| 4. Perimetar | crtanje, algoritam 6.2, otvaranje i zatvaranje alarma u bazi | scenariji `inside`, `jitter`, `single_spike`, `escape`, `escape_signal_lost`, `escape_return`, `late_batch` prolaze automatski |
| 5. Šetnja i nestanak | pauza, automatsko aktiviranje, prijava nestanka, izveštaj | `walk`, `walk_forgotten` i `walk_overdue` prolaze |
| 6. Alarmi | push, poziv, SMS, eskalacija, dežurstva, probni alarm, ekran alarma | `offline`, `low_battery` i svi slučajevi eskalacije iz poglavlja 10 prolaze; push i poziv stižu na pravi iPhone i Android |
| 7. Puštanje u rad | TOTP, audit log, brisanje podataka, backup, VPS, HTTPS, nadzor, objava u prodavnicama | backup vraćen na čistom serveru; aplikacija dostupna preko TestFlight-a i zatvorenog testa na Google Play-u |
| 8. Prava ogrlica | povezivanje prvog uređaja, podešavanje intervala i praga | 14 dana testa na terenu sa zabeleženim lažnim i propuštenim alarmima |

### Priprema koju radi vlasnik projekta, ne Claude Code

- Apple Developer nalog (99 USD godišnje) i Google Play nalog (25 USD jednom). Najbolje na ime firme.
- Novi **lični** Google Play nalog mora da ima zatvoren test sa najmanje 12 testera tokom 14 dana u nizu pre objave.
- Zahtev Apple-u za Critical Alerts.
- Nalog za pozive i SMS, registracija imena pošiljaoca za Srbiju.
- Google Cloud projekat sa ključevima i ograničenjem troška, Firebase projekat za Android push.
- Politika privatnosti na javnoj adresi. Za Apple i Google pregled pripremiti probni nalog sa simuliranim ljubimcem.

### Nije deo prve verzije

Naplata, crtanje perimetra na telefonu, deljenje lokacije sa članovima porodice, više pružalaca usluge, praćenje zdravlja i aktivnosti, QR kod na ogrlici sa javnom stranicom „našao sam ljubimca“, kućna Wi-Fi zona za uštedu baterije.

## 14. Struktura repozitorijuma

```
pet-tracker/
  CLAUDE.md
  docker-compose.yml
  .env.example
  backend/
    app/
      api/  models/  schemas/  services/
      geofence/        # čista logika, bez baze i mreže
      notifications/   # adapteri: push, poziv, SMS, email
      escalation/      # čista logika eskalacije
      worker.py
    alembic/
    tests/
  mobile/                # Expo aplikacija
    app/                 # rute: (owner)/, (operator)/, auth/
    src/
    .maestro/
  panel/                 # interni panel za računar
    src/
  packages/
    api-client/          # generisan iz OpenAPI šeme
  infra/
    traccar/  caddy/
  tools/
    simulator/
  docs/
```
