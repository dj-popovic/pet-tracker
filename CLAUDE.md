# pet-tracker

GPS praćenje kućnih ljubimaca: mobilna aplikacija, interni panel i server.
Specifikacija je u `docs/SPECIFIKACIJA.md`, a dogovorene izmene u `docs/ODLUKE.md`.
Nerešena pitanja su u `docs/OTVORENA-PITANJA.md`: novo upiši tamo, a rešeno preseli u odluke.
Ako se razlikuju, važe odluke.

## Pravila rada

- Radi fazu po fazu (poglavlje 13). Posle svake faze pokreni testove, pokaži šta radi i stani dok
  ne dobiješ potvrdu.
- Ne dodaji funkcije kojih nema u specifikaciji. Ako nešto nedostaje ili je protivrečno, pitaj.
- Pre instaliranja paketa proveri aktuelne stabilne verzije i zvaničnu dokumentaciju. Za Expo,
  push obaveštenja, Google Maps i Traccar nemoj da se oslanjaš na pamćenje.
- Fizički GPS uređaj ne postoji. Sve mora da radi i da se testira preko simulatora (poglavlje 10).
- Logika perimetra (poglavlje 6) je najvažniji deo sistema. Prvo testovi, pa kod.
- Tekst u interfejsu je na srpskom (latinica). Kod, tabele, API i komentari su na engleskom.
- Za svaki ekran koristi skill `ui-ux-pro-max` i pravila iz `docs/DIZAJN.md`.
- Lozinke, kodovi i tokeni ne smeju u log, audit log ni repozitorijum.

## Pokretanje

Potrebno: Docker, Python 3, Node 22.18+, pnpm i uv.

```bash
python3 tools/init_env.py                          # jednom: pravi .env sa tajnama
docker compose up -d --build --wait                # panel i API: http://localhost:8090
docker compose exec api python -m app.seed         # probni nalozi, ispisuje nove lozinke
python3 tools/emails.py                            # "poslati" mejlovi: kodovi i pozivnice
```

Mobilni ekrani u pretraživaču, samo za probu: `docker compose --profile demo up -d --build --wait`,
pa http://localhost:8091. Isto pokreće `.devcontainer/` u GitHub Codespaces. Ručno testiranje:
`docs/TESTIRANJE.md` (dopuni ga u svakoj fazi).

Ogrlicu glumi simulator (`tools/simulator`, bez paketa; scenariji iz poglavlja 10):

```bash
cd tools && python3 -m simulator --imei 000000000000001 --scenario walk   # ili --imei all
```

Sa `--protocol watch --tracker-id BROJ` glumi pravu ogrlicu: njen protokol, preko TCP-a, i prima komande.
Izbor, povezivanje i proba prave ogrlice, i izveštaj `app.field_test`: `docs/OGRLICA.md`.

Panel tokom razvoja: `pnpm --filter panel dev` (API ide na `localhost:8090`).
Mobilna aplikacija: `docs/TELEFON.md`.

Server, HTTPS, rezervne kopije i vraćanje: `docs/SERVER.md`. Objava aplikacije: `docs/PRODAVNICE.md`.
Ništa što se plaća (server, domen, nalozi, poruke) ne kupuj i ne uključuj bez potvrde.

## Testovi

```bash
# Baza samo za testove. Testovi u njoj brišu i prave bazu `pet_tracker_test`.
docker run -d --name pt-test-db -p 127.0.0.1:5433:5432 \
  -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test postgis/postgis:18-3.6
cd backend && uv run pytest -n auto && uv run ruff check . && uv run ruff format --check .

pnpm install && pnpm lint && pnpm typecheck && pnpm test

# Panel i mobilni ekrani u pretraživaču, uz pokrenut docker compose --profile demo
SEED_ACCOUNTS=$(docker compose exec -T api python -m app.seed --json) pnpm --filter panel e2e
```

Prijava je ograničena na 5 pogrešnih pokušaja za 15 minuta po nalogu i adresi.

## Migracije

Pokreću se same pri `docker compose up`. Nova migracija, iz `backend/`, prema bazi koju prave testovi (prvo pokreni `uv run pytest tests/test_system.py`):

```bash
export DATABASE_URL=postgresql+psycopg://test:test@127.0.0.1:5433/pet_tracker_test
uv run alembic upgrade head
uv run alembic revision --autogenerate --rev-id 0002 -m "opis"
```

Pregledaj generisan fajl. Alembic ne primećuje izmene `CHECK` ograničenja.

## Generisani fajlovi

- Posle svake izmene API-ja: `pnpm api:generate`. CI pada ako klijent nije ažuran.
- Posle izmene boja u `packages/design-tokens/src/index.ts`: `pnpm tokens:generate`.

## Gde je šta

- `backend/app/services/permissions.py`: tabela dozvola iz poglavlja 1. Svaka nova ruta ide kroz
  `require` ili `ensure_access`. Tuđ resurs je uvek 404.
- `backend/app/services/auth.py`: prijava, tokeni, sesije panela, reset lozinke.
- `mobile/src/session/session.ts`: prijava na telefonu. Bez interneta korisnik ostaje prijavljen.
- `packages/api-client/src/errors.ts`: srpski tekst za svaki kod greške.
- `packages/domain`: zajedničko za panel i telefon. Forme (`forms.ts`), srpski nazivi, datumi i
  podsetnici. Novo polje se dodaje tu, pa ga dobiju oba.
- `backend/app/services/tracking.py`: prijem pozicija, uređaji u Traccaru, propuštene pozicije i alarm
  „Skinuta ogrlica“. Traccar uređaj zna po `Device.unique_id`: broj koji ogrlica šalje, ili IMEI.
- `backend/app/services/perimeter.py`: poglavlje 6. Pravila su čiste funkcije (`classify`,
  `next_standing`), a stanje se menja samo pod zaključanim redom (`lock_state`). Testovi:
  `backend/tests/test_perimeter.py`.
- `backend/app/services/alarms.py`: otvaranje, vremenska linija i zatvaranje alarma.
- `backend/app/services/walks.py`: pauza perimetra i šta se dešava kada istekne. `lost.py` i
  `lost_pdf.py`: prijava nestanka i izveštaj. Redovi se uvek zaključavaju istim redom: ljubimac,
  `perimeter_states`, pa alarmi.
- `backend/app/services/escalation.py`: ko se i kada obaveštava (poglavlje 7). `dispatch.py` izvršava
  korake i prima odgovore, a `collar_watch.py` pazi na ogrlice bez veze i baterije. `messages.py`
  šalje: za sada samo upisuje u bazu, **ništa ne napušta sistem** i ne sme bez potvrde vlasnika
  projekta, jer se plaća. Redove zaključavaj sa `key_share=True` kada na njih pokazuju druge tabele.
- `backend/app/services/totp.py`: dvostruka prijava zaposlenih. `CurrentUser` u `api/deps.py` odbija
  zaposlenog koji je mora imati, a nema.
- `backend/app/services/audit.py`: svaka radnja je u `AuditAction`, a naziv u
  `packages/domain/src/admin.ts`. Tamo su i nazivi podešavanja (`admin_settings.py`).
- `backend/app/services/retention.py`: šta se briše i kada. `personal_data.py`: izvoz i brisanje
  vlasnika. **Nova tabela sa podacima o vlasniku ili ljubimcu mora da uđe u oba smera**, izvoz i
  brisanje; test brisanja traži zaostale veze.
- `backend/app/services/watchdog.py`: upozorava kada stane `worker` ili kopija.
- `infra/backup`, `infra/caddy/production.Caddyfile`, `docker-compose.production.yml`: samo za server.
- `mobile/src/ui/SimulatedMessages.tsx`: simulirana obaveštenja i pozivi na telefonu.
- `packages/domain/src/walks.ts`, `lost.ts`: forme i pravila za iste ekrane na panelu i telefonu.
- `packages/domain/src/perimeter.ts`: crtanje perimetra. Ekran je `panel/src/pages/PerimeterPage.tsx`.
- `backend/app/services/live.py`: veza uživo. Baza javlja promenu (`pg_notify`), a API je šalje
  samo onima koji smeju da je vide.
- `packages/domain/src/live.ts`: ista veza na strani panela i telefona, i stanja na mapi.
- `packages/web-map`: mapa za panel i probu u pretraživaču (Google ili OpenStreetMap). Na telefonu
  je `mobile/src/ui/MapView.tsx`. Ekrani znaju samo za `MapView`.
- `mobile/app.config.ts`: dodaje ključeve za mape u `app.json`.
- `mobile/src/platform`, `*.web.ts`: razlike između telefona i probe u pretraživaču.
