# pet-tracker

GPS praćenje kućnih ljubimaca: mobilna aplikacija, interni panel i server.
Specifikacija je u `docs/SPECIFIKACIJA.md`, a dogovorene izmene u `docs/ODLUKE.md`.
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
docker compose up -d --build --wait                # panel i API: http://localhost:8080
docker compose exec api python -m app.seed         # probni nalozi, ispisuje nove lozinke
docker compose logs api | grep '"email"'           # poslati kodovi za reset lozinke
```

Panel tokom razvoja: `pnpm --filter panel dev` (API ide na `localhost:8080`).
Mobilna aplikacija: `docs/TELEFON.md`.

## Testovi

```bash
# Baza samo za testove. Testovi u njoj brišu i prave bazu `pet_tracker_test`.
docker run -d --name pt-test-db -p 127.0.0.1:5433:5432 \
  -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test postgis/postgis:18-3.6
cd backend && uv run pytest && uv run ruff check . && uv run ruff format --check .

pnpm install && pnpm lint && pnpm typecheck && pnpm test

# Panel u pretraživaču, uz pokrenut docker compose
SEED_ACCOUNTS=$(docker compose exec -T api python -m app.seed --json) pnpm --filter panel e2e
```

Prijava je ograničena na 5 pogrešnih pokušaja za 15 minuta po nalogu i adresi.

## Migracije

Pokreću se same pri `docker compose up`. Nova migracija, iz `backend/`, prema test bazi:

```bash
export DATABASE_URL=postgresql+psycopg://test:test@127.0.0.1:5433/test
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
