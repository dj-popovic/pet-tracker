# Server: postavljanje, rezervne kopije i nadzor

Pokretanje sa HTTPS-om, prvi administrator, rezervna kopija i vraćanje isprobani su na računaru, sa
`DOMAIN=localhost`. **Nije isprobano**: pravi server i domen, zaštitni zid, kopija van servera, spoljni
nadzor i ažuriranje servera koji radi. Server i domen se plaćaju; cene su u `docs/OTVORENA-PITANJA.md`.

**Za sada samo probni server.** Poruke su simulirane, pa sistem ne bi nikoga probudio. Zato se
`ENVIRONMENT=production` odbija, a `staging` je isti u svemu ostalom: HTTPS, obavezna dvostruka
prijava, bez API dokumentacije.

## 1. Šta je potrebno

- Server u EU sa Ubuntu 24.04 ili Debian 13, 4 GB memorije i 40 GB diska za početak, i Docker sa
  dodatkom Compose 2.24.4 ili novijim.
- Domen čiji A (i AAAA) zapis pokazuje na server. Bez toga HTTPS sertifikat ne može da se dobije.
- Google ključ za panel (`docs/TELEFON.md`). OpenStreetMap je samo za razvoj.

Zaštita na samom serveru, pre bilo čega drugog:

- prijava na server samo SSH ključem, bez lozinke, i automatska bezbednosna ažuriranja;
- u zaštitnom zidu provajdera otvoreni samo portovi 22, 80 i 443. Docker sam otvara portove i
  zaobilazi `ufw`, pa podesi zid kod provajdera. Port za ogrlice (5093)
  otvori tek kada imaš ogrlicu, `docs/OGRLICA.md`.

## 2. Prvo pokretanje

```bash
git clone https://github.com/dj-popovic/pet-tracker.git && cd pet-tracker
```

```bash
python3 tools/init_env.py --domain panel.primer.rs
```

Ovo pravi `.env` sa tajnama, uključuje HTTPS i svakodnevnu rezervnu kopiju. **Sačuvaj `SECRET_KEY`
iz `.env` u menadžeru lozinki**, odvojeno od rezervnih kopija.

```bash
docker compose up -d --build --wait
```

Prvi administrator. Kod za lozinku se ispisuje samo ovde:

```bash
docker compose exec api python -m app.admin create ime@primer.rs Ime Prezime 0641234567
```

Otvori `https://panel.primer.rs`, izaberi „Imam pozivnicu“ i postavi lozinku. Posle prijave panel
traži dvostruku prijavu. Napravi odmah i drugog administratora: samo on može da pomogne kada neko
izgubi telefon. Ako si jedini, pomaže komanda na serveru:

```bash
docker compose exec api python -m app.admin reset-totp ime@primer.rs
```

`python -m app.seed` pravi probne naloge. Na serveru ga pokreni samo dok nema pravih korisnika.

## 3. Rezervne kopije

Svake noći u 03:30 nastaje `backups/<datum>` sa obe baze i slikama. Kopija dobija ime tek kada je cela
i kada može da se pročita. Čuvaju se 14 dana. Ako nova ne stigne 36 sati, administratori dobijaju
upozorenje, a stanje se vidi u Podešavanjima.

Kopija odmah, na primer pre ažuriranja:

```bash
docker compose exec backup backup now
```

**Kopija na istom serveru ne pomaže kada server propadne.** Svakodnevno je pošalji na drugo mesto,
šifrovanu, na primer alatom `restic` kod drugog provajdera u EU. Ovo nije napravljeno, jer traži nalog
koji se plaća. U kopiji su svi lični podaci, pa je čuvaj kao i sam server. Traccar baza u njoj
pokriva samo poslednjih 14 dana.

### Vraćanje

Isprobano 28.12.2026. na praznoj instalaciji sa novim lozinkama: 29 korisnika, 19 ljubimaca, 4.273
lokacije i slike vraćeni su za 11 sekundi. Posle toga su prijava, slike, HTTPS i `/health` radili.
Ponovi probu bar dva puta godišnje.

1. Uradi korak 2 do `docker compose up`, ali ga **ne pokreći**.
2. U `.env` upiši stari `SECRET_KEY`. Bez njega svi moraju ponovo da se prijave, a zaposleni ponovo da
   podese kodove. Ostale lozinke mogu da budu nove.
3. Prekopiraj kopiju u `backups/`, pa vidi šta postoji i vrati je:

```bash
docker compose run --rm backup /usr/local/bin/restore
```

```bash
docker compose run --rm backup /usr/local/bin/restore 2026-12-28_033000
```

4. Pokreni sve i proveri:

```bash
docker compose up -d --build --wait
```

```bash
curl https://panel.primer.rs/health
```

Na serveru koji već ima podatke skripta odbija da radi. Prvo zaustavi ostalo, pa dodaj `--replace`. To
**briše** podatke koji su sada tu:

```bash
docker compose stop api worker traccar backup
```

```bash
docker compose run --rm backup /usr/local/bin/restore 2026-12-28_033000 --replace
```

Posle vraćanja starije kopije:

- **Ponovo obriši podatke vlasnika** koji su obrisani posle te kopije. Vratili su se zajedno sa njom.
  Zato datum i ime svakog brisanja vodi i van sistema, dok se kopije ne obnove (14 dana).
- Pregledaj otvorene alarme. Oni iz trenutka kopije nastavljaju sa obaveštavanjem.
- Pregledaj perimetre i pauze koji su menjani posle te kopije.

## 4. Nadzor

`https://panel.primer.rs/health` vraća 200 kada rade baza, Traccar i `worker`, a inače 503.

- Ako `worker` stane duže od 2 minuta, ili kopija kasni, server sam obaveštava administratore. Za sada
  je i to obaveštenje simulirano.
- Server koji je pao to ne može. Zato ovu adresu mora da proverava **spoljni servis** na svaki minut, i
  da šalje SMS ili poziv kada dva puta zaredom ne dobije 200. Nalog otvaraš ti.
- Stanje se vidi i na panelu: Podešavanja → Stanje sistema.

```bash
docker compose ps
```

```bash
docker compose logs --since 1h api worker
```

## 5. Ažuriranje

```bash
docker compose exec backup backup now
```

```bash
git pull && docker compose up -d --build --wait
```

Migracije se pokreću same. Praćenje staje na nekoliko sekundi, a pozicije koje stignu u međuvremenu
Traccar čuva, pa se preuzimaju posle. Ako nova verzija servera ne radi sa starom aplikacijom, u
Podešavanjima povećaj „Najstariju dozvoljenu verziju“, ali tek kada je nova u obe prodavnice.

## 6. Šta je otvoreno prema internetu

Samo 80 i 443, kroz Caddy (`infra/caddy/routes.caddy`): panel, `/api` i `/health`. Traccar, baza i
`/internal/*` se ne vide.

Port za ogrlice je zatvoren dok u `.env` ne upišeš `COLLAR_BIND=0.0.0.0` (`docs/OGRLICA.md`). Port
simulatora na serveru ne postoji.

## 7. Proba na računaru

U posebnom folderu, da se ne pomeša sa razvojem. Portovi 80 i 443 moraju da budu slobodni.
Pregledač upozorava na sertifikat, jer ga Caddy za `localhost` potpisuje sam.

```bash
python3 tools/init_env.py --domain localhost
```

```bash
docker compose -p pt-server up -d --build --wait
```

Brisanje probe, sa svim njenim podacima:

```bash
docker compose -p pt-server down -v
```
