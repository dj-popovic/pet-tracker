# Prava ogrlica: izbor, povezivanje i 14 dana probe

Nijedna ogrlica još nije kupljena. Sve ispod je isprobano samo sa simulatorom, koji preko istog
protokola glumi pravu ogrlicu. **Komande za samu ogrlicu i njeno ponašanje nisu isprobani.**

## 1. Šta ogrlica mora da ima

Pitaj prodavca pre kupovine i traži odgovor u pisanom obliku:

- **Sopstveni server**: adresa i port servera mogu da se promene, SMS-om ili programom. Bez ovoga
  ogrlica ne može da se koristi. Većina ogrlica iz prodavnica radi samo sa aplikacijom proizvođača.
- **4G (LTE)**, sa opsezima koje koriste mreže u Srbiji. Proveri ih kod operatera. Ogrlica koja ima
  samo 2G ili 3G nije dobar izbor za više godina.
- **Protokol `watch`** u [Traccaru](https://www.traccar.org/protocols/), port 5093. Od pet proverenih
  protokola jedini u Traccaru 6.9.1 podržava sve tri stvari koje koristimo: komandu za novu lokaciju,
  komandu za češće slanje i alarm da je ogrlica skinuta.
- **Senzor skidanja**, ako želiš alarm „Skinuta ogrlica“. Mnogi modeli ga nemaju.
- **Bez mikrofona.** Neke `watch` ogrlice mogu da se slušaju na daljinu. Sistem to ne podržava i ne
  sme da podržava. Ako model ima mikrofon, izaberi drugi.
- **Težina** prema životinji. Za mačke i male pse pitaj veterinara koliko sme da nosi.

### Kandidati

Podaci su sa interneta, 28.12.2026. Ništa nije isprobano, a cene nisu pouzdane.

| Model               | Za                                                                                                                                                                                 | Protiv ili nepoznato                                                                                                                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TKSTAR TK911 Pro 4G | Protokol `watch`, server se menja SMS-om, [korisnici ga koriste sa Traccarom](https://www.traccar.org/forums/topic/pet-tracker-tk911-pro-4g-working-solution-with-home-assistant/) | 41 g, pa nije za mačke. [Proizvođač](http://tkstargps.com/Product/tk911pro4gtkstarwinnespetgpstracker.html) ne pominje alarm za skidanje, a jedan oglas pominje mikrofon: **proveri oba** |
| PAJ Pet Finder 4G   | Evropski prodavac, [radi sa Traccarom](https://www.traccar.org/forums/topic/configure-paj-pet-finder-4g-for-traccar/page/11)                                                       | Protokol `huabao` (port 5015): bez dugmeta „Osveži lokaciju“, a korisnici prijavljuju teškoće pri podešavanju                                                                             |
| Mictrack MT710      | [Objavljen protokol, baterija 650 mAh, IP68](https://flespi.com/devices/mictrack-mt710)                                                                                            | LTE-M i NB-IoT, sa 2G kao rezervom. Nije potvrđeno da te mreže rade u Srbiji. Traccar mu ne šalje komande                                                                                 |
| Eview EV-206M       | [Oko 19 g](https://gps-trace.com/en/devices/eview-ev-206m), pa dolazi u obzir za mačke                                                                                             | Isto pitanje mreže kao iznad. Protokol `minifinder2` (port 5187): bez komandi i bez alarma za skidanje                                                                                    |

Predlog: **jedan** TK911 Pro 4G za psa, kao uzorak, pošto prodavac potvrdi da nema mikrofon. Za mačke
odgovarajući model još nije nađen.

### SIM kartica

Potrebni su podaci i SMS (za podešavanje), bez glasa. Potrošnja zavisi od učestalosti slanja, pa je
izmeri tokom probe. Cene za kartice za uređaje u Srbiji nisu nađene: pitaj mts, Yettel i A1. Isključi
PIN na kartici pre stavljanja u ogrlicu i saznaj APN mreže.

## 2. Server

Potreban je server iz `docs/SERVER.md`, jer ogrlica mora da ga vidi preko interneta. U njegovom `.env` ovi
redovi već postoje. Promeni poslednji:

```bash
COLLAR_PROTOCOL=watch
COLLAR_PORT=5093
COLLAR_BIND=0.0.0.0
```

```bash
docker compose up -d --wait
```

Zatim u zaštitnom zidu provajdera otvori TCP port 5093. Za drugi protokol upiši njegovo ime iz Traccara
i port iz [spiska uređaja](https://www.traccar.org/devices/). Istovremeno radi samo jedan protokol.

**Protokol nema lozinku.** Ko zna broj ogrlice, može da pošalje lažnu lokaciju u njeno ime. Zato broj ne
objavljuj. Poruke od nepoznatih brojeva se odbacuju. Poruke ogrlice nisu šifrovane, što je
ograničenje ovog protokola.

## 3. Povezivanje

1. Na panelu, kao administrator: Uređaji i ogrlice → Dodaj uređaj. Upiši IMEI, model i podatke o SIM
   kartici. „Prima komandu za novu lokaciju“ i „Javlja kada se ogrlica skine“ ostavi na „Ne“ dok ih ne
   isprobaš.
2. Prema uputstvu ogrlice podesi APN, adresu servera i port 5093, i slanje na 60 sekundi. Promeni i
   fabričku lozinku, da je drugi ne bi preusmerio SMS-om.
3. Iznesi ogrlicu napolje i sačekaj nekoliko minuta. Na strani uređaja mora da piše kada se javila.
4. Ako se ne javi, možda šalje broj koji nije IMEI. Pogledaj na serveru:

   ```bash
   docker compose logs traccar --since 15m | grep -i "unknown device"
   ```

   Broj iz te poruke upiši u polje „Broj koji ogrlica šalje“. Ne upisuj broj koji ne možeš da povežeš sa svojom ogrlicom, jer se na otvoren port javljaju i tuđi uređaji.
   Ako nema nijedne poruke, ogrlica ne stiže do servera: proveri APN, adresu, port i zid.

5. Zaduži ogrlicu ljubimcu i nacrtaj perimetar.
6. „Prima komandu“ prebaci na „Da“ i pritisni „Osveži lokaciju“. Ako nova lokacija ne stigne za
   nekoliko minuta, vrati na „Ne“.
7. „Javlja kada se skine“ prebaci na „Da“, pa skini ogrlicu. Mora da se otvori alarm „Skinuta
   ogrlica“. Ako se otvara i kada niko ne dira ogrlicu, vrati na „Ne“.

### Kako radi alarm „Skinuta ogrlica“

Otvara se jednom za svako skidanje, i kada ogrlica to ponavlja. Otvara se i tokom pauze perimetra
(šetnja, veterinar), jer tada ogrlicu može da skine i kradljivac. Vlasnik koji je sam skine, na primer
zbog kupanja, dobija alarm i zatvara ga sa „Sa mnom je“. Zatvara ga čovek, jer sistem ne zna da li je ogrlica vraćena na ljubimca. Dok
traje, na mapi piše „Skinuta ogrlica“, a ne „Kod kuće“.

## 4. Interval i tolerancija

- **Interval**: upiši na panelu isto što je podešeno u ogrlici. Kraći interval ranije otkriva izlazak, a
  duži čuva bateriju. Počni sa 60 sekundi. Dok je ljubimac napolju ili se proverava, sistem sam traži
  slanje na 10 sekundi, pa posle vraća staro.
- **Tolerancija** je 15 m i menja se na panelu, za svaki perimetar. Ne menjaj je tokom probe: izveštaj
  na kraju kaže kako bi prošle druge vrednosti.

## 5. Proba od 14 dana

Poruke i pozivi su i dalje simulirani, pa tokom probe **ova ogrlica nije zaštita**. Ljubimac ne sme da
bude napolju bez nadzora zato što je nosi.

Prvi dan, pre nego što je stavi ljubimac: ostavi ogrlicu na prozoru 2 sata, pa je prošetaj oko
perimetra. Zatim, svaki dan:

- jedan nameran izlazak bez dugmeta „Krećem u šetnju“: ljubimac na povocu, bar 50 m od perimetra,
  najmanje 5 minuta;
- zapiši kada je izašao i kada se vratio, u fajl `izlasci.txt`, po jedan red:

  ```text
  # datum  izašao  vratio se
  2027-01-10 08:00 08:20
  2027-01-11 18:30 18:41
  ```

- obične šetnje, sa dugmetom, ne upisuj;
- lažan alarm zatvori na panelu sa razlogom „Lažni alarm“ i napiši šta se dešavalo.

Bar po jednom isprobaj: noć u kući, vožnju kolima, mesto sa slabim signalom, praznu bateriju, skidanje
ogrlice i isključivanje ogrlice dok je ljubimac napolju.

### Izveštaj

Na serveru, posle nekoliko dana i na kraju:

```bash
docker compose exec -T api python -m app.field_test IMEI --exits < izlasci.txt
```

Pokazuje koliko se ogrlica stvarno često javlja, najduže prekide, kašnjenje, tačnost, potrošnju baterije,
otkrivene i propuštene izlaske, lažne alarme, i isto to za tolerancije od 5 do 40 m. Ništa ne menja.
Redovi za druge tolerancije računaju se iz sačuvanih lokacija, a ne iz pravih alarma, pa mogu malo da se
razlikuju.

### Kada je dobro

Specifikacija traži 14 dana sa zabeleženim lažnim i propuštenim alarmima, ali ne i koliko ih sme biti.
Predlog, koji potvrđuješ ti:

- nijedan propušten izlazak duži od 5 minuta, dalje od 50 m;
- najviše jedan lažan alarm nedeljno;
- alarm najkasnije 3 minuta posle izlaska;
- baterija traje bar 3 dana.

Ako nije: za lažne alarme povećaj toleranciju, za kasne alarme skrati interval, za bateriju ga produži.
Posle promene proba kreće iz početka.
