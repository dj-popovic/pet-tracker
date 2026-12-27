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

## Predloženo, potvrditi pre navedene faze

| Faza | Predlog                                                                                 |
| ---- | --------------------------------------------------------------------------------------- |
| 3    | Simulator uz `--speed` počinje u prošlosti; testovi koriste kontrolisani sat            |
| 3    | Pozicija pripada ljubimcu koji je bio zadužen u trenutku `fix_time`                     |
| 3    | Token za Traccar ide kroz `CONFIG_USE_ENVIRONMENT_VARIABLES` i `FORWARD_HEADER`         |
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
